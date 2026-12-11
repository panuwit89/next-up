import { useEffect, useState } from "react";

import Logo from "../components/Logo.jsx";
import { Skeleton } from "../components/Feedback.jsx";
import { EpisodeTrack } from "../anime/AnimeCard.jsx";
import { getShowcase } from "../lib/api.js";
import { formatPercent, formatPrice } from "../lib/format.js";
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

      <div className="mx-auto grid w-full max-w-6xl flex-1 grid-cols-[minmax(0,1fr)] content-center items-center gap-12 px-6 pb-16 pt-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,28rem)] lg:gap-16 lg:px-8 lg:pb-24">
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
 * The board: this season's top-rated anime and the US indices, both public
 * data served without a login by /api/public/showcase.
 * ------------------------------------------------------------------------ */

const HOUR = 3600;
const POLL_MS = 60_000;

/** Seeded random numbers, so the background line looks the same on every visit. */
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

/** Fetch now, then every minute while the tab is visible. A failed poll keeps the last data. */
function useShowcase() {
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let controller;
    const load = () => {
      if (document.hidden) return;
      controller?.abort();
      controller = new AbortController();
      getShowcase(controller.signal)
        .then((next) => {
          setData(next);
          setFailed(false);
        })
        .catch((error) => {
          if (error.name !== "AbortError") setFailed(true);
        });
    };
    load();
    const timer = setInterval(load, POLL_MS);
    document.addEventListener("visibilitychange", load);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", load);
      controller?.abort();
    };
  }, []);

  return { data, failed };
}

