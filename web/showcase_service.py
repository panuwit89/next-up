"""Public data for the login page: this season's top-rated anime and US index ETFs.

Nothing here is personal, so the route serves it without a login. Each half is
cached on its own, so one upstream failing never blanks the other.
"""

from __future__ import annotations

import logging
import time
from datetime import datetime, timedelta, timezone
from typing import Any
from zoneinfo import ZoneInfo

from starlette.concurrency import run_in_threadpool

from anime.anime_checker import query_anilist
from finance.services.market_data import (
    _RateLimited,
    _from_yahoo,
    _mark_yahoo_blocked,
    _twelvedata_get,
    _yahoo_available,
)
from web.cache import cache_get, cache_set


logger = logging.getLogger("web.showcase")

SEASONS = ("WINTER", "SPRING", "SUMMER", "FALL")

# ETFs that track the three US indices, with the index each one follows. Twelve
# Data's free plan has no index symbols (SPX is paid, IXIC and DJI unknown) but
# does carry US ETFs in real time. A fixed list: the route takes no input.
INDICES = (
    ("QQQ", "Nasdaq 100"),
    ("VOO", "S&P 500"),
    ("DIA", "Dow Jones"),
)

CACHE_TTL_ANIME = 3600
# Production prices come from Twelve Data's free plan (800 credits a day, 8 a
# minute, shared with the dashboard): one refresh costs 3 credits.
CACHE_TTL_INDICES_OPEN = 300
CACHE_TTL_INDICES_CLOSED = 3600
# AniList failures cost nothing to retry; a failed Twelve Data batch may still
# spend credits, so the indices back off for much longer.
CACHE_TTL_ANIME_ERROR = 120
CACHE_TTL_INDICES_ERROR = 1800

NEW_YORK = ZoneInfo("America/New_York")

# A 5-minute candle newer than this means the market is trading.
OPEN_IF_CANDLE_WITHIN = 15 * 60

SEASON_QUERY = """
query ($season: MediaSeason, $year: Int, $sort: [MediaSort]) {
    Page(perPage: 3) {
        media(season: $season, seasonYear: $year, type: ANIME, isAdult: false,
              format_in: [TV, TV_SHORT, ONA], sort: $sort) {
            id
            title { romaji english }
            averageScore
            status
            episodes
            siteUrl
            nextAiringEpisode { episode airingAt }
        }
    }
}
"""


