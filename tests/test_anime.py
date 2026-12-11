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
        return 5, {"url": "https://anilist.co/anime/1", "image": "https://img/1.jpg", "score": 70}

    async def no_sleep(_):
        pass

    monkeypatch.setattr(bot_mod, "get_subscriptions", lambda: [sub])
    monkeypatch.setattr(bot_mod, "get_airing_episodes", aired)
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


def test_alert_shows_cover_score_and_link(monkeypatch):
    channel = FakeChannel()
    setup_check(monkeypatch, channel)
    sent = []
    channel.send = lambda *a, **kw: _record(sent, kw)
    run(bot_mod.check_new_episodes())
    embed = sent[0]["embed"]
    assert embed.url == "https://anilist.co/anime/1"
    assert embed.thumbnail.url == "https://img/1.jpg"
    assert embed.fields[0].value == "70"


async def _record(sent, kw):
    sent.append(kw)


def test_episode_query_returns_card_info(monkeypatch):
    async def fake(query, variables):
        media = {"siteUrl": "u", "averageScore": 70, "coverImage": {"large": "i"}}
        return {"Page": {"airingSchedules": [{"episode": 10, "airingAt": 5, "media": media}]}}

    monkeypatch.setattr(checker, "query_anilist", fake)
    assert run(checker.get_airing_episodes(1)) == (10, {"url": "u", "image": "i", "score": 70})


class FakeResp:
    def __init__(self, status, headers=None):
        self.status, self.headers = status, headers or {}

    async def json(self):
        return {"data": {"ok": True}}

    async def __aenter__(self):
        return self

    async def __aexit__(self, *exc):
        pass


def test_rate_limit_is_retried_once(monkeypatch):
    replies = [FakeResp(429, {"Retry-After": "60"}), FakeResp(200)]
    waits = []

    class FakeSession:
        def __init__(self, **kw):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *exc):
            pass

        def post(self, *a, **kw):
            return replies.pop(0)

    async def fake_sleep(s):
        waits.append(s)

    monkeypatch.setattr(checker.aiohttp, "ClientSession", FakeSession)
    monkeypatch.setattr(checker.asyncio, "sleep", fake_sleep)
    assert run(checker.query_anilist("q", {})) == {"ok": True}
    assert waits == [checker.MAX_RETRY_WAIT]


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


@pytest.mark.parametrize(
    "media, total",
    [
        # AniList still says 10 while episode 11 is on the schedule.
        ({"episodes": 10, "nextAiringEpisode": {"episode": 11, "airingAt": 1}}, 11),
        ({"episodes": 12, "nextAiringEpisode": {"episode": 5, "airingAt": 1}}, 12),
        ({"episodes": None, "nextAiringEpisode": None}, None),
    ],
)
def test_total_episodes_never_below_a_scheduled_episode(media, total):
    item = svc._build_item(anime_id=1, subscription={}, media=media, progress=None)
    assert item["total_episodes"] == total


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


def test_long_show_gets_its_latest_air_time(monkeypatch):
    import web.anime_service as service

    # 1150 episodes: the nested airingSchedule only knows the first 50.
    media = {"id": 21, "nextAiringEpisode": {"episode": 1151, "airingAt": 900},
             "airingSchedule": {"nodes": [{"episode": 1, "airingAt": 1}]}}

    async def fake(query, variables):
        if "airingSchedules" in query:
            return {"Page": {"airingSchedules": [{"mediaId": 21, "episode": 1150, "airingAt": 800}]}}
        return {"Page": {"media": [media]}}

    monkeypatch.setattr(service, "query_anilist", fake)
    fetched = run(service._fetch_media([21]))
    assert service._latest_aired(fetched[21]) == (1150, 800)


def test_search_reports_anilist_outage_instead_of_no_results(monkeypatch):
    import web.anime_service as service

    async def down(query, variables):
        return None

    monkeypatch.setattr(service, "query_anilist", down)
    with pytest.raises(checker.AniListError):
        run(service.search_anime_catalog("123"))


def test_list_splits_many_shows_into_several_embeds(monkeypatch):
    subs = [{"anime_id": i, "anime_title": f"Show {i}", "channel_id": "1", "last_episode": 1} for i in range(26)]
    sent = []

    class Followup:
        async def send(self, *a, **kw):
            sent.append(kw["embed"])

    class Response:
        async def defer(self):
            pass

    interaction = type("I", (), {"guild_id": 1, "response": Response(), "followup": Followup()})()

    async def batch(ids):
        return {}

    monkeypatch.setattr(bot_mod, "get_guild_subscriptions", lambda g: subs)
    monkeypatch.setattr(bot_mod, "get_media_batch", batch)
    run(bot_mod.cmd_list.callback(interaction))
    assert [len(e.fields) for e in sent] == [10, 10, 6]  # Discord rejects more than 25 fields
