import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowSquareOut,
  Check,
  CloudCheck,
  CloudSlash,
  SpinnerGap,
  Trash,
} from "@phosphor-icons/react";

import Button from "../components/Button.jsx";
import Input from "../components/Input.jsx";
import { Modal } from "../components/Overlay.jsx";
import { useToast } from "../components/Toast.jsx";
import { getPlatforms, setAiringOffset, setPlatform, setWatchedEpisode } from "../lib/api.js";
import {
  formatBangkokDateTime,
  formatBangkokTime,
  formatCountdown,
  formatRelative,
} from "../lib/format.js";
import { EpisodeTrack } from "./AnimeCard.jsx";

// 24 fills whole rows at both 6 and 8 columns.
const PER_PAGE = 24;
const SAVE_DEBOUNCE_MS = 400;
// A tap fills (or empties) the tiles one after another inside this window,
// matching the 300ms the progress bar takes to reach the same episode.
const WAVE_MS = 240;
const OFFSET_PRESETS = [0, 30, 60, 120];
// The Discord bot looks for new episodes this often (`minutes=10` in anime/bot.py).
const BOT_CHECK_MINUTES = 10;

/** Airing time as actually shown, i.e. AniList's schedule plus the local delay. */
export function adjustedAiringAt(next, offsetMinutes) {
  if (!next) return null;
  return next.airing_at + (offsetMinutes || 0) * 60;
}

/**
 * Episode picker.
 *
 * The API stores progress as a single high-water mark (`watched_episode`), the
 * same model AniList and MAL use — so tapping episode N means "watched through
 * N", and tapping the current mark again steps back to N-1. Writes are
 * debounced and auto-saved; a pending write is flushed on close.
 */