def current_season(now: datetime) -> tuple[str, int]:
    """AniList seasons are calendar quarters: Jan–Mar is WINTER, Oct–Dec is FALL."""
    return SEASONS[(now.month - 1) // 3], now.year


async def fetch_showcase() -> dict[str, Any]:
    season, year = current_season(datetime.now(timezone.utc))
    return {
        "season": {"name": season.title(), "year": year},
        "anime": await _cached_async(
            f"showcase:anime:{season}:{year}", lambda: _top_anime(season, year), CACHE_TTL_ANIME_ERROR
        ),
        "indices": await _cached_async(
            "showcase:indices", lambda: run_in_threadpool(_indices), CACHE_TTL_INDICES_ERROR
        ),
    }


async def _cached_async(key: str, load, error_ttl: int) -> Any:
    """`cached()` for an awaitable producer. A failure is cached too (as None), so a
    dead upstream is not hit on every page view."""
    hit = cache_get(key)
    if hit is not None:
        return hit.get("value")
    try:
        value, ttl = await load()
    except Exception:
        logger.warning("Showcase %s failed", key, exc_info=True)
        value, ttl = None, error_ttl
    cache_set(key, {"value": value}, ttl)
    return value


async def _top_anime(season: str, year: int) -> tuple[list[dict[str, Any]], int]:
    variables = {"season": season, "year": year, "sort": ["SCORE_DESC"]}
    media = await _season_media(variables)
    # Early in a season nothing is scored yet; the most popular shows stand in.
    if not any(item.get("averageScore") for item in media):
        media = await _season_media({**variables, "sort": ["POPULARITY_DESC"]})
    return [_anime_item(item) for item in media], CACHE_TTL_ANIME


async def _season_media(variables: dict[str, Any]) -> list[dict[str, Any]]:
    data = await query_anilist(SEASON_QUERY, variables)
    if data is None:
        raise RuntimeError("AniList returned no data")
    return (data.get("Page") or {}).get("media") or []


def _anime_item(media: dict[str, Any]) -> dict[str, Any]:
    next_episode = media.get("nextAiringEpisode")
    total = media.get("episodes")
    aired = next_episode["episode"] - 1 if next_episode else total
    titles = media.get("title") or {}
    return {
        "id": media["id"],
        "title": titles.get("english") or titles.get("romaji"),
        "score": media.get("averageScore"),
        "episodes": total,
        "aired": aired,
        "site_url": media.get("siteUrl"),
        "next_episode": (
            {"episode": next_episode["episode"], "airing_at": next_episode["airingAt"]} if next_episode else None
        ),
    }


def _indices() -> tuple[dict[str, Any], int]:
    """Yahoo first (it works from a home connection), Twelve Data when Yahoo refuses."""
    try:
        result = _indices_from_yahoo()
    except Exception as exc:
        logger.info("Yahoo indices unavailable (%s); trying Twelve Data", exc)
        result = _indices_from_twelvedata()
    if result["market_open"]:
        return result, CACHE_TTL_INDICES_OPEN
    return result, closed_ttl(datetime.now(timezone.utc))


def closed_ttl(now: datetime) -> int:
    """Keep a closed-market quote until the next 9:30 New York open, at most an hour,
    so the board never shows yesterday's close long after the bell. Holidays are not
    known here; they only cost one extra refresh."""
    local = now.astimezone(NEW_YORK)
    opening = local.replace(hour=9, minute=30, second=0, microsecond=0)
    if local >= opening:
        opening += timedelta(days=1)
    while opening.weekday() >= 5:  # Saturday, Sunday
        opening += timedelta(days=1)
    seconds = int((opening - local).total_seconds())
    return max(60, min(CACHE_TTL_INDICES_CLOSED, seconds))


def _indices_from_yahoo() -> dict[str, Any]:
    if not _yahoo_available():
        raise RuntimeError("Yahoo is cooling down")
    items = []
    newest = 0
    for symbol, tracks in INDICES:
        try:
            chart = _from_yahoo(symbol, "1d", "5m")
        except _RateLimited:
            _mark_yahoo_blocked()
            raise
        meta = chart["meta"]
        candles = chart["candles"]
        closes = [candle["close"] for candle in candles]
        price = meta.get("regular_market_price") or (closes[-1] if closes else None)
        if candles:
            newest = max(newest, candles[-1]["timestamp"])
        items.append(_index_item(symbol, tracks, price, meta.get("previous_close"), closes))
    return {
        "items": items,
        "market_open": time.time() - newest < OPEN_IF_CANDLE_WITHIN,
        "source": "yahoo",
    }


def _indices_from_twelvedata() -> dict[str, Any]:
    payload = _twelvedata_get("quote", {"symbol": ",".join(symbol for symbol, _ in INDICES)})
    items = []
    market_open = False
    for symbol, tracks in INDICES:
        quote = payload.get(symbol) or {}
        if quote.get("status") == "error" or quote.get("close") is None:
            raise RuntimeError(f"Twelve Data {symbol}: {quote.get('message', 'no quote')}")
        market_open = market_open or bool(quote.get("is_market_open"))
        items.append(
            _index_item(symbol, tracks, round(float(quote["close"]), 2), round(float(quote["previous_close"]), 2), [])
        )
    return {"items": items, "market_open": market_open, "source": "twelvedata"}


def _index_item(symbol: str, tracks: str, price, previous_close, closes: list[float]) -> dict[str, Any]:
    change_pct = None
    if price is not None and previous_close:
        change_pct = round((price - previous_close) / previous_close * 100, 2)
    return {
        "symbol": symbol,
        "tracks": tracks,
        "price": price,
        "previous_close": previous_close,
        "change_pct": change_pct,
        "series": closes,
    }