function NextUpBoard() {
  useTicker(1000);
  const { data, failed } = useShowcase();
  const now = Math.floor(Date.now() / 1000);
  const loading = !data && !failed;

  // Nothing to show: keep the page to the headline and the button.
  if (!loading && !data?.anime?.length && !data?.indices?.items?.length) return null;

  const season = data?.season;
  const indices = data?.indices;

  return (
    <div
      className="animate-rise-far w-full rounded-card border border-line bg-surface lg:justify-self-end"
      style={{ "--delay": "360ms" }}
    >
      <div className="flex h-12 items-center justify-between border-b border-line px-5">
        <span className="flex items-center gap-2 text-sm font-medium text-fg">
          <span className="animate-live size-1.5 rounded-full bg-up" aria-hidden="true" />
          Next up
        </span>
        <span className="tabular font-mono text-xs text-fg-subtle" aria-hidden="true">
          {new Date(now * 1000).toLocaleTimeString("en-GB")}
        </span>
      </div>

      {loading || data.anime?.length ? (
        <section aria-label="Top rated anime this season">
          <p className="px-5 pb-1 pt-4 text-xs text-fg-subtle">
            {season ? `${season.name} ${season.year} · top rated` : "This season · top rated"}
          </p>
          <ul>
            {loading
              ? [0, 1, 2].map((i) => <RowSkeleton key={i} hideOnMobile={i === 2} />)
              : data.anime.map((show, i) => (
                  <AnimeRow key={show.id} show={show} now={now} index={i} hideOnMobile={i === 2} />
                ))}
          </ul>
        </section>
      ) : null}

      {loading || indices?.items?.length ? (
        <section aria-label="US index ETFs">
          <div className="mx-5 mt-2 border-t border-line" />
          <p className="flex items-center gap-1.5 px-5 pb-1 pt-4 text-xs text-fg-subtle">
            US markets
            {indices ? (
              <>
                <span aria-hidden="true">·</span>
                <span className={indices.market_open ? "text-up" : undefined}>
                  {indices.market_open ? "Open" : "Closed, last close"}
                </span>
              </>
            ) : null}
          </p>
          <ul className="pb-3">
            {loading
              ? [0, 1, 2].map((i) => <RowSkeleton key={i} hideOnMobile={i === 2} />)
              : indices.items.map((item, i) => (
                  <IndexRow key={item.symbol} item={item} delay={160 + i * 90} hideOnMobile={i === 2} />
                ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

function RowSkeleton({ hideOnMobile }) {
  return (
    <li className={`px-5 py-3 ${hideOnMobile ? "hidden sm:block" : ""}`} aria-hidden="true">
      <Skeleton className="h-4 w-2/3" />
      <Skeleton className="mt-2 h-1 w-full" />
    </li>
  );
}

function AnimeRow({ show, now, index, hideOnMobile }) {
  const next = show.next_episode;
  const left = next ? next.airing_at - now : null;

  return (
    <li
      className={`animate-rise-far px-5 py-3 ${hideOnMobile ? "hidden sm:block" : ""}`}
      style={{ "--delay": `${index * 90}ms` }}
    >
      <div className="flex items-center justify-between gap-3">
        <span className="truncate text-sm text-fg" title={show.title}>
          {show.title}
        </span>
        <span className="inline-flex h-6 shrink-0 items-center rounded-md bg-surface-2 px-2 font-mono text-xs text-fg-muted">
          <span className="tabular">
            {next ? `Ep ${next.episode} · ${left > 0 ? countdown(left) : "airing now"}` : "Finished"}
          </span>
        </span>
      </div>
      <div className="mt-2 flex items-center gap-3">
        {show.episodes ? (
          <div className="flex-1">
            {/* The track's progressbar role reports watched episodes; nobody has watched here. */}
            <div aria-hidden="true">
              <EpisodeTrack
                watched={0}
                aired={show.aired ?? 0}
                available={show.episodes}
                className="h-1 bg-surface-3"
              />
            </div>
            <span className="sr-only">
              {show.aired ?? 0} of {show.episodes} episodes aired
            </span>
          </div>
        ) : (
          <>
            {/* No announced total, so no fraction: a solid run for what aired, then a
                dashed tail that fades out, because nobody knows where it ends. */}
            <div className="flex h-1 flex-1 overflow-hidden rounded-full" aria-hidden="true">
              <div className="w-2/3 rounded-full bg-primary-fg" />
              <div className="flex-1 bg-[repeating-linear-gradient(90deg,var(--color-primary-fg)_0_4px,transparent_4px_8px)] opacity-50 [mask-image:linear-gradient(to_right,black,transparent)]" />
            </div>
            <span className="shrink-0 whitespace-nowrap text-xs text-fg-subtle">
              {show.aired ?? 0} aired
            </span>
          </>
        )}
        <span className="shrink-0 whitespace-nowrap text-xs text-primary-fg">
          {show.score ? `Score ${show.score}` : "Not scored yet"}
        </span>
      </div>
    </li>
  );
}

function IndexRow({ item, delay, hideOnMobile }) {
  const shown = useTweened(item.price, 600);
  const [previous, setPrevious] = useState(item.price);
  const [flash, setFlash] = useState("");
  const up = (item.change_pct ?? 0) >= 0;

  // A real price change since the last poll flashes the cell, green or red.
  if (item.price !== previous) {
    setFlash(item.price > previous ? "animate-flash-up" : "animate-flash-down");
    setPrevious(item.price);
  }

  return (
    <li
      className={`animate-rise-far ${hideOnMobile ? "hidden sm:grid" : "grid"} h-12 grid-cols-[5.5rem_minmax(0,1fr)_4.5rem] items-center gap-3 px-5 sm:grid-cols-[5.5rem_minmax(0,1fr)_6rem_4.5rem]`}
      style={{ "--delay": `${delay}ms` }}
    >
      {/* An ETF, not the index itself: the ticker leads so its price is never read as index points. */}
      <span className="min-w-0 leading-tight">
        <span className="block font-mono text-sm font-medium text-fg">{item.symbol}</span>
        <span className="block truncate text-xs text-fg-subtle">{item.tracks}</span>
      </span>
      {/* Too narrow for a sparkline on a phone: the price takes the middle column. */}
      {item.series?.length > 1 ? (
        <svg viewBox="0 0 120 24" className="hidden h-6 w-full sm:block" fill="none" aria-hidden="true">
          <path
            d={linePath(item.series, 120, 24)}
            pathLength="1"
            stroke={up ? "var(--color-up)" : "var(--color-down)"}
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="animate-draw-slow"
            style={{ "--delay": `${delay + 200}ms`, "--draw": "1200ms" }}
          />
        </svg>
      ) : (
        <span className="hidden sm:block" />
      )}
      <span key={item.price} className={`tabular rounded-md px-1 text-right text-sm text-fg ${flash}`}>
        {formatPrice(shown, "USD")}
      </span>
      <span className={`tabular text-right text-xs ${up ? "text-up" : "text-down"}`}>
        {formatPercent(item.change_pct)}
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