export default function EpisodePicker({
  item,
  onClose,
  onProgress,
  onPlatform,
  onOffset,
  onRemove,
}) {
  const toast = useToast();
  const available = item.total_episodes ?? item.latest_episode ?? 0;
  const aired = item.latest_episode ?? available;
  // While a show airs, "all" means every aired episode, not the scheduled ones.
  const watchable = item.next_episode ? Math.min(available, aired) : available;

  const [draft, setDraft] = useState(item.watched_episode);
  const [status, setStatus] = useState("idle");
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [manual, setManual] = useState(String(item.watched_episode));
  const [wave, setWave] = useState(null);
  const waveTimerRef = useRef(null);

  const pageCount = Math.max(1, Math.ceil(available / PER_PAGE));
  const [page, setPage] = useState(() =>
    Math.min(pageCount - 1, Math.floor(Math.max(0, item.watched_episode - 1) / PER_PAGE)),
  );

  // Refs so neither the unmount flush nor a tap handler can read a stale value:
  // taps arriving in the same frame as an earlier one would otherwise still see
  // the previous render's `draft` and mis-resolve the step-back.
  const timerRef = useRef(null);
  const pendingRef = useRef(null);
  const savedRef = useRef(item.watched_episode);
  const draftRef = useRef(item.watched_episode);

  const flush = useRef(async (value) => {
    try {
      await setWatchedEpisode(item.anime_id, value);
      savedRef.current = value;
      pendingRef.current = null;
      onProgress(item.anime_id, value);
      return true;
    } catch (error) {
      return error;
    }
  });

  const commit = (value) => {
    const next = Math.max(0, Math.min(available || value, value));
    // Cleared afterwards so later hovers on these tiles are not delayed.
    setWave({ from: draftRef.current, to: next });
    window.clearTimeout(waveTimerRef.current);
    waveTimerRef.current = window.setTimeout(() => setWave(null), WAVE_MS + 200);
    setDraft(next);
    setManual(String(next));
    draftRef.current = next;
    pendingRef.current = next;
    setStatus("saving");

    window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(async () => {
      const result = await flush.current(next);
      if (result === true) {
        setStatus("saved");
      } else {
        setStatus("error");
        setDraft(savedRef.current);
        setManual(String(savedRef.current));
        draftRef.current = savedRef.current;
        toast.error(result?.message ?? "Could not save progress.");
      }
    }, SAVE_DEBOUNCE_MS);
  };

  // Closing mid-debounce must not lose the last tap.
  useEffect(
    () => () => {
      window.clearTimeout(timerRef.current);
      window.clearTimeout(waveTimerRef.current);
      const pending = pendingRef.current;
      if (pending !== null && pending !== savedRef.current) flush.current(pending);
    },
    [],
  );

  const episodes = useMemo(() => {
    const start = page * PER_PAGE;
    const end = Math.min(available, start + PER_PAGE);
    return Array.from({ length: Math.max(0, end - start) }, (_, offset) => start + offset + 1);
  }, [page, available]);

  const toWatch = Math.max(0, Math.min(available, aired) - draft);

  return (
    <Modal
      open
      onClose={onClose}
      size="xl"
      title={item.title}
      subtitle={item.title_english && item.title_english !== item.title ? item.title_english : null}
      footer={
        <div className="flex flex-wrap items-center justify-between gap-3">
          <SaveStatus status={status} />

          {confirmRemove ? (
            <div className="flex items-center gap-2">
              <span className="text-sm text-fg-muted">Remove from watchlist?</span>
              <Button size="sm" variant="ghost" onClick={() => setConfirmRemove(false)}>
                Cancel
              </Button>
              <Button size="sm" variant="danger" onClick={() => onRemove(item)}>
                Remove
              </Button>
            </div>
          ) : (
            <Button size="sm" variant="danger" onClick={() => setConfirmRemove(true)}>
              <Trash size={16} aria-hidden="true" />
              Remove
            </Button>
          )}
        </div>
      }
    >
      <div className="flex gap-4">
        {item.cover_image ? (
          <img
            src={item.cover_image}
            alt=""
            width={80}
            height={120}
            // Target of the card-cover morph (see useRoute). Eager, because the
            // transition snapshots it immediately — it is already cached anyway.
            style={{ viewTransitionName: "anime-cover" }}
            className="hidden h-[120px] w-20 shrink-0 rounded-control border border-line object-cover sm:block"
          />
        ) : null}

        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-x-2 text-sm text-fg-muted tabular-nums">
            {[
              item.next_episode ? (
                <span key="next" className="text-fg">
                  Ep {item.next_episode.episode} in{" "}
                  {formatCountdown(adjustedAiringAt(item.next_episode, item.offset_minutes))}
                </span>
              ) : null,
              item.status ? <span key="status">{statusLabel(item.status)}</span> : null,
              item.latest_episode_at ? (
                <span key="latest">Latest aired {formatRelative(item.latest_episode_at)}</span>
              ) : null,
            ]
              .filter(Boolean)
              .flatMap((part, index) =>
                index ? [<span key={`dot-${index}`} aria-hidden="true" className="text-fg-subtle">·</span>, part] : [part],
              )}
          </p>

          <div className="mt-4">
            <div className="text-sm">
              <span className="text-fg">
                <span className="tabular">{draft}</span>
                <span className="text-fg-subtle"> / {available || "?"} episodes</span>
                {toWatch > 0 ? (
                  <span className="text-primary-fg">
                    {" · "}
                    <span className="tabular">{toWatch}</span> to watch
                  </span>
                ) : null}
              </span>
            </div>
            <EpisodeTrack
              watched={draft}
              aired={Math.min(available, aired)}
              available={available}
              done={!item.next_episode && available > 0 && draft >= available}
              className="mt-2 h-1.5 bg-surface-3"
              label={`${draft} of ${available || "unknown"} episodes watched`}
            />
          </div>

          <div className="mt-4 flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" onClick={() => commit(watchable)} disabled={!watchable || draft >= watchable}>
              Mark all watched
            </Button>
            <Button size="sm" variant="ghost" onClick={() => commit(0)} disabled={draft === 0}>
              Reset
            </Button>
            {item.site_url ? (
              <a
                href={item.site_url}
                target="_blank"
                rel="noreferrer"
                className="touch-target inline-flex h-9 items-center gap-2 rounded-control px-3 text-sm font-medium text-fg-muted transition-colors duration-150 hover:bg-surface-2 hover:text-fg"
              >
                AniList
                <ArrowSquareOut size={16} aria-hidden="true" />
              </a>
            ) : null}
          </div>
        </div>
      </div>

      <div className="mt-6 grid gap-4 sm:grid-cols-2">
        <PlatformSelect
          item={item}
          onPick={async (value) => {
            const previous = item.platform ?? null;
            onPlatform(item.anime_id, value);
            try {
              await setPlatform(item.anime_id, value);
            } catch (error) {
              onPlatform(item.anime_id, previous);
              toast.error(error.message);
            }
          }}
        />

        <OffsetControl
          item={item}
          onSave={async (value) => {
            const previous = item.offset_minutes ?? 0;
            onOffset(item.anime_id, value);
            try {
              await setAiringOffset(item.anime_id, value);
            } catch (error) {
              onOffset(item.anime_id, previous);
              toast.error(error.message);
            }
          }}
        />
      </div>

      <hr className="my-6 border-line" />

      {available > 0 ? (
        <>
          {pageCount > 1 ? (
            <div className="mb-3 flex flex-wrap items-center gap-1">
              {Array.from({ length: pageCount }, (_, index) => {
                const from = index * PER_PAGE + 1;
                const to = Math.min(available, (index + 1) * PER_PAGE);
                const active = index === page;
                return (
                  <button
                    key={index}
                    type="button"
                    onClick={() => setPage(index)}
                    aria-current={active ? "true" : undefined}
                    className={[
                      "tabular h-8 cursor-pointer rounded-control px-3 text-xs",
                      "transition-colors duration-150",
                      active
                        ? "bg-surface-2 text-fg shadow-[inset_0_0_0_1px_var(--color-line-strong)]"
                        : "text-fg-subtle hover:bg-surface-2 hover:text-fg-muted",
                    ].join(" ")}
                  >
                    {from}–{to}
                  </button>
                );
              })}
            </div>
          ) : null}

          <div className="grid grid-cols-6 gap-1.5 sm:grid-cols-8">
            {episodes.map((episode) => {
              const watched = episode <= draft;
              const nextUp = episode === draft + 1;
              const notAired = aired > 0 && episode > aired;
              let delay = 0;
              if (wave && wave.from !== wave.to) {
                const low = Math.min(wave.from, wave.to);
                const high = Math.max(wave.from, wave.to);
                if (episode > low && episode <= high) {
                  // Step away from the old mark: up when filling, down when emptying.
                  const step = wave.to > wave.from ? episode - low - 1 : high - episode;
                  delay = Math.round((step * WAVE_MS) / Math.max(1, high - low));
                }
              }

              return (
                <button
                  key={episode}
                  type="button"
                  aria-pressed={watched}
                  aria-label={`Episode ${episode}${notAired ? ", not aired yet" : ""}`}
                  title={notAired ? "Has not aired yet" : undefined}
                  onClick={() => commit(episode === draftRef.current ? episode - 1 : episode)}
                  style={delay ? { transitionDelay: `${delay}ms` } : undefined}
                  className={[
                    "tabular relative flex h-10 cursor-pointer items-center justify-center rounded-control",
                    "border text-sm transition-colors duration-150",
                    watched
                      ? "border-transparent bg-fg/15 text-fg hover:bg-fg/20"
                      : nextUp
                        ? "border-primary-fg/60 text-primary-fg hover:bg-surface-2"
                        : notAired
                          ? "border-dashed border-line-strong text-fg-subtle hover:bg-surface-2"
                          : "border-line text-fg-muted hover:bg-surface-2 hover:text-fg",
                  ].join(" ")}
                >
                  {episode}
                  <Check
                    size={12}
                    weight="bold"
                    aria-hidden="true"
                    style={delay ? { transitionDelay: `${delay}ms` } : undefined}
                    className={`absolute top-1 right-1 text-up transition-opacity duration-150 ${
                      watched ? "opacity-100" : "opacity-0"
                    }`}
                  />
                </button>
              );
            })}
          </div>

          <p className="mt-3 text-xs text-fg-subtle">
            Tap an episode to mark everything up to it as watched. Tap it again to step back.
          </p>
        </>
      ) : (
        <Input
          label="Episodes watched"
          type="number"
          inputMode="numeric"
          min={0}
          value={manual}
          onChange={(event) => setManual(event.target.value)}
          onBlur={() => commit(Number(manual) || 0)}
          hint="AniList did not report an episode count for this title, so enter the number directly."
          className="max-w-xs"
        />
      )}
    </Modal>
  );
}

