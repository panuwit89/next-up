import { useEffect, useState } from "react";

import Logo from "../components/Logo.jsx";
import { EpisodeTrack } from "../anime/AnimeCard.jsx";
import { formatPrice } from "../lib/format.js";
import { useTicker, useTweened } from "../lib/hooks.js";

const MESSAGES = {
  not_invited: "This Discord account is not allowed to use this dashboard.",
  bad_state: "The login expired or was opened in another tab. Please try again.",
  discord_error: "Discord could not be reached. Please try again.",
  not_configured: "Login is not set up on the server yet.",
};

export default function LoginPage({ appName }) {
  const reason = new URLSearchParams(window.location.search).get("login_error");
  const message = reason ? (MESSAGES[reason] ?? "Login failed. Please try again.") : null;

  return (
    <main className="relative isolate flex min-h-dvh flex-col overflow-hidden">
      <MarketLine />

      <header className="mx-auto flex h-16 w-full max-w-6xl items-center gap-2 px-6 lg:px-8">
        <Logo size={24} />
        <span className="text-[15px] font-semibold text-fg">{appName}</span>
      </header>

      <div className="mx-auto grid w-full max-w-6xl flex-1 content-center items-center gap-12 px-6 pb-16 pt-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,28rem)] lg:gap-16 lg:px-8 lg:pb-24">
        <section className="max-w-lg">
          <h1
            className="animate-rise-far text-4xl font-medium leading-[1.1] tracking-[-0.02em] text-fg sm:text-5xl"
            style={{ "--delay": "80ms" }}
          >
            Know what airs next and what moved today
          </h1>
          <p className="animate-rise-far mt-4 text-base text-fg-muted" style={{ "--delay": "180ms" }}>
            Your anime episodes and your stock watchlist, in one place
          </p>

          <div className="animate-rise-far mt-8" style={{ "--delay": "280ms" }}>
            {message ? (
              <p
                role="alert"
                className="mb-4 rounded-control border border-danger/30 bg-danger/10 px-3 py-2 text-sm text-danger"
              >
                {message}
              </p>
            ) : null}

            {/* A normal link: the whole OAuth round trip is server-side redirects. */}
            <a
              href="/auth/discord/login"
              className="touch-target inline-flex h-11 w-full items-center justify-center gap-2 rounded-control bg-fg px-5 text-sm font-medium text-bg transition-[background-color,transform] duration-150 ease-out-soft hover:bg-white active:scale-[0.98] sm:w-auto"
            >
              <DiscordMark />
              Continue with Discord
            </a>
            <p className="mt-3 text-xs text-fg-subtle">Only invited Discord accounts can sign in</p>
          </div>
        </section>

        <NextUpBoard />
      </div>
    </main>
  );
}

/* Discord's own mark. Phosphor's DiscordLogo has notches along its lower edge
   that read as gaps at button size. */
