import asyncio
from datetime import datetime, timezone

import pytest

from web import showcase_service


@pytest.mark.parametrize(
    ("month", "season"),
    [(1, "WINTER"), (3, "WINTER"), (4, "SPRING"), (6, "SPRING"), (7, "SUMMER"), (9, "SUMMER"), (10, "FALL"), (12, "FALL")],
)
def test_current_season_follows_calendar_quarters(month, season):
    assert showcase_service.current_season(datetime(2026, month, 15)) == (season, 2026)


def _media(score, **extra):
    return {"id": 1, "title": {"romaji": "Romaji", "english": None}, "averageScore": score, **extra}


def test_unscored_season_falls_back_to_popularity(monkeypatch):
    sorts = []

    async def fake_query(query, variables):
        sorts.append(variables["sort"])
        score = None if variables["sort"] == ["SCORE_DESC"] else 70
        return {"Page": {"media": [_media(score, nextAiringEpisode={"episode": 3, "airingAt": 100})]}}

    monkeypatch.setattr(showcase_service, "query_anilist", fake_query)
    items, _ = asyncio.run(showcase_service._top_anime("WINTER", 2027))

    assert sorts == [["SCORE_DESC"], ["POPULARITY_DESC"]]
    assert items[0]["title"] == "Romaji"
    assert items[0]["aired"] == 2
    assert items[0]["next_episode"] == {"episode": 3, "airing_at": 100}


def test_finished_show_counts_every_episode_as_aired():
    item = showcase_service._anime_item(_media(85, episodes=11, nextAiringEpisode=None))
    assert item["aired"] == 11 and item["next_episode"] is None


def test_one_failing_upstream_does_not_blank_the_other(monkeypatch):
    store = {}
    monkeypatch.setattr(showcase_service, "cache_get", store.get)
    monkeypatch.setattr(showcase_service, "cache_set", lambda key, value, ttl: store.__setitem__(key, value))

    async def anilist_down(query, variables):
        return None

    indices = {"items": [], "market_open": False, "source": "yahoo"}
    monkeypatch.setattr(showcase_service, "query_anilist", anilist_down)
    monkeypatch.setattr(showcase_service, "_indices", lambda: (indices, 60))

    result = asyncio.run(showcase_service.fetch_showcase())

    assert result["anime"] is None
    assert result["indices"] == indices
    # The failure is remembered, so the next page view does not call AniList again.
    assert any(key.startswith("showcase:anime:") and value == {"value": None} for key, value in store.items())


def test_failed_indices_back_off_for_long(monkeypatch):
    ttls = {}
    monkeypatch.setattr(showcase_service, "cache_get", lambda key: None)
    monkeypatch.setattr(showcase_service, "cache_set", lambda key, value, ttl: ttls.__setitem__(key, ttl))

    async def anilist_ok(query, variables):
        return {"Page": {"media": []}}

    def twelvedata_refuses():
        raise RuntimeError("plan does not cover indices")

    monkeypatch.setattr(showcase_service, "query_anilist", anilist_ok)
    monkeypatch.setattr(showcase_service, "_indices", twelvedata_refuses)

    result = asyncio.run(showcase_service.fetch_showcase())

    assert result["indices"] is None
    assert ttls["showcase:indices"] == showcase_service.CACHE_TTL_INDICES_ERROR >= 1800


@pytest.mark.parametrize(
    ("utc", "expected"),
    [
        # Thursday 09:00 New York (14:00 UTC): 30 minutes to the open.
        (datetime(2026, 12, 10, 14, 0, tzinfo=timezone.utc), 1800),
        # Thursday 20:00 New York: the open is tomorrow, so the hour cap applies.
        (datetime(2026, 12, 11, 1, 0, tzinfo=timezone.utc), 3600),
        # Monday 09:29:30 New York: never below a minute.
        (datetime(2026, 12, 14, 14, 29, 30, tzinfo=timezone.utc), 60),
    ],
)
def test_closed_ttl_stops_at_the_next_open(utc, expected):
    assert showcase_service.closed_ttl(utc) == expected


def test_indices_fall_back_to_twelvedata_when_yahoo_refuses(monkeypatch):
    def yahoo_blocked(*args):
        raise showcase_service._RateLimited("429")

    monkeypatch.setattr(showcase_service, "_yahoo_available", lambda: True)
    monkeypatch.setattr(showcase_service, "_mark_yahoo_blocked", lambda: None)
    monkeypatch.setattr(showcase_service, "_from_yahoo", yahoo_blocked)
    monkeypatch.setattr(
        showcase_service,
        "_twelvedata_get",
        lambda path, params: {
            symbol: {"close": "110", "previous_close": "100", "is_market_open": True}
            for symbol in params["symbol"].split(",")
        },
    )

    result, ttl = showcase_service._indices()

    assert result["source"] == "twelvedata"
    assert [(item["symbol"], item["tracks"]) for item in result["items"]] == [
        ("QQQ", "Nasdaq 100"),
        ("VOO", "S&P 500"),
        ("DIA", "Dow Jones"),
    ]
    assert result["items"][0]["change_pct"] == 10.0
    assert ttl == showcase_service.CACHE_TTL_INDICES_OPEN