/**
 * "Watching on" picker.
 *
 * AniList's links are only a suggestion — a title may list Crunchyroll while
 * actually airing on Bilibili in this region — so the list is the full service
 * catalogue, with AniList's guesses grouped at the top.
 *
 * A native `<select>` rather than a custom popover: this sits inside a modal
 * whose focus trap handles Escape in the capture phase, so a custom listbox
 * could never take Escape for itself, and the native control also gets proper
 * keyboard support and the system picker on phones for free.
 */
function PlatformSelect({ item, onPick }) {
  const [catalog, setCatalog] = useState([]);

  useEffect(() => {
    const controller = new AbortController();
    getPlatforms(controller.signal)
      .then((data) => setCatalog(data.platforms ?? []))
      .catch(() => {
        /* Suggested links still work on their own. */
      });
    return () => controller.abort();
  }, []);

  const suggested = item.platforms ?? [];
  const suggestedKeys = new Set(suggested.map((entry) => entry.site.toLowerCase()));
  const others = catalog.filter((entry) => !suggestedKeys.has(entry.site.toLowerCase()));

  const selected = item.platform ?? "";
  // A service saved before it existed in the catalogue must still be selectable.
  const missing = selected && ![...suggested, ...others].some((entry) => entry.site === selected);

  const active =
    suggested.find((entry) => entry.site === selected) ??
    catalog.find((entry) => entry.site === selected) ??
    null;

  return (
    <div>
      <label
        htmlFor={`platform-${item.anime_id}`}
        className="mb-1.5 block text-sm font-medium text-fg-muted"
      >
        Watching on
      </label>

      <div className="flex items-center gap-2">
        <PlatformMark platform={active} name={selected} />

        <select
          id={`platform-${item.anime_id}`}
          value={selected}
          onChange={(event) => onPick(event.target.value || null)}
          className={[
            "touch-target h-9 min-w-0 flex-1 cursor-pointer rounded-control border border-line",
            "bg-surface-2 px-3 text-sm text-fg transition-colors duration-150",
            "hover:bg-surface-3 focus:border-primary-fg focus:outline-none",
          ].join(" ")}
        >
          <option value="">Not set</option>
          {missing ? <option value={selected}>{selected}</option> : null}
          {suggested.length ? (
            <optgroup label="Listed on AniList">
              {suggested.map((entry) => (
                <option key={`s-${entry.site}`} value={entry.site}>
                  {entry.site}
                </option>
              ))}
            </optgroup>
          ) : null}
          {others.length ? (
            <optgroup label="All services">
              {others.map((entry) => (
                <option key={`o-${entry.site}`} value={entry.site}>
                  {entry.site}
                </option>
              ))}
            </optgroup>
          ) : null}
        </select>
      </div>
    </div>
  );
}