function DiscordMark() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true">
      <path d="M20.317 4.3698a19.7913 19.7913 0 00-4.8851-1.5152.0741.0741 0 00-.0785.0371c-.211.3753-.4447.8648-.6083 1.2495-1.8447-.2762-3.68-.2762-5.4868 0-.1636-.3933-.4058-.8742-.6177-1.2495a.077.077 0 00-.0785-.037 19.7363 19.7363 0 00-4.8852 1.515.0699.0699 0 00-.0321.0277C.5334 9.0458-.319 13.5799.0992 18.0578a.0824.0824 0 00.0312.0561c2.0528 1.5076 4.0413 2.4228 5.9929 3.0294a.0777.0777 0 00.0842-.0276c.4616-.6304.8731-1.2952 1.226-1.9942a.076.076 0 00-.0416-.1057c-.6528-.2476-1.2743-.5495-1.8722-.8923a.077.077 0 01-.0076-.1277c.1258-.0943.2517-.1923.3718-.2914a.0743.0743 0 01.0776-.0105c3.9278 1.7933 8.18 1.7933 12.0614 0a.0739.0739 0 01.0785.0095c.1202.099.246.1981.3728.2924a.077.077 0 01-.0066.1276 12.2986 12.2986 0 01-1.873.8914.0766.0766 0 00-.0407.1067c.3604.698.7719 1.3628 1.225 1.9932a.076.076 0 00.0842.0286c1.961-.6067 3.9495-1.5219 6.0023-3.0294a.077.077 0 00.0313-.0552c.5004-5.177-.8382-9.6739-3.5485-13.6604a.061.061 0 00-.0312-.0286zM8.02 15.3312c-1.1825 0-2.1569-1.0857-2.1569-2.419 0-1.3332.9555-2.4189 2.157-2.4189 1.2108 0 2.1757 1.0952 2.1568 2.419 0 1.3332-.9555 2.4189-2.1569 2.4189zm7.9748 0c-1.1825 0-2.1569-1.0857-2.1569-2.419 0-1.3332.9554-2.4189 2.1569-2.4189 1.2108 0 2.1757 1.0952 2.1568 2.419 0 1.3332-.946 2.4189-2.1568 2.4189Z" />
    </svg>
  );
}

/* ---------------------------------------------------------------------------
 * Sample data for the board. Nothing loads before login, so the board shows
 * what the dashboard looks like, not the user's own list.
 * ------------------------------------------------------------------------ */

const HOUR = 3600;
const WEEK = 7 * 24 * HOUR;

const SHOWS = [
  { title: "Lantern Street Couriers", episode: 9, watched: 6, aired: 8, total: 12, offset: 2 * 86400 + 17 * HOUR + 248 },
  { title: "The Quiet Orbit", episode: 5, watched: 4, aired: 4, total: 13, offset: 19 * HOUR + 1430 },
  { title: "Kitsune Bakery, Season 2", episode: 11, watched: 7, aired: 10, total: 12, offset: 4 * 86400 + 3 * HOUR + 3120 },
];

const STOCKS = [
  { symbol: "NVDA", price: 142.18, prevClose: 138.84, seed: 7 },
  { symbol: "TSM", price: 201.06, prevClose: 202.68, seed: 23 },
  { symbol: "AAPL", price: 236.4, prevClose: 234.92, seed: 41 },
];

const SPARK_POINTS = 32;

