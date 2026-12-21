import { useCallback, useState } from "react";
import { ArrowSquareOut, CaretDown, CaretUp, Newspaper, Trash, X } from "@phosphor-icons/react";

import PriceChart from "./PriceChart.jsx";
import Button from "../components/Button.jsx";
import { EmptyState, ErrorState, Skeleton } from "../components/Feedback.jsx";
import { Drawer, useOverlayClose } from "../components/Overlay.jsx";
import { getStockDetail, getStockNews } from "../lib/api.js";
import { useAsync } from "../lib/hooks.js";
import {
  currencySign,
  formatCompact,
  formatNumber,
  formatPercent,
  formatPrice,
  formatSigned,
} from "../lib/format.js";

const RANGES = [
  { key: "1d", label: "1D" },
  { key: "5d", label: "5D" },
  { key: "1mo", label: "1M" },
  { key: "6mo", label: "6M" },
  { key: "ytd", label: "YTD" },
  { key: "1y", label: "1Y" },
  { key: "5y", label: "5Y" },
  { key: "max", label: "MAX" },
];

const MARKET_STATE_LABELS = {
  REGULAR: "Market open",
  PRE: "Pre-market",
  POST: "After hours",
  PREPRE: "Pre-market",
  POSTPOST: "Closed",
  CLOSED: "Market closed",
};

export default function StockDrawer({ symbol, onClose, onRemove }) {
  const [range, setRange] = useState("1d");
  const [showEma, setShowEma] = useState(true);

  const detail = useAsync(
    useCallback((signal) => getStockDetail(symbol, range, signal), [symbol, range]),
    [symbol, range],
  );
  const news = useAsync(
    useCallback((signal) => getStockNews(symbol, signal), [symbol]),
    [symbol],
  );

  const data = detail.data;
  const positive = (data?.change ?? 0) >= 0;
  const DirectionIcon = positive ? CaretUp : CaretDown;

  return (
    <Drawer open onClose={onClose} label={`${symbol} details`}>
      <header className="flex items-start gap-3 border-b border-line px-6 py-4">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-lg font-medium text-fg">{symbol}</h2>
            {data?.market_state ? (
              <span className="flex items-center gap-2 text-xs text-fg-muted">
                <span
                  aria-hidden="true"
                  className={`h-1.5 w-1.5 rounded-full ${
                    data.market_state === "REGULAR" ? "bg-up" : "bg-fg-subtle"
                  }`}
                />
                {MARKET_STATE_LABELS[data.market_state] ?? data.market_state}
              </span>
            ) : null}
          </div>
          <p className="mt-1 truncate text-sm text-fg-muted">
            {data?.company_name ?? <span className="opacity-0">placeholder</span>}
            {data?.exchange ? <span className="text-fg-subtle"> · {data.exchange}</span> : null}
          </p>
        </div>
        <CloseButton />
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 py-6">
        {/* Only the first load shows the skeleton: a range change keeps the
            tabs mounted so keyboard focus stays on the one just pressed. */}
        {detail.loading && !data ? (
          <DetailSkeleton />
        ) : detail.error && !data ? (
          <ErrorState error={detail.error} onRetry={detail.reload} />
        ) : (
          // Fades over the skeleton it replaces, which is laid out to the same shape.
          <div className="animate-fade-in">
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <span className="tabular text-3xl font-medium text-fg">
                {formatPrice(data.price, data.currency)}
              </span>
              <span
                className={`tabular flex items-center gap-1 text-sm ${
                  positive ? "text-up" : "text-down"
                }`}
              >
                <DirectionIcon size={12} weight="fill" aria-hidden="true" />
                {formatSigned(data.change)} ({formatPercent(data.change_pct)})
              </span>
              <span className="text-xs text-fg-subtle">
                {data.currency ? `${data.currency} · ` : ""}since previous close
              </span>
            </div>

            <div
              role="tablist"
              aria-label="Chart range"
              className="mt-4 flex flex-wrap gap-1 border-b border-line pb-2"
            >
              {RANGES.map((option) => {
                const active = option.key === range;
                return (
                  <button
                    key={option.key}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setRange(option.key)}
                    className={[
                      "h-8 cursor-pointer rounded-control px-3 text-xs font-medium",
                      "transition-colors duration-150",
                      active
                        ? "bg-surface-2 text-fg shadow-[inset_0_0_0_1px_var(--color-line-strong)]"
                        : "text-fg-subtle hover:bg-surface-2 hover:text-fg-muted",
                    ].join(" ")}
                  >
                    {option.label}
                  </button>
                );
              })}

              <label className="ml-auto flex cursor-pointer items-center gap-1.5 self-center text-xs text-fg-muted select-none">
                <input
                  type="checkbox"
                  checked={showEma}
                  onChange={(event) => setShowEma(event.target.checked)}
                  className="h-3.5 w-3.5 cursor-pointer accent-[var(--color-primary)]"
                />
                EMA
              </label>
            </div>

            {detail.error ? (
              <div className="mt-3">
                <ErrorState error={detail.error} onRetry={detail.reload} compact />
              </div>
            ) : null}

            <div
              className={`mt-3 transition-opacity duration-150 ${detail.loading ? "opacity-50" : ""}`}
              aria-busy={detail.loading}
            >
              <PriceChart
                candles={data.candles ?? []}
                previousClose={data.previous_close}
                currency={data.currency}
                interval={data.interval}
                positive={positive}
                showEma={showEma}
              />
            </div>

            <Stats data={data} />

            <NewsSection news={news} />

            {/* Removing a symbol is fully reversible — the undo in the toast
                re-adds it — so this needs no confirmation step. */}
            <div className="mt-8 border-t border-line pt-4">
              <Button size="sm" variant="danger" onClick={() => onRemove(symbol)}>
                <Trash size={15} aria-hidden="true" />
                Remove from watchlist
              </Button>
            </div>
          </div>
        )}
      </div>
    </Drawer>
  );
}