/** Favicon when AniList supplied one, otherwise a brand-coloured initial. */
function PlatformMark({ platform, name }) {
  if (!name) {
    return (
      <span
        aria-hidden="true"
        className="h-7 w-7 shrink-0 rounded-control border border-dashed border-line"
      />
    );
  }

  if (platform?.icon) {
    return (
      <img
        src={platform.icon}
        alt=""
        width={28}
        height={28}
        className="h-7 w-7 shrink-0 rounded-control border border-line object-contain"
      />
    );
  }

  return (
    <span
      aria-hidden="true"
      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-control border border-line text-xs font-medium text-white"
      style={{ backgroundColor: platform?.color ?? "var(--color-surface-3)" }}
    >
      {name.charAt(0).toUpperCase()}
    </span>
  );
}

/**
 * Local release delay, shared with the Discord bot's `/setoffset`.
 *
 * Some services publish an episode later than AniList's schedule says; the
 * offset shifts both the countdown here and when the bot notifies.
 */
function OffsetControl({ item, onSave }) {
  const saved = item.offset_minutes ?? 0;
  const [value, setValue] = useState(String(saved));
  // A saved delay that is not a preset opens straight into the custom field.
  const [custom, setCustom] = useState(!OFFSET_PRESETS.includes(saved));
  const inputRef = useRef(null);
  const focusField = useRef(false);

  useEffect(() => setValue(String(saved)), [saved]);

  // Focus the field when Custom is picked, but not when the modal opens on a custom delay.
  useEffect(() => {
    if (custom && focusField.current) inputRef.current?.select();
    focusField.current = false;
  }, [custom]);

  const commit = (next) => {
    const minutes = Number.isFinite(next) ? Math.trunc(next) : 0;
    setValue(String(minutes));
    if (minutes !== saved) onSave(minutes);
  };

  // While a custom value is being typed, preview it so the times below show what will be saved.
  const typed = Math.trunc(Number(value));
  const preview = custom && value.trim() !== "" && Number.isFinite(typed) ? typed : saved;
  const next = item.next_episode;
  const airs = adjustedAiringAt(next, preview);
  const segment = (active) =>
    [
      "tabular h-8 cursor-pointer rounded-[6px] px-3 text-xs transition-colors duration-150",
      active ? "bg-surface-3 text-fg" : "text-fg-subtle hover:text-fg-muted",
    ].join(" ");

  return (
    <div>
      <span id={`offset-label-${item.anime_id}`} className="mb-1.5 block text-sm font-medium text-fg-muted">
        Release delay
      </span>

      <div className="flex flex-wrap items-center gap-2">
        <div
          role="group"
          aria-labelledby={`offset-label-${item.anime_id}`}
          className="inline-flex rounded-control border border-line bg-surface-2 p-0.5"
        >
          {OFFSET_PRESETS.map((preset) => (
            <button
              key={preset}
              type="button"
              onClick={() => {
                setCustom(false);
                commit(preset);
              }}
              aria-pressed={!custom && saved === preset}
              className={segment(!custom && saved === preset)}
            >
              {preset === 0 ? "None" : `+${preset}`}
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              focusField.current = true;
              setCustom(true);
            }}
            aria-pressed={custom}
            className={segment(custom)}
          >
            Custom
          </button>
        </div>

        {custom ? (
          <label className="flex items-center gap-2">
            <input
              ref={inputRef}
              type="number"
              inputMode="numeric"
              step={15}
              min={-1440}
              max={1440}
              value={value}
              aria-label="Release delay in minutes"
              onChange={(event) => setValue(event.target.value)}
              onBlur={() => commit(Number(value))}
              onKeyDown={(event) => {
                if (event.key === "Enter") event.currentTarget.blur();
              }}
              className={[
                "touch-target tabular h-9 w-20 rounded-control border border-line bg-surface-2 px-3",
                "text-sm text-fg transition-colors duration-150",
                "focus:border-primary-fg focus:outline-none",
              ].join(" ")}
            />
            <span className="text-sm text-fg-subtle">min</span>
          </label>
        ) : null}
      </div>

      {next ? (
        <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-xs tabular-nums">
          <dt className="text-fg-subtle">Ep {next.episode} airs</dt>
          <dd className="text-fg">
            {formatBangkokDateTime(airs)} Thai time
            {preview !== 0 ? (
              <span className="text-fg-subtle">
                {" "}
                · AniList {formatBangkokTime(next.airing_at)} {preview > 0 ? "+" : "−"}
                {Math.abs(preview)} min
              </span>
            ) : null}
          </dd>
          <dt className="text-fg-subtle">Discord alert</dt>
          <dd className="text-fg-muted">
            {formatBangkokTime(airs)}–{formatBangkokTime(airs + BOT_CHECK_MINUTES * 60)}
          </dd>
        </dl>
      ) : (
        <p className="mt-1.5 text-xs text-fg-subtle">
          {preview === 0 ? (
            "Discord alerts as soon as AniList lists a new episode."
          ) : (
            <>
              Discord alerts <span className="tabular">{Math.abs(preview)}</span> min{" "}
              {preview > 0 ? "after" : "before"} AniList lists a new episode.
            </>
          )}
        </p>
      )}
    </div>
  );
}

/** AniList's enum as a person would say it: NOT_YET_RELEASED → "Not yet released". */
function statusLabel(status) {
  const words = status.replaceAll("_", " ").toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function SaveStatus({ status }) {
  if (status === "idle") {
    return <span className="text-xs text-fg-subtle">Changes save automatically</span>;
  }
  if (status === "saving") {
    return (
      <span className="flex items-center gap-1.5 text-xs text-fg-muted">
        <SpinnerGap size={16} className="animate-spin" aria-hidden="true" />
        Saving…
      </span>
    );
  }
  if (status === "error") {
    return (
      <span className="flex items-center gap-1.5 text-xs text-danger">
        <CloudSlash size={16} aria-hidden="true" />
        Not saved — reverted
      </span>
    );
  }
  return (
    <span className="flex items-center gap-1.5 text-xs text-fg-muted">
      <CloudCheck size={16} aria-hidden="true" className="text-up" />
      Saved
    </span>
  );
}