/** Seeded random numbers, so the charts look the same on every visit. */
function seeded(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A random walk that ends on `last`. */
function walk(seed, count, last, spread) {
  const random = seeded(seed);
  const points = [last];
  for (let i = 1; i < count; i += 1) points.unshift(points[0] * (1 + (random() - 0.5) * spread));
  return points;
}

function linePath(values, width, height, pad = 2) {
  const min = Math.min(...values);
  const range = Math.max(...values) - min || 1;
  return values
    .map((value, i) => {
      const x = (i / (values.length - 1)) * width;
      const y = pad + (1 - (value - min) / range) * (height - pad * 2);
      return `${i ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
}

/** 5d 17:04:12 — the dashboard's chip shows days and hours; the board counts every second. */
function countdown(seconds) {
  const days = Math.floor(seconds / 86400);
  const clock = [Math.floor((seconds % 86400) / HOUR), Math.floor((seconds % HOUR) / 60), seconds % 60]
    .map((part) => String(part).padStart(2, "0"))
    .join(":");
  return days > 0 ? `${days}d ${clock}` : clock;
}

const reducedMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

function NextUpBoard() {
  useTicker(1000);
  const now = Math.floor(Date.now() / 1000);
  const [airsAt] = useState(() => SHOWS.map((show) => now + show.offset));
  const [prices, setPrices] = useState(() =>
    STOCKS.map((stock) => walk(stock.seed, SPARK_POINTS, stock.price, 0.012)),
  );
  const [filled, setFilled] = useState(false);

  // Episode bars fill once the rows have risen in.
  useEffect(() => {
    const timer = setTimeout(() => setFilled(true), 900);
    return () => clearTimeout(timer);
  }, []);

  // One stock moves every couple of seconds, like a quiet market.
  useEffect(() => {
    if (reducedMotion()) return undefined;
    const random = seeded(Date.now());
    const timer = setInterval(() => {
      if (document.hidden) return;
      const index = Math.floor(random() * STOCKS.length);
      setPrices((current) =>
        current.map((series, i) => {
          if (i !== index) return series;
          const last = series[series.length - 1];
          return [...series.slice(1), +(last * (1 + (random() - 0.48) * 0.006)).toFixed(2)];
        }),
      );
    }, 2200);
    return () => clearInterval(timer);
  }, []);

  return (
    <div
      aria-hidden="true"
      className="animate-rise-far w-full rounded-card border border-line bg-surface shadow-[0_24px_64px_-24px_rgba(0,0,0,0.6)] lg:justify-self-end"
      style={{ "--delay": "360ms" }}
    >
      <div className="flex h-12 items-center justify-between border-b border-line px-5">
        <span className="flex items-center gap-2 text-sm font-medium text-fg">
          <span className="animate-live size-1.5 rounded-full bg-up" />
          Next up
        </span>
        <span className="tabular font-mono text-xs text-fg-subtle">
          {new Date(now * 1000).toLocaleTimeString("en-GB")}
        </span>
      </div>

      <p className="px-5 pb-1 pt-4 text-xs text-fg-subtle">Airing</p>
      <ul>
        {SHOWS.map((show, i) => {
          let target = airsAt[i];
          while (target <= now) target += WEEK; // an aired episode rolls to next week's
          return (
            <li
              key={show.title}
              className={`animate-rise-far px-5 py-3 ${i === 2 ? "hidden sm:block" : ""}`}
              style={{ "--delay": `${520 + i * 90}ms` }}
            >
              <div className="flex items-center justify-between gap-3">
                <span className="truncate text-sm text-fg">{show.title}</span>
                <span className="inline-flex h-6 shrink-0 items-center rounded-md bg-surface-2 px-2 font-mono text-xs text-fg-muted">
                  <span className="tabular">
                    Ep {show.episode} · {countdown(target - now)}
                  </span>
                </span>
              </div>
              <div className="mt-2 flex items-center gap-3">
                <EpisodeTrack
                  watched={filled ? show.watched : 0}
                  aired={filled ? show.aired : 0}
                  available={show.total}
                  className="h-1 flex-1 bg-surface-3"
                />
                <span
                  className={`shrink-0 whitespace-nowrap text-xs ${
                    show.aired > show.watched ? "text-primary-fg" : "text-fg-subtle"
                  }`}
                >
                  {show.aired > show.watched ? `${show.aired - show.watched} to watch` : "Caught up"}
                </span>
              </div>
            </li>
          );
        })}
      </ul>

      <div className="mx-5 mt-2 border-t border-line" />

      <p className="px-5 pb-1 pt-4 text-xs text-fg-subtle">Watchlist</p>
      <ul className="pb-3">
        {STOCKS.map((stock, i) => (
          <StockRow
            key={stock.symbol}
            stock={stock}
            series={prices[i]}
            className={i === 2 ? "hidden sm:grid" : "grid"}
            delay={820 + i * 90}
          />
        ))}
      </ul>
    </div>
  );
}

function StockRow({ stock, series, className, delay }) {
  const last = series[series.length - 1];
  const previous = series[series.length - 2];
  const shown = useTweened(last, 600);
  const change = ((last - stock.prevClose) / stock.prevClose) * 100;
  const up = change >= 0;

  return (
    <li
      className={`animate-rise-far ${className} h-12 grid-cols-[3rem_minmax(0,1fr)_5.5rem_4.5rem] items-center gap-3 px-5`}
      style={{ "--delay": `${delay}ms` }}
    >
      <span className="font-mono text-sm font-medium text-fg">{stock.symbol}</span>
      <svg viewBox="0 0 120 24" className="h-6 w-full" fill="none">
        <path
          d={linePath(series, 120, 24)}
          pathLength="1"
          stroke={up ? "var(--color-up)" : "var(--color-down)"}
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="animate-draw-slow"
          style={{ "--delay": `${delay + 200}ms`, "--draw": "1200ms" }}
        />
      </svg>
      {/* Keyed on the price, so each move replays the flash. */}
      <span
        key={last}
        className={`tabular rounded-md px-1 text-right text-sm text-fg ${
          last === previous ? "" : last > previous ? "animate-flash-up" : "animate-flash-down"
        }`}
      >
        {formatPrice(shown, "USD")}
      </span>
      <span className={`tabular text-right text-xs ${up ? "text-up" : "text-down"}`}>
        {up ? "+" : "−"}
        {Math.abs(change).toFixed(2)}%
      </span>
    </li>
  );
}

/* The logo's market line, drawn large across the bottom of the page. */
const LINE_WIDTH = 1600;
const LINE_HEIGHT = 480;
const MARKET = (() => {
  const random = seeded(2026);
  const values = [0];
  for (let i = 1; i < 120; i += 1) values.push(values[i - 1] + 0.35 + (random() - 0.5) * 3.2);
  const ema = [];
  values.forEach((value, i) => ema.push(i ? ema[i - 1] + (value - ema[i - 1]) * (2 / 13) : value));
  const line = linePath(values, LINE_WIDTH, LINE_HEIGHT, 48);
  const lastY = line.split(",").pop();
  return {
    line,
    ema: linePath(ema, LINE_WIDTH, LINE_HEIGHT, 48),
    area: `${line} L${LINE_WIDTH},${LINE_HEIGHT} L0,${LINE_HEIGHT} Z`,
    end: { x: LINE_WIDTH, y: Number(lastY) },
  };
})();

function MarketLine() {
  return (
    <svg
      aria-hidden="true"
      viewBox={`0 0 ${LINE_WIDTH} ${LINE_HEIGHT}`}
      preserveAspectRatio="xMidYMid slice"
      className="pointer-events-none absolute inset-x-0 bottom-0 -z-10 h-[55vh] w-full [mask-image:linear-gradient(to_right,transparent,black_55%)]"
      fill="none"
    >
      <defs>
        <linearGradient id="login-area" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="var(--color-up)" stopOpacity="0.12" />
          <stop offset="1" stopColor="var(--color-up)" stopOpacity="0" />
        </linearGradient>
      </defs>
      {[0.25, 0.5, 0.75].map((at) => (
        <line key={at} x1="0" x2={LINE_WIDTH} y1={LINE_HEIGHT * at} y2={LINE_HEIGHT * at} stroke="var(--color-line)" />
      ))}
      <path d={MARKET.area} fill="url(#login-area)" className="animate-fade-slow" style={{ "--delay": "1400ms" }} />
      <path
        d={MARKET.ema}
        pathLength="1"
        stroke="var(--color-fg-subtle)"
        strokeOpacity="0.5"
        strokeWidth="1.5"
        className="animate-draw-slow"
        style={{ "--delay": "500ms", "--draw": "2600ms" }}
      />
      <path
        d={MARKET.line}
        pathLength="1"
        stroke="var(--color-up)"
        strokeOpacity="0.7"
        strokeWidth="2"
        strokeLinejoin="round"
        className="animate-draw-slow"
        style={{ "--delay": "200ms", "--draw": "2600ms" }}
      />
      <g className="animate-fade-slow" style={{ "--delay": "2600ms" }}>
        <circle cx={MARKET.end.x - 4} cy={MARKET.end.y} r="5" fill="var(--color-up)" />
      </g>
    </svg>
  );
}
