import { useEffect, useLayoutEffect, useRef } from "react";
import { CaretDown, CaretUp, Trash, WarningCircle } from "@phosphor-icons/react";

import { formatNumber, formatPercent, formatPrice } from "../lib/format.js";
import { useTweened } from "../lib/hooks.js";

const COLUMNS = [
  { key: "symbol", label: "Symbol", align: "left", sortable: true },
  { key: "price", label: "Price", align: "right", sortable: true },
  { key: "change_pct", label: "Day change", align: "right", sortable: true },
  { key: "trend", label: "Trend", align: "left", sortable: false },
  { key: "week_1", label: "EMA 5", align: "right", sortable: true, dense: true },
  { key: "week_2", label: "EMA 10", align: "right", sortable: true, dense: true },
  { key: "month_1", label: "EMA 21", align: "right", sortable: true },
];

const sortValue = (row, key) => {
  if (key === "symbol") return row.symbol;
  if (key in (row.ema ?? {})) return row.ema[key];
  return row[key];
};

export function sortRows(rows, { key, direction }) {
  const factor = direction === "asc" ? 1 : -1;
  return [...rows].sort((left, right) => {
    const a = sortValue(left, key);
    const b = sortValue(right, key);
    if (a === b) return 0;
    if (a === null || a === undefined) return 1;
    if (b === null || b === undefined) return -1;
    return (typeof a === "string" ? a.localeCompare(b) : a - b) * factor;
  });
}

/**
 * Watchlist table. Each row's symbol is a real button so the drawer is
 * reachable by keyboard; clicking anywhere else on the row does the same thing
 * as a mouse affordance.
 */
