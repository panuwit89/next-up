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
