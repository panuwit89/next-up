import logging
import time

import aiohttp

ANILIST_URL = "https://graphql.anilist.co"
ANILIST_TIMEOUT = aiohttp.ClientTimeout(total=15)

logger = logging.getLogger("anime.anilist")


class AniListError(RuntimeError):
    """AniList could not be reached or refused the request (not "no results")."""


async def query_anilist(query: str, variables: dict):
    """Returns the `data` payload, or None on any failure (which is logged)."""
    try:
        async with aiohttp.ClientSession(timeout=ANILIST_TIMEOUT) as session:
            async with session.post(ANILIST_URL, json={"query": query, "variables": variables}) as resp:
                if resp.status != 200:
                    logger.warning("AniList answered HTTP %s", resp.status)
                    return None
                data = await resp.json()
                return data.get("data")
    except (aiohttp.ClientError, TimeoutError) as exc:
        logger.warning("AniList request failed: %s", exc)
        return None

async def search_anime(query: str):
    gql = """
    query ($search: String) {
        Page(perPage: 5) {
            media(search: $search, type: ANIME, format: TV) {
                id
                title { romaji english }
                episodes
                status
                coverImage { large }
                averageScore
                nextAiringEpisode { episode airingAt }
            }
        }
    }
    """
    data = await query_anilist(gql, {"search": query})
    if not data:
        return []
    return data["Page"]["media"]

async def get_anime_by_id(anime_id: int):
    gql = """
    query ($id: Int) {
        Media(id: $id, type: ANIME) {
            id
            title { romaji english }
            episodes
            status
            coverImage { large }
            nextAiringEpisode { episode airingAt }
        }
    }
    """
    data = await query_anilist(gql, {"id": anime_id})
    if not data:
        return None
    return data["Media"]

async def get_next_airing_episode(anime_id: int):
    now = int(time.time())

    gql = """
    query ($id: Int) {
        Media(id: $id, type: ANIME) {
            nextAiringEpisode { episode airingAt }
            airingSchedule(notYetAired: true, perPage: 10) {
                nodes { episode airingAt }
            }
        }
    }
    """
    data = await query_anilist(gql, {"id": anime_id})
    if not data or not data.get("Media"):
        return None

    media = data["Media"]
    next_ep = media.get("nextAiringEpisode")
    if next_ep and next_ep.get("episode") and next_ep.get("airingAt"):
        return next_ep

    nodes = media.get("airingSchedule", {}).get("nodes", [])
    future = [
        n for n in nodes
        if n.get("episode") and n.get("airingAt") and n["airingAt"] > now
    ]
    if not future:
        gql = """
        query ($id: Int, $now: Int) {
            Page(perPage: 1) {
                airingSchedules(
                    mediaId: $id
                    airingAt_greater: $now
                    sort: TIME
                ) {
                    episode
                    airingAt
                }
            }
        }
        """
        data = await query_anilist(gql, {"id": anime_id, "now": now})
        if not data:
            return None

        schedules = data.get("Page", {}).get("airingSchedules", [])
        valid_schedules = [
            s for s in schedules
            if s.get("episode") and s.get("airingAt")
        ]
        if not valid_schedules:
            return None

        return valid_schedules[0]

    return min(future, key=lambda n: n["airingAt"])

async def get_seasonal_anime(limit: int = 20):
    gql = """
    query ($perPage: Int) {
        Page(perPage: $perPage) {
            media(status: RELEASING, type: ANIME, format: TV, sort: SCORE_DESC) {
                id
                title { romaji english }
                episodes
                status
                averageScore
                nextAiringEpisode { episode airingAt }
            }
        }
    }
    """
    data = await query_anilist(gql, {"perPage": limit})
    if not data:
        return []
    return data["Page"]["media"]

async def get_airing_episodes(anime_id: int, offset_minutes: int = 0):
    """Latest aired episode number (after the delay offset), as (episode, None).
    Raises AniListError when AniList cannot be reached.

    Asks for the newest aired schedule entries. The nested `airingSchedule` field
    returns the *earliest* 50, so for a show with 50+ episodes it never reached
    the latest one.
    """
    cutoff = int(time.time()) - offset_minutes * 60

    gql = """
    query ($id: Int, $cutoff: Int) {
        Page(perPage: 5) {
            airingSchedules(mediaId: $id, airingAt_lesser: $cutoff, sort: TIME_DESC) {
                episode
                airingAt
            }
        }
    }
    """
    data = await query_anilist(gql, {"id": anime_id, "cutoff": cutoff})
    if not data:
        # Not "no episodes yet": callers must not record that as a fact.
        raise AniListError(f"AniList lookup failed for anime {anime_id}")

    aired = [n for n in data["Page"]["airingSchedules"] if n.get("episode") and n.get("airingAt")]
    if not aired:
        return None, None

    return max(n["episode"] for n in aired), None


def _latest_aired_episode(media: dict):
    """Latest aired episode from a Media object, or None.

    nextAiringEpisode - 1 is used because the 50-node airingSchedule holds the
    earliest episodes, not the latest.
    """
    next_ep = (media.get("nextAiringEpisode") or {}).get("episode")
    if next_ep:
        return next_ep - 1 or None
    if media.get("episodes"):
        return media["episodes"]
    nodes = [n["episode"] for n in (media.get("airingSchedule") or {}).get("nodes", []) if n.get("episode")]
    return max(nodes) if nodes else None


_MEDIA_EPISODES_QUERY = """
query ($id: Int) {
    Media(id: $id, type: ANIME) {
        id
        title { romaji english }
        episodes
        status
        coverImage { large }
        averageScore
        siteUrl
        nextAiringEpisode { episode airingAt }
        airingSchedule(notYetAired: false, perPage: 50) {
            nodes { episode airingAt }
        }
    }
}
"""


async def get_episode_list(anime_id: int):
    data = await query_anilist(_MEDIA_EPISODES_QUERY, {"id": anime_id})
    if not data or not data.get("Media"):
        return None, []
    media = data["Media"]

    latest = _latest_aired_episode(media) or 0
    return media, [{"episode": n} for n in range(1, latest + 1)]


async def get_latest_episode(anime_id: int):
    data = await query_anilist(_MEDIA_EPISODES_QUERY, {"id": anime_id})
    if not data or not data.get("Media"):
        return None
    media = data["Media"]

    return {
        "title": media["title"]["romaji"],
        "episode_count": media.get("episodes"),
        "image": media["coverImage"]["large"],
        "url": media.get("siteUrl"),
        "score": media.get("averageScore"),
        "latest_episode": _latest_aired_episode(media),
    }