export default function StockTable({ rows, sort, onSort, onOpen, onRemove, removing }) {
  const bodyRef = useRef(null);
  const tops = useRef(new Map());

  // FLIP: after a re-order, start each moved row at its old offset and let it
  // glide to the new one. offsetTop ignores transforms, so a running glide
  // never skews the next measurement.
  useLayoutEffect(() => {
    const body = bodyRef.current;
    if (!body) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const next = new Map();
    for (const row of body.rows) {
      const symbol = row.dataset.symbol;
      const top = row.offsetTop;
      next.set(symbol, top);
      const before = tops.current.get(symbol);
      if (!reduce && before !== undefined && before !== top) {
        row.animate([{ transform: `translateY(${before - top}px)` }, { transform: "none" }], {
          duration: 320,
          easing: "cubic-bezier(0.22, 1, 0.36, 1)", // --ease-out-soft
        });
      }
    }
    tops.current = next;
  }, [rows]);

  return (
    <div className="relative overflow-x-auto rounded-card border border-line bg-surface">
      <table className="w-full min-w-[640px] border-collapse text-sm">
        <thead>
          <tr className="border-b border-line">
            {COLUMNS.map((column) => {
              const active = sort.key === column.key;
              return (
                <th
                  key={column.key}
                  scope="col"
                  aria-sort={
                    !column.sortable
                      ? undefined
                      : active
                        ? sort.direction === "asc"
                          ? "ascending"
                          : "descending"
                        : "none"
                  }
                  className={[
                    "h-10 px-4 text-xs font-medium text-fg-subtle",
                    column.align === "right" ? "text-right" : "text-left",
                    column.dense ? "hidden lg:table-cell" : "",
                  ].join(" ")}
                >
                  {column.sortable ? (
                  <button
                    type="button"
                    onClick={() => onSort(column.key)}
                    className={[
                      "inline-flex h-10 cursor-pointer items-center gap-1 transition-colors duration-150 hover:text-fg",
                      active ? "text-fg" : "",
                      column.align === "right" ? "flex-row-reverse" : "",
                    ].join(" ")}
                  >
                    {column.label}
                    {active ? (
                      sort.direction === "asc" ? (
                        <CaretUp size={12} weight="bold" aria-hidden="true" />
                      ) : (
                        <CaretDown size={12} weight="bold" aria-hidden="true" />
                      )
                    ) : null}
                  </button>
                  ) : (
                    column.label
                  )}
                </th>
              );
            })}
            <th scope="col" className="h-10 w-14 px-4">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>

        <tbody ref={bodyRef} className="stagger">
          {rows.map((row, index) => (
            <Row
              key={row.symbol}
              row={row}
              index={Math.min(index, 12)}
              onOpen={() => onOpen(row.symbol)}
              onRemove={() => onRemove(row.symbol)}
              removing={removing === row.symbol}
            />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Row({ row, index, onOpen, onRemove, removing }) {
  const { symbol, company_name: name, currency, price, change_pct: changePct, ema, error } = row;
  const positive = (changePct ?? 0) >= 0;
  const DirectionIcon = positive ? CaretUp : CaretDown;

  const rowRef = useRef(null);
  const previousPrice = useRef(price);
  const shownPrice = useTweened(price);

  // Tint the row green/red for a moment when a refresh moves its price. The
  // first render only records the price, so loading the page never flashes.
  useEffect(() => {
    const before = previousPrice.current;
    previousPrice.current = price;
    const element = rowRef.current;
    if (!element || typeof before !== "number" || typeof price !== "number" || before === price) {
      return;
    }
    element.classList.remove("animate-flash-up", "animate-flash-down");
    void element.offsetWidth; // restart the animation if one is still running
    element.classList.add(price > before ? "animate-flash-up" : "animate-flash-down");
  }, [price]);

  if (error) {
    return (
      <tr data-symbol={symbol} style={{ "--i": index }} className="h-14 border-b border-line last:border-0">
        <td className="px-4">
          <span className="font-medium text-fg">{symbol}</span>
          <span className="block max-w-[22ch] truncate text-xs text-fg-subtle">{name}</span>
        </td>
        {/* Spans every data column; the two dense EMA columns only exist on lg. */}
        <td colSpan={6} className="px-4">
          <span className="flex items-center gap-2 text-xs text-fg-muted">
            <WarningCircle size={16} weight="fill" aria-hidden="true" className="shrink-0 text-warn" />
            {error}
          </span>
        </td>
        <td className="px-4 text-right">
          <RemoveButton symbol={symbol} onRemove={onRemove} removing={removing} />
        </td>
      </tr>
    );
  }

  return (
    <tr
      ref={rowRef}
      data-symbol={symbol}
      style={{ "--i": index }}
      onClick={onOpen}
      className="h-14 cursor-pointer border-b border-line transition-colors duration-150 last:border-0 hover:bg-surface-2"
    >
      <td className="px-4">
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            onOpen();
          }}
          className="cursor-pointer text-left"
        >
          <span className="font-medium text-fg">{symbol}</span>
        </button>
        <span className="block max-w-[22ch] truncate text-xs text-fg-subtle" title={name}>
          {name}
        </span>
      </td>

      <td className="tabular px-4 text-right text-fg">{formatPrice(shownPrice, currency)}</td>

      <td
        className={`tabular px-4 text-right ${
          changePct === null || changePct === undefined
            ? "text-fg-subtle"
            : positive
              ? "text-up"
              : "text-down"
        }`}
      >
        <span className="inline-flex items-center gap-1">
          {changePct === null || changePct === undefined ? null : (
            <DirectionIcon size={12} weight="fill" aria-hidden="true" />
          )}
          {formatPercent(changePct)}
        </span>
      </td>

      <td className="px-4">
        <TrendTrack price={price} ema={ema} />
      </td>

      <td className="tabular hidden px-4 text-right text-fg-muted lg:table-cell">
        {formatNumber(ema?.week_1)}
      </td>
      <td className="tabular hidden px-4 text-right text-fg-muted lg:table-cell">
        {formatNumber(ema?.week_2)}
      </td>
      <td className="tabular px-4 text-right text-fg-muted">{formatNumber(ema?.month_1)}</td>

      <td className="px-4 text-right">
        <RemoveButton symbol={symbol} onRemove={onRemove} removing={removing} />
      </td>
    </tr>
  );
}

function RemoveButton({ symbol, onRemove, removing }) {
  return (
    <button
      type="button"
      disabled={removing}
      aria-label={`Remove ${symbol} from watchlist`}
      onClick={(event) => {
        event.stopPropagation();
        onRemove();
      }}
      className="touch-target inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-control text-fg-subtle transition-colors hover:bg-danger/10 hover:text-danger disabled:opacity-40"
    >
      <Trash size={16} aria-hidden="true" />
    </button>
  );
}

const TRACK_WIDTH = 96;
const TRACK_HEIGHT = 20;
const EMA_TICKS = [
  { key: "month_1", label: "21-day", height: 12 },
  { key: "week_2", label: "10-day", height: 9 },
  { key: "week_1", label: "5-day", height: 6 },
];

/**
 * Where today's price sits against its three EMAs, on one shared scale. The
 * dashed track is the same reference-line language as the chart's previous
 * close; the coloured segment is the distance from the 21-day EMA, so a long
 * green bar reads as "well above trend" before any number is read.
 */
function TrendTrack({ price, ema }) {
  const ticks = EMA_TICKS.filter((tick) => typeof ema?.[tick.key] === "number");
  if (typeof price !== "number" || !ticks.length) {
    return <span className="text-fg-subtle">—</span>;
  }

  const values = [price, ...ticks.map((tick) => ema[tick.key])];
  let min = Math.min(...values);
  let max = Math.max(...values);
  const pad = (max - min) * 0.15 || price * 0.01;
  min -= pad;
  max += pad;
  const xAt = (value) => 4 + ((value - min) / (max - min)) * (TRACK_WIDTH - 8);
  const mid = TRACK_HEIGHT / 2;

  const trendValue = ema.month_1 ?? ema[ticks[0].key];
  const above = price >= trendValue;
  const color = above ? "var(--color-up)" : "var(--color-down)";
  const position = ticks
    .map((tick) => `${price >= ema[tick.key] ? "above" : "below"} the ${tick.label} EMA`)
    .join(", ");

  return (
    <svg
      width={TRACK_WIDTH}
      height={TRACK_HEIGHT}
      viewBox={`0 0 ${TRACK_WIDTH} ${TRACK_HEIGHT}`}
      role="img"
      aria-label={`Price is ${position}`}
      className="block"
    >
      <line
        x1="4"
        x2={TRACK_WIDTH - 4}
        y1={mid}
        y2={mid}
        stroke="var(--color-fg-subtle)"
        strokeDasharray="2 3"
        opacity="0.5"
      />
      <line
        x1={xAt(trendValue)}
        x2={xAt(price)}
        y1={mid}
        y2={mid}
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
      />
      {ticks.map((tick) => (
        <line
          key={tick.key}
          x1={xAt(ema[tick.key])}
          x2={xAt(ema[tick.key])}
          y1={mid - tick.height / 2}
          y2={mid + tick.height / 2}
          stroke="var(--color-fg-muted)"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
      ))}
      <circle cx={xAt(price)} cy={mid} r="3.5" fill={color} stroke="var(--color-surface)" strokeWidth="1.5" />
    </svg>
  );
}
