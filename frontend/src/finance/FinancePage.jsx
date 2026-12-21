import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowClockwise, CaretDown, CaretUp, ChartLineUp, Plus } from "@phosphor-icons/react";

import StockDrawer from "./StockDrawer.jsx";
import StockTable, { sortRows } from "./StockTable.jsx";
import Button from "../components/Button.jsx";
import Input from "../components/Input.jsx";
import { EmptyState, ErrorState, Skeleton } from "../components/Feedback.jsx";
import { useToast } from "../components/Toast.jsx";
import { addStock, getStocks, removeStock } from "../lib/api.js";
import { useAsync } from "../lib/hooks.js";
import { formatPercent } from "../lib/format.js";

export default function FinancePage({ openSymbol, onOpenSymbol }) {
  const toast = useToast();
  const { data, error, loading, reload } = useAsync(getStocks);

  const [sort, setSort] = useState({ key: "change_pct", direction: "desc" });
  const [draft, setDraft] = useState("");
  const [adding, setAdding] = useState(false);
  const [addError, setAddError] = useState(null);
  const [removing, setRemoving] = useState(null);

  const rows = data?.stocks ?? [];
  // A refresh keeps the table on screen (useAsync holds the previous data), so
  // rows stay mounted and can flash their price changes instead of blinking
  // back to a skeleton.
  const firstLoad = loading && !data;

  // A failed refresh keeps the last prices on screen and says so.
  useEffect(() => {
    if (error && data) toast.error(`Couldn't refresh prices: ${error.message}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [error]);
  const sorted = useMemo(() => sortRows(rows, sort), [rows, sort]);

  const movers = useMemo(() => {
    const ranked = rows
      .filter((row) => typeof row.change_pct === "number")
      .sort((a, b) => b.change_pct - a.change_pct);
    if (ranked.length < 2) return null;
    return { best: ranked[0], worst: ranked[ranked.length - 1] };
  }, [rows]);

  // Same trend signal as the table: price at or above its 21-day EMA.
  const trend = useMemo(() => {
    const measured = rows.filter((row) => typeof row.price === "number" && row.ema?.month_1);
    return {
      above: measured.filter((row) => row.price >= row.ema.month_1).length,
      measured: measured.length,
    };
  }, [rows]);

  const toggleSort = (key) =>
    setSort((current) =>
      current.key === key
        ? { key, direction: current.direction === "asc" ? "desc" : "asc" }
        : // Symbols read best A→Z; every numeric column is most useful highest-first.
          { key, direction: key === "symbol" ? "asc" : "desc" },
    );

  const submitAdd = async (event) => {
    event.preventDefault();
    const symbol = draft.trim();
    if (!symbol) return;

    setAdding(true);
    setAddError(null);
    try {
      const result = await addStock(symbol);
      toast.success(`Added ${result.symbol}`);
      setDraft("");
      reload();
    } catch (requestError) {
      setAddError(requestError.message);
    } finally {
      setAdding(false);
    }
  };

  const remove = useCallback(
    async (symbol) => {
      setRemoving(symbol);
      try {
        await removeStock(symbol);
        if (openSymbol === symbol) onOpenSymbol(null);
        reload();
        toast.success(`Removed ${symbol}`, {
          label: "Undo",
          onClick: async () => {
            try {
              await addStock(symbol);
              reload();
            } catch (undoError) {
              toast.error(undoError.message);
            }
          },
        });
      } catch (requestError) {
        toast.error(requestError.message);
      } finally {
        setRemoving(null);
      }
    },
    [openSymbol, onOpenSymbol, reload, toast],
  );

  return (
    <>
      <div className="mb-6 flex flex-wrap items-end gap-3">
        <div className="mr-auto">
          <h1 className="text-2xl font-medium text-fg">Finance</h1>
          <p className="mt-1 text-sm text-fg-muted">
            Change since the previous close, trend against the 5, 10 and 21-day EMA
          </p>
        </div>

        <form onSubmit={submitAdd} className="flex items-start gap-2">
          <Input
            aria-label="Add a symbol"
            name="symbol"
            placeholder="NVDA or nvidia"
            value={draft}
            onChange={(event) => {
              setDraft(event.target.value);
              if (addError) setAddError(null);
            }}
            error={addError}
            className="w-44 sm:w-52"
          />
          <Button type="submit" variant="primary" loading={adding} disabled={!draft.trim()}>
            {adding ? null : <Plus size={16} aria-hidden="true" />}
            Add
          </Button>
        </form>

        <Button variant="ghost" size="iconLg" onClick={reload} aria-label="Refresh prices">
          <ArrowClockwise size={16} aria-hidden="true" className={loading ? "animate-spin" : ""} />
        </Button>
      </div>

      {firstLoad || rows.length ? (
        <StatStrip loading={firstLoad} count={rows.length} movers={movers} trend={trend} />
      ) : null}

      {firstLoad ? (
        <TableSkeleton />
      ) : error && !data ? (
        <ErrorState error={error} onRetry={reload} />
      ) : rows.length === 0 ? (
        <EmptyState
          icon={ChartLineUp}
          title="Watchlist is empty"
          description="Add a ticker above. Common company names work too — “nvidia” resolves to NVDA."
        />
      ) : (
        <StockTable
          rows={sorted}
          sort={sort}
          onSort={toggleSort}
          onOpen={(symbol) => onOpenSymbol(symbol)}
          onRemove={remove}
          removing={removing}
        />
      )}

      <p className="mt-3 text-xs text-fg-subtle">
        EMA windows are trading days: 5, 10 and 21 sessions. Prices come from Yahoo Finance, or
        Twelve Data when Yahoo is unavailable, and are cached for 15 minutes.
      </p>

      {openSymbol ? (
        <StockDrawer
          key={openSymbol}
          symbol={openSymbol}
          onClose={() => onOpenSymbol(null)}
          onRemove={remove}
        />
      ) : null}
    </>
  );
}

/**
 * One instrument strip, not four floating cards: the cells are read together,
 * like a quote board. Every figure is derived from the rows already loaded.
 */
function StatStrip({ loading, count, movers, trend }) {
  const cells = [
    {
      label: "Symbols",
      value: <span className="tabular">{count}</span>,
      meta: "in your watchlist",
    },
    {
      label: "Best today",
      value: movers ? <Change value={movers.best.change_pct} /> : "—",
      meta: movers ? movers.best.symbol : "needs two symbols",
    },
    {
      label: "Worst today",
      value: movers ? <Change value={movers.worst.change_pct} /> : "—",
      meta: movers ? movers.worst.symbol : "needs two symbols",
    },
    {
      label: "Above 21-day EMA",
      value: (
        <span className="tabular">
          {trend.above}
          <span className="text-fg-subtle"> of {trend.measured}</span>
        </span>
      ),
      meta: "price at or above its trend",
    },
  ];

  return (
    <dl className="mb-4 grid grid-cols-2 overflow-hidden rounded-card border border-line bg-surface lg:grid-cols-4">
      {cells.map((cell, index) => (
        <div
          key={cell.label}
          className={[
            "px-5 py-4",
            index % 2 === 1 ? "border-l border-line" : "",
            index >= 2 ? "border-t border-line lg:border-t-0" : "",
            index === 2 ? "lg:border-l" : "",
          ].join(" ")}
        >
          <dt className="text-sm text-fg-muted">{cell.label}</dt>
          <dd className="mt-2 text-2xl leading-8 font-medium text-fg">
            {loading ? <Skeleton className="h-8 w-20" /> : <span className="animate-fade-in">{cell.value}</span>}
          </dd>
          <dd className="mt-1 truncate text-xs text-fg-subtle">
            {loading ? <Skeleton className="h-4 w-24" /> : <span className="animate-fade-in">{cell.meta}</span>}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function Change({ value }) {
  const Icon = value >= 0 ? CaretUp : CaretDown;
  return (
    <span className={`tabular inline-flex items-center gap-1 ${value >= 0 ? "text-up" : "text-down"}`}>
      <Icon size={16} weight="fill" aria-hidden="true" />
      {formatPercent(value)}
    </span>
  );
}

function TableSkeleton() {
  return (
    <div className="overflow-hidden rounded-card border border-line bg-surface">
      <div className="flex h-10 items-center border-b border-line px-4">
        <Skeleton className="h-3 w-full max-w-md" />
      </div>
      {Array.from({ length: 6 }, (_, index) => (
        <div key={index} className="flex h-14 items-center gap-4 border-b border-line px-4 last:border-0">
          <div className="flex-1 space-y-1.5">
            <Skeleton className="h-3.5 w-16" />
            <Skeleton className="h-2.5 w-32" />
          </div>
          <Skeleton className="h-3.5 w-16" />
          <Skeleton className="h-3.5 w-14" />
          <Skeleton className="hidden h-3.5 w-14 lg:block" />
          <Skeleton className="hidden h-3.5 w-14 lg:block" />
          <Skeleton className="h-3.5 w-14" />
        </div>
      ))}
    </div>
  );
}
