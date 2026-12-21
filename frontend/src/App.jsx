import { useLayoutEffect, useRef, useState } from "react";
import { ChartLineUp, MonitorPlay, SignOut } from "@phosphor-icons/react";

import LoginPage from "./auth/LoginPage.jsx";
import { SessionProvider, useSession } from "./auth/Session.jsx";
import AnimePage from "./anime/AnimePage.jsx";
import FinancePage from "./finance/FinancePage.jsx";
import Logo from "./components/Logo.jsx";
import { ErrorBoundary } from "./components/Feedback.jsx";
import { ToastProvider } from "./components/Toast.jsx";
import { useRoute } from "./lib/hooks.js";

// Change here and in index.html's <title> to rename the app.
const APP_NAME = "NextUp";

const TABS = [
  { id: "anime", label: "Anime", icon: MonitorPlay },
  { id: "finance", label: "Finance", icon: ChartLineUp },
];

/**
 * App shell. Everything outside the content slot — header, tab bar, page
 * padding, max width — is identical for both tabs; only the content density
 * differs. Tabs are real links so every view is deep-linkable and the browser
 * back button behaves.
 */
export default function App() {
  return (
    <SessionProvider>
      <ErrorBoundary>
        <Gate />
      </ErrorBoundary>
    </SessionProvider>
  );
}

function Gate() {
  const { status } = useSession();
  if (status === "loading") {
    // Shown after a beat, so a fast session check never flashes it; a cold
    // start on Render can take ~30s, and a blank page looks broken.
    return (
      <div
        role="status"
        aria-busy="true"
        className="animate-fade-slow flex min-h-dvh flex-col items-center justify-center gap-3 text-sm text-fg-muted"
        style={{ "--delay": "600ms" }}
      >
        <Logo size={32} />
        Connecting to {APP_NAME}…
      </div>
    );
  }
  if (status === "anon") return <LoginPage appName={APP_NAME} />;
  return <Dashboard />;
}

function UserBadge() {
  const { user, logout } = useSession();
  return (
    <div className="ml-auto flex items-center gap-2">
      {user.avatar ? (
        <img src={user.avatar} alt="" width={28} height={28} className="h-7 w-7 rounded-full" />
      ) : (
        <span
          aria-hidden="true"
          className="flex h-7 w-7 items-center justify-center rounded-full bg-surface-3 text-xs font-medium text-fg"
        >
          {user.name.slice(0, 1).toUpperCase()}
        </span>
      )}
      <span className="hidden max-w-32 truncate text-sm text-fg-muted sm:inline">{user.name}</span>
      <button
        type="button"
        onClick={logout}
        aria-label="Sign out"
        title="Sign out"
        className="touch-target flex h-9 w-9 cursor-pointer items-center justify-center rounded-control text-fg-subtle transition-colors duration-150 hover:bg-surface-2 hover:text-fg"
      >
        <SignOut size={16} aria-hidden="true" />
      </button>
    </div>
  );
}

/**
 * Where the active tab's underline sits, inset 12px like the link's padding.
 * Re-measured when the nav resizes (web fonts, the wordmark showing at `sm`);
 * transitions switch on only after the first placement, so it never slides in
 * from the left edge on load.
 */
function useTabIndicator(navRef, tab) {
  const [bar, setBar] = useState(null);

  useLayoutEffect(() => {
    const nav = navRef.current;
    if (!nav) return undefined;
    const place = () => {
      const link = nav.querySelector(`[data-tab="${tab}"]`);
      if (!link) return;
      setBar((previous) => ({
        x: link.offsetLeft + 12,
        width: link.offsetWidth - 24,
        ready: previous !== null,
      }));
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(nav);
    return () => observer.disconnect();
  }, [navRef, tab]);

  return bar;
}

function Dashboard() {
  const { tab, param, navigate } = useRoute();
  const navRef = useRef(null);
  const bar = useTabIndicator(navRef, tab);

  // Pages enter from the side their tab sits on, so the two read as neighbours.
  const tabIndex = TABS.findIndex((item) => item.id === tab);
  const [entered, setEntered] = useState({ index: tabIndex, direction: 0 });
  if (entered.index !== tabIndex) {
    setEntered({ index: tabIndex, direction: tabIndex > entered.index ? 1 : -1 });
  }

  return (
    <ToastProvider>
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:top-3 focus:left-3 focus:z-[70] focus:rounded-control focus:bg-primary focus:px-3 focus:py-2 focus:text-sm focus:text-white"
      >
        Skip to content
      </a>

      {/* Clips the few pixels a page slides in from, so no sideways scrollbar flashes. */}
      <div className="min-h-dvh overflow-x-clip">
        <header className="sticky top-0 z-40 border-b border-line bg-bg">
          <div className="mx-auto flex h-14 max-w-7xl items-center gap-4 px-4 sm:px-6">
            <a
              href="#/anime"
              aria-label={`${APP_NAME} — home`}
              className="flex shrink-0 items-center gap-2 rounded-control transition-opacity duration-150 hover:opacity-80"
            >
              <Logo size={26} />
              <span className="hidden text-[15px] font-semibold text-fg sm:inline">
                {APP_NAME}
              </span>
            </a>

            <nav ref={navRef} aria-label="Sections" className="relative flex items-center gap-1">
              {TABS.map(({ id, label, icon: Icon }) => {
                const active = tab === id;
                return (
                  <a
                    key={id}
                    data-tab={id}
                    href={`#/${id}`}
                    aria-current={active ? "page" : undefined}
                    className={[
                      "touch-target relative flex items-center gap-2 rounded-control px-3 py-2",
                      "text-sm font-medium transition-colors duration-150",
                      active ? "text-fg" : "text-fg-subtle hover:bg-surface hover:text-fg-muted",
                    ].join(" ")}
                  >
                    {/* Hidden on the narrowest phones so Sign out still fits the header. */}
                    <Icon size={16} aria-hidden="true" className="max-[359px]:hidden" />
                    {label}
                  </a>
                );
              })}
              {bar ? (
                // One bar for all tabs, so it slides to the new one instead of blinking.
                <span
                  aria-hidden="true"
                  className={[
                    "pointer-events-none absolute -bottom-2.5 left-0 h-0.5 w-px origin-left bg-primary-fg",
                    bar.ready ? "transition-transform duration-300 ease-out-soft" : "",
                  ].join(" ")}
                  style={{ transform: `translateX(${bar.x}px) scaleX(${bar.width})` }}
                />
              ) : null}
            </nav>

            <UserBadge />
          </div>
        </header>

        <main id="main" className="mx-auto max-w-7xl px-4 pt-6 pb-16 sm:px-6">
          <div
            key={tab}
            className={
              entered.direction > 0
                ? "animate-enter-right"
                : entered.direction < 0
                  ? "animate-enter-left"
                  : ""
            }
          >
            <ErrorBoundary>
              {tab === "finance" ? (
                <FinancePage
                  openSymbol={param}
                  onOpenSymbol={(symbol) => navigate("finance", symbol)}
                />
              ) : (
                <AnimePage
                  openAnimeId={param ? Number(param) : null}
                  onOpenAnime={(animeId, morphFrom) => navigate("anime", animeId, { morphFrom })}
                />
              )}
            </ErrorBoundary>
          </div>
        </main>
      </div>
    </ToastProvider>
  );
}
