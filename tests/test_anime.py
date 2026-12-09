import asyncio

import pytest

import anime.anime_checker as checker
import anime.bot as bot_mod


def run(coro):
    return asyncio.run(coro)


# ---- latest episode (the 50-episode bug) ----------------------------------


def test_latest_episode_of_long_running_show(monkeypatch):
    seen = {}

    async def fake(query, variables):
        seen.update(variables)
        # AniList, newest first: One Piece is at episode 1150.
        return {"Page": {"airingSchedules": [{"episode": 1150, "airingAt": 5}, {"episode": 1149, "airingAt": 4}]}}

    monkeypatch.setattr(checker, "query_anilist", fake)
    assert run(checker.get_airing_episodes(21)) == (1150, None)
    # The query must ask for episodes aired before "now", not take the first 50 ever aired.
    assert "cutoff" in seen


def test_offset_moves_the_cutoff_earlier(monkeypatch):
    cutoffs = []

    async def fake(query, variables):
        cutoffs.append(variables["cutoff"])
        return {"Page": {"airingSchedules": []}}

    monkeypatch.setattr(checker, "query_anilist", fake)
    run(checker.get_airing_episodes(1, 0))
    run(checker.get_airing_episodes(1, 60))
    assert 3500 <= cutoffs[0] - cutoffs[1] <= 3700  # a 60-minute delay = 1h earlier


def test_no_aired_episodes_is_not_an_error(monkeypatch):
    async def fake(query, variables):
        return {"Page": {"airingSchedules": []}}

    monkeypatch.setattr(checker, "query_anilist", fake)
    assert run(checker.get_airing_episodes(1)) == (None, None)


def test_anilist_failure_raises_instead_of_looking_like_no_episodes(monkeypatch):
    async def fake(query, variables):
        return None

    monkeypatch.setattr(checker, "query_anilist", fake)
    with pytest.raises(checker.AniListError):
        run(checker.get_airing_episodes(1))


@pytest.mark.parametrize(
    "media, expected",
    [
        ({"nextAiringEpisode": {"episode": 1151}}, 1150),
        ({"nextAiringEpisode": {"episode": 1}}, None),  # first episode not out yet
        ({"nextAiringEpisode": None, "episodes": 12}, 12),
        ({"airingSchedule": {"nodes": [{"episode": 3}, {"episode": 7}]}}, 7),
        ({}, None),
    ],
)
def test_latest_aired_episode(media, expected):
    assert checker.latest_aired_episode(media) == expected


# ---- new-episode check: mark as seen only after the alert is sent ---------


class FakeChannel:
    def __init__(self, fail=False):
        self.fail, self.sent = fail, []

    async def send(self, *args, **kwargs):
        if self.fail:
            raise RuntimeError("discord down")
        self.sent.append(args)


def setup_check(monkeypatch, channel):
    saved = []
    sub = {"anime_id": 1, "guild_id": "g", "channel_id": "123", "anime_title": "Show", "last_episode": 4}

    async def aired(anime_id, offset=0):
        return 5, None

    async def info(anime_id):
        return {"url": None, "image": None, "score": None}

    async def no_sleep(_):
        pass

    monkeypatch.setattr(bot_mod, "get_subscriptions", lambda: [sub])
    monkeypatch.setattr(bot_mod, "get_airing_episodes", aired)
    monkeypatch.setattr(bot_mod, "get_latest_episode", info)
    monkeypatch.setattr(bot_mod, "update_last_episode", lambda g, a, e: saved.append(e))
    monkeypatch.setattr(bot_mod.bot, "get_channel", lambda _id: channel)
    monkeypatch.setattr(asyncio, "sleep", no_sleep)
    return saved


def test_alert_sent_then_episode_saved(monkeypatch):
    channel = FakeChannel()
    saved = setup_check(monkeypatch, channel)
    run(bot_mod.check_new_episodes())
    assert len(channel.sent) == 1 and saved == [5]


def test_failed_send_does_not_mark_episode_seen(monkeypatch):
    saved = setup_check(monkeypatch, FakeChannel(fail=True))
    run(bot_mod.check_new_episodes())
    assert saved == []  # retried on the next run


def test_missing_channel_does_not_mark_episode_seen(monkeypatch):
    saved = setup_check(monkeypatch, None)
    run(bot_mod.check_new_episodes())
    assert saved == []


# ---- dashboard grouping rule ----------------------------------------------

import web.anime_service as svc


@pytest.mark.parametrize(
    "media, watched, group",
    [
        ({"nextAiringEpisode": {"episode": 5, "airingAt": 1}, "episodes": 12}, 99, svc.GROUP_ON_AIR),
        ({"episodes": 12}, 12, svc.GROUP_FINISHED_DONE),
        ({"episodes": 12}, 11, svc.GROUP_FINISHED_WATCHING),
        (None, 0, svc.GROUP_FINISHED_WATCHING),  # AniList did not return it
    ],
)
def test_grouping_rule(media, watched, group):
    item = svc._build_item(
        anime_id=1,
        subscription={"anime_title": "Show"},
        media=media,
        progress={"watched_episode": watched},
    )
    assert item["group"] == group


def test_subscribe_keeps_offset_and_sets_last_episode_in_one_write(monkeypatch):
    import anime.database as database

    calls = []

    class Fake:
        def update_one(self, *args, **kwargs):
            calls.append((args, kwargs))

    monkeypatch.setattr(database, "collection", Fake())
    database.subscribe("g", "c", 1, "Show", 7)
    (flt, update), kwargs = calls[0]
    assert update["$setOnInsert"] == {"last_episode": 7, "offset_minutes": 0}
    assert "offset_minutes" not in update["$set"] and kwargs["upsert"] is True