/** Rendered inside the Drawer so it can request an animated close. */
function CloseButton() {
  const requestClose = useOverlayClose();
  return (
    <Button variant="ghost" size="icon" onClick={requestClose} aria-label="Close details">
      <X size={16} aria-hidden="true" />
    </Button>
  );
}

function Stats({ data }) {
  const profile = data.profile ?? {};
  const sign = currencySign(data.currency);

  const rows = [
    ["Open", data.open === null || data.open === undefined ? "—" : sign + formatNumber(data.open)],
    ["Previous close", data.previous_close ? sign + formatNumber(data.previous_close) : "—"],
    ["Day high", data.day_high ? sign + formatNumber(data.day_high) : "—"],
    ["Day low", data.day_low ? sign + formatNumber(data.day_low) : "—"],
    [
      "52-week high",
      data.fifty_two_week_high ? sign + formatNumber(data.fifty_two_week_high) : "—",
    ],
    ["52-week low", data.fifty_two_week_low ? sign + formatNumber(data.fifty_two_week_low) : "—"],
    ["Market cap", profile.market_cap ? formatCompact(profile.market_cap) : "—"],
    ["P/E ratio", profile.pe_ratio ? formatNumber(profile.pe_ratio) : "—"],
    ["Forward P/E", profile.forward_pe ? formatNumber(profile.forward_pe) : "—"],
    ["Dividend yield", formatDividendYield(profile.dividend_yield)],
  ];

  return (
    <section className="mt-6">
      <h3 className="mb-2 text-sm font-medium text-fg">Stats</h3>
      <dl className="grid grid-cols-2 gap-x-6">
        {rows.map(([label, value]) => (
          <div
            key={label}
            className="flex h-10 items-center justify-between border-b border-line text-sm"
          >
            <dt className="text-fg-muted">{label}</dt>
            <dd className="tabular text-fg">{value}</dd>
          </div>
        ))}
      </dl>
      {profile.sector ? (
        <p className="mt-2 text-xs text-fg-subtle">Sector · {profile.sector}</p>
      ) : null}
    </section>
  );
}

/**
 * yfinance reports `dividendYield` as a fraction on some versions and as a
 * percentage on others. Values at or below 1 are treated as fractions, which is
 * right for every yield except the ambiguous 0–1% band.
 */
function formatDividendYield(value) {
  if (!value) return "—";
  return `${formatNumber(value <= 1 ? value * 100 : value)}%`;
}

function NewsSection({ news }) {
  return (
    <section className="mt-6">
      <h3 className="mb-2 text-sm font-medium text-fg">News</h3>

      {news.loading ? (
        <ul className="space-y-3">
          {Array.from({ length: 3 }, (_, index) => (
            <li key={index} className="space-y-2">
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-3 w-24" />
            </li>
          ))}
        </ul>
      ) : news.error ? (
        <ErrorState error={news.error} onRetry={news.reload} compact />
      ) : !news.data?.articles?.length ? (
        <EmptyState
          icon={Newspaper}
          title="No headlines right now"
          description="NewsAPI's free tier is rate-limited and results are cached for 6 hours."
        />
      ) : (
        <ul className="stagger space-y-1">
          {news.data.articles.map((article, index) => (
            <li key={article.url} style={{ "--i": index }}>
              <a
                href={article.url}
                target="_blank"
                rel="noreferrer"
                className="group -mx-2 flex gap-2 rounded-control px-2 py-2 transition-colors hover:bg-surface-2"
              >
                <div className="min-w-0 flex-1">
                  <p className="text-sm leading-snug text-fg group-hover:text-primary-fg">
                    {article.title}
                  </p>
                  <p className="mt-0.5 text-xs text-fg-subtle">{article.source}</p>
                </div>
                <ArrowSquareOut
                  size={14}
                  aria-hidden="true"
                  className="mt-1 shrink-0 text-fg-subtle opacity-0 transition-opacity group-hover:opacity-100"
                />
              </a>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function DetailSkeleton() {
  return (
    <div>
      <Skeleton className="h-9 w-40" />
      <Skeleton className="mt-2 h-4 w-32" />
      <Skeleton className="mt-4 h-8 w-full" />
      <Skeleton className="mt-3 h-[300px] w-full" />
      <Skeleton className="mt-6 h-4 w-16" />
      <div className="mt-2 grid grid-cols-2 gap-x-6">
        {Array.from({ length: 10 }, (_, index) => (
          <Skeleton key={index} className="my-2 h-4 w-full" />
        ))}
      </div>
    </div>
  );
}
