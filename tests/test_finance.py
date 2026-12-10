import pytest

from finance.services.symbols import extract_stock_symbols
import web.cache as cache
import web.stock_service as stock_service


def test_ema_needs_enough_points_and_is_seeded_with_sma():
    assert stock_service._ema([1, 2], 5) is None
    assert stock_service._ema([10, 10, 10, 10, 10], 5) == 10  # flat series stays flat
    # span 2: seed = mean(1,2)=1.5, then 3 -> 3*(2/3) + 1.5*(1/3) = 2.5
    assert stock_service._ema([1, 2, 3], 2) == 2.5


@pytest.mark.parametrize(
    "text, expected",
    [
        ("what about nvidia and TSLA", ["NVDA", "TSLA"]),
        ("show me the news", []),  # stop words are not tickers
        ("$aapl update", ["AAPL"]),
        ("", []),
        (None, []),
    ],
)
def test_extract_stock_symbols(text, expected):
    assert extract_stock_symbols(text) == expected


def test_cache_invalidate_escapes_the_prefix(monkeypatch):
    seen = {}

    class FakeCollection:
        def delete_many(self, query):
            seen.update(query)

    monkeypatch.setattr(cache, "cache_entries", FakeCollection())
    cache.cache_invalidate("chart:BRK.B:")
    assert seen == {"key": {"$regex": r"^chart:BRK\.B:"}}  # '.' must not match any character


def test_dashboard_keeps_order_and_isolates_failures(monkeypatch):
    def row(symbol):
        if symbol == "BAD":
            raise RuntimeError("no data")
        return {"symbol": symbol, "price": 1}

    monkeypatch.setattr(stock_service, "_dashboard_row", row)
    rows = stock_service.fetch_dashboard(["AAPL", "BAD", "MSFT"])
    assert [r["symbol"] for r in rows] == ["AAPL", "BAD", "MSFT"]
    assert "error" in rows[1] and "error" not in rows[0]


def test_dashboard_row_shares_the_detail_chart_cache_and_carries_currency(monkeypatch):
    store = {}
    chart = {"meta": {"currency": "THB"}, "candles": [{"close": 10.0}, {"close": 11.0}]}

    def fake_cached(key, ttl, load):
        return store.setdefault(key, load())

    monkeypatch.setattr(stock_service, "cached", fake_cached)
    monkeypatch.setattr(stock_service, "_fetch_chart", lambda *args: chart)
    monkeypatch.setattr(stock_service, "company_name_for_symbol", lambda symbol: symbol)
    monkeypatch.setattr(stock_service, "_profile", lambda symbol: {})

    row = stock_service._dashboard_row("PTT.BK")
    assert row["currency"] == "THB" and row["price"] == 11.0 and row["change_pct"] == 10.0
    # The 6mo detail view reads the same cache entry and must still get a full chart.
    assert stock_service.fetch_detail("PTT.BK", "6mo")["currency"] == "THB"


def test_dashboard_row_reads_a_candle_list_cached_before_the_shared_chart(monkeypatch):
    legacy = [{"close": 10.0}, {"close": 11.0}]
    monkeypatch.setattr(stock_service, "cached", lambda key, ttl, load: legacy)
    monkeypatch.setattr(stock_service, "company_name_for_symbol", lambda symbol: symbol)

    row = stock_service._dashboard_row("AAPL")
    assert row["price"] == 11.0 and row["currency"] is None


# ---- watchlist seeding ------------------------------------------------------


class FakeCollection:
    """Just enough of a Mongo collection for the watchlist (docs keyed by symbol or _id)."""

    def __init__(self):
        self.docs = {}

    def _key(self, query):
        return query.get("symbol") or query.get("_id")

    def find(self, query=None, projection=None):
        return list(self.docs.values())

    def find_one(self, query):
        return self.docs.get(self._key(query))

    def update_one(self, query, update, upsert=False):
        doc = self.docs.setdefault(self._key(query), dict(query))
        doc.update(update.get("$set", {}))
        doc.update(update.get("$setOnInsert", {}))

    def delete_one(self, query):
        class Result:
            deleted_count = 1 if self.docs.pop(self._key(query), None) else 0

        return Result()


def test_removing_every_stock_does_not_bring_the_seed_back(monkeypatch):
    import finance.watchlist as watchlist

    stocks, meta = FakeCollection(), FakeCollection()
    monkeypatch.setattr(watchlist, "_collection", lambda: stocks)
    monkeypatch.setattr(watchlist, "_meta", lambda: meta)
    settings = type("S", (), {"stock_symbols": ["TSM", "NVDA"]})()
    monkeypatch.setattr(watchlist, "get_settings", lambda: settings)

    assert watchlist.get_watchlist_symbols() == ["NVDA", "TSM"]  # first run seeds
    watchlist.remove_symbol("NVDA")
    watchlist.remove_symbol("TSM")
    assert watchlist.get_watchlist_symbols() == []
