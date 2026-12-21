import { useCallback, useEffect, useMemo, useState } from "react";
import { CaretRight, CheckSquare, MonitorPlay, Plus, Trash, X } from "@phosphor-icons/react";

import AddAnimeDialog from "./AddAnimeDialog.jsx";
import AnimeCard from "./AnimeCard.jsx";
import EpisodePicker from "./EpisodePicker.jsx";
import Button from "../components/Button.jsx";
import { EmptyState, ErrorState, Skeleton } from "../components/Feedback.jsx";
import { useToast } from "../components/Toast.jsx";
import { getAnime, unsubscribeAnime } from "../lib/api.js";
import { useAsync, useTicker } from "../lib/hooks.js";

const SECTIONS = [
  { key: "on_air", label: "On air", hint: "airing now", defaultOpen: true },
  {
    key: "finished_watching",
    label: "Catching up",
    hint: "finished airing · still watching",
    defaultOpen: true,
  },
  { key: "finished_done", label: "Completed", hint: "watched every episode", defaultOpen: false },
];

const STORAGE_KEY = "dashboard.anime.sections";
// Matches .animate-leave, so removed cards finish fading before the grid closes up.
const LEAVE_MS = 200;
const STACK_LIMIT = 4;

/** Re-derive the group an item belongs to, mirroring `web/anime_service.py`. */
function groupFor(item) {
  if (item.next_episode) return "on_air";
  if (item.total_episodes && item.watched_episode >= item.total_episodes) return "finished_done";
  return "finished_watching";
}

/** Apply a local edit and move the card between groups if the rule now differs. */
function regroup(data, animeId, changes) {
  if (!data?.groups) return data;

  const groups = { ...data.groups };
  let moved = null;

  for (const key of Object.keys(groups)) {
    const index = groups[key].findIndex((item) => item.anime_id === animeId);
    if (index === -1) continue;
    moved = { ...groups[key][index], ...changes };
    groups[key] = groups[key].filter((item) => item.anime_id !== animeId);
    break;
  }
  if (!moved) return data;

  const target = groupFor(moved);
  groups[target] = [...groups[target], moved].sort(
    (a, b) => (b.latest_episode_at ?? 0) - (a.latest_episode_at ?? 0),
  );
  return { ...data, groups };
}

export default function AnimePage({ openAnimeId, onOpenAnime }) {
  const toast = useToast();
  const { data, error, loading, reload, patch } = useAsync(getAnime);

  const [selectMode, setSelectMode] = useState(false);
  const [selected, setSelected] = useState(() => new Set());
  const [addOpen, setAddOpen] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [leaving, setLeaving] = useState(() => new Set());
  const [open, setOpen] = useState(() => {
    let stored = null;
    try {
      stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");
    } catch {
      // A corrupt value is only a layout preference: fall back to the defaults.
    }
    return stored && typeof stored === "object"
      ? stored
      : Object.fromEntries(SECTIONS.map((s) => [s.key, s.defaultOpen]));
  });

  // Keeps the "next episode in 4h 12m" pills honest.
  useTicker(60_000);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(open));
  }, [open]);

  const allItems = useMemo(
    () => (data?.groups ? Object.values(data.groups).flat() : []),
    [data],
  );
  const trackedIds = useMemo(
    () => new Set(allItems.map((item) => item.anime_id)),
    [allItems],
  );

  const sections = useMemo(
    () =>
      SECTIONS.map((section) => ({
        ...section,
        items: data?.groups?.[section.key] ?? [],
      })),
    [data],
  );

  const openItem = openAnimeId
    ? allItems.find((item) => item.anime_id === openAnimeId) ?? null
    : null;

  const closePicker = useCallback(() => onOpenAnime(null), [onOpenAnime]);

  // A deep link to a show that isn't (or is no longer) in the list.
  const missing = Boolean(openAnimeId && data && !loading && !openItem);
  useEffect(() => {
    if (!missing) return;
    toast.error("That show isn't in your list");
    closePicker();
  }, [missing, toast, closePicker]);

  // A failed refresh keeps the list on screen and says so.
  useEffect(() => {
    if (error && data) toast.error(`Couldn't refresh your list: ${error.message}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [error]);

  const handleProgress = useCallback(
    (animeId, watched) => patch((current) => regroup(current, animeId, { watched_episode: watched })),
    [patch],
  );

  const handlePlatform = useCallback(
    (animeId, platform) => patch((current) => regroup(current, animeId, { platform })),
    [patch],
  );

  const handleOffset = useCallback(
    (animeId, offsetMinutes) =>
      patch((current) => regroup(current, animeId, { offset_minutes: offsetMinutes })),
    [patch],
  );

  const remove = async (animeIds, label) => {
    setRemoving(true);
    try {
      await unsubscribeAnime(animeIds);
      toast.success(label);
      setSelected(new Set());
      setSelectMode(false);
      closePicker();

      // Let the cards leave, drop them locally, then refetch in the background.
      const gone = new Set(animeIds);
      setLeaving(gone);
      await new Promise((resolve) => setTimeout(resolve, LEAVE_MS));
      patch((current) =>
        current?.groups
          ? {
              ...current,
              groups: Object.fromEntries(
                Object.entries(current.groups).map(([key, items]) => [
                  key,
                  items.filter((item) => !gone.has(item.anime_id)),
                ]),
              ),
            }
          : current,
      );
      setLeaving(new Set());
      reload();
    } catch (requestError) {
      toast.error(requestError.message);
    } finally {
      setRemoving(false);
    }
  };

  const toggleSelected = (animeId) =>
    setSelected((current) => {
      const next = new Set(current);
      next.has(animeId) ? next.delete(animeId) : next.add(animeId);
      return next;
    });

  const behindCount = allItems.reduce((total, item) => {
    // Only aired episodes can be watched; same rule as the card's "to watch".
    const available = item.total_episodes ?? item.latest_episode ?? 0;
    const aired = Math.min(available, item.latest_episode ?? available);
    return total + Math.max(0, aired - item.watched_episode);
  }, 0);

  return (
    <>
      <div className="mb-6 flex flex-wrap items-end gap-3">
        <div className="mr-auto">
          <h1 className="text-2xl font-medium text-fg">Anime</h1>
          <p className="mt-1 text-sm text-fg-muted">
            {loading && !data ? (
              "Loading your watchlist…"
            ) : (
              <>
                <span className="tabular">{allItems.length}</span> tracked
                {behindCount > 0 ? (
                  <>
                    {" · "}
                    <span className="tabular text-primary-fg">{behindCount}</span> episodes to watch
                  </>
                ) : null}
              </>
            )}
          </p>
        </div>

        <Button
          variant="secondary"
          onClick={() => {
            setSelectMode((mode) => !mode);
            setSelected(new Set());
          }}
          aria-pressed={selectMode}
        >
          {selectMode ? <X size={16} aria-hidden="true" /> : <CheckSquare size={16} aria-hidden="true" />}
          {selectMode ? "Cancel" : "Select"}
        </Button>

        <Button variant="primary" onClick={() => setAddOpen(true)}>
          <Plus size={16} aria-hidden="true" />
          Add anime
        </Button>
      </div>

      {selectMode ? (
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-card border border-line bg-surface px-4 py-3">
          <SelectionStack
            items={[...selected]
              .map((id) => allItems.find((item) => item.anime_id === id))
              .filter(Boolean)}
          />
          <span className="text-sm text-fg-muted" aria-live="polite">
            <span key={selected.size} className="tabular inline-block animate-count-in font-medium text-fg">
              {selected.size}
            </span>{" "}
            selected
          </span>
          <Button
            variant="danger"
            size="sm"
            className="ml-auto"
            disabled={selected.size === 0}
            loading={removing}
            onClick={() =>
              remove([...selected], `Removed ${selected.size} ${selected.size === 1 ? "title" : "titles"}`)
            }
          >
            <Trash size={16} aria-hidden="true" />
            Remove selected
          </Button>
        </div>
      ) : null}

      {/* A refetch keeps the grid on screen; only the first load shows skeletons. */}
      {loading && !data ? (
        <LoadingGrid />
      ) : error && !data ? (
        <ErrorState error={error} onRetry={reload} />
      ) : allItems.length === 0 ? (
        <EmptyState
          icon={MonitorPlay}
          title="No anime tracked yet"
          description="Subscriptions are shared with the Discord bot — anything you add here gets notified there too."
          action={
            <Button variant="primary" onClick={() => setAddOpen(true)}>
              <Plus size={16} aria-hidden="true" />
              Add your first anime
            </Button>
          }
        />
      ) : (
        <div className="space-y-8">
          {sections.map((section) => (
            <Section
              key={section.key}
              section={section}
              open={open[section.key]}
              onToggle={() =>
                setOpen((current) => ({ ...current, [section.key]: !current[section.key] }))
              }
              selectMode={selectMode}
              selected={selected}
              coveredId={openAnimeId}
              leaving={leaving}
              onActivate={(item, cover) =>
                selectMode ? toggleSelected(item.anime_id) : onOpenAnime(item.anime_id, cover)
              }
            />
          ))}
        </div>
      )}

      {openItem ? (
        <EpisodePicker
          key={openItem.anime_id}
          item={openItem}
          onClose={closePicker}
          onProgress={handleProgress}
          onPlatform={handlePlatform}
          onOffset={handleOffset}
          onRemove={(item) => remove([item.anime_id], `Removed ${item.title}`)}
        />
      ) : null}

      {addOpen ? (
        <AddAnimeDialog
          trackedIds={trackedIds}
          onClose={() => setAddOpen(false)}
          onAdded={reload}
        />
      ) : null}
    </>
  );
}

function Section({ section, open, onToggle, selectMode, selected, coveredId, leaving, onActivate }) {
  const { label, hint, items } = section;
  if (items.length === 0) return null;

  return (
    <section>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="group mb-4 flex h-8 w-full cursor-pointer items-center gap-2 text-left"
      >
        <CaretRight
          size={16}
          aria-hidden="true"
          className={`text-fg-subtle transition-transform duration-200 group-hover:text-fg-muted ${
            open ? "rotate-90" : ""
          }`}
        />
        <h2 className="text-base font-medium text-fg">{label}</h2>
        <span className="tabular text-sm text-fg-subtle">{items.length}</span>
        <span className="hidden text-xs text-fg-subtle sm:inline">· {hint}</span>
        <span aria-hidden="true" className="ml-2 h-px flex-1 bg-line" />
      </button>

      {open ? (
        <div className="stagger grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
          {items.map((item, index) => (
            <AnimeCard
              key={item.anime_id}
              item={item}
              index={Math.min(index, 12)}
              selectMode={selectMode}
              selected={selected.has(item.anime_id)}
              covered={item.anime_id === coveredId}
              leaving={leaving.has(item.anime_id)}
              onActivate={(cover) => onActivate(item, cover)}
            />
          ))}
        </div>
      ) : null}
    </section>
  );
}

/** The picked covers piled up in the selection bar, newest on top. */
function SelectionStack({ items }) {
  if (items.length === 0) return null;
  const shown = items.slice(-STACK_LIMIT);
  const extra = items.length - shown.length;

  return (
    <div className="flex items-center" aria-hidden="true">
      {shown.map((item, index) => (
        <span
          key={item.anime_id}
          className={`animate-stack-in block h-9 w-6 overflow-hidden rounded-[4px] border-2 border-surface bg-surface-3 ${
            index ? "-ml-3" : ""
          }`}
          style={{ rotate: `${(index % 2 ? 1 : -1) * 4}deg` }}
        >
          {item.cover_image ? (
            <img src={item.cover_image} alt="" className="h-full w-full object-cover" />
          ) : null}
        </span>
      ))}
      {extra > 0 ? <span className="tabular ml-1.5 text-xs text-fg-subtle">+{extra}</span> : null}
    </div>
  );
}

function LoadingGrid() {
  return (
    <div className="space-y-8">
      {[10, 5].map((count, section) => (
        <div key={section}>
          <Skeleton className="mb-4 h-8 w-40" />
          <div className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
            {Array.from({ length: count }, (_, index) => (
              <div key={index}>
                <Skeleton className="aspect-[2/3] w-full" />
                <Skeleton className="mt-2 h-4 w-4/5" />
                <Skeleton className="mt-1 h-3 w-1/3" />
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
