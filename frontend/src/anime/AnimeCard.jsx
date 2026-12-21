import { useRef, useState } from "react";
import { Check, ImageBroken, WarningCircle } from "@phosphor-icons/react";

import { formatCountdown } from "../lib/format.js";
import { useTweened } from "../lib/hooks.js";
import { adjustedAiringAt } from "./EpisodePicker.jsx";

/**
 * One tracked show. The whole card is a single control — in select mode it
 * toggles selection, otherwise it opens the episode picker — so there are never
 * nested interactive elements to confuse keyboard or screen-reader users.
 */
export default function AnimeCard({ item, index, selectMode, selected, covered, leaving, onActivate }) {
  const {
    title,
    title_english: titleEnglish,
    cover_image: cover,
    total_episodes: total,
    latest_episode: latest,
    watched_episode: liveWatched,
    next_episode: next,
    offset_minutes: offsetMinutes,
    platform,
    platforms,
    unavailable,
  } = item;

  // Handed to onActivate so the cover can morph into the episode picker's.
  const coverRef = useRef(null);
  const [coverLoaded, setCoverLoaded] = useState(false);
  const [coverFailed, setCoverFailed] = useState(false);

  // Progress saved from the open picker would land on the card unseen, behind
  // the modal. Hold the old value until the picker closes, so the bar and the
  // count visibly move to the new one as the card comes back into view.
  const [held, setHeld] = useState(liveWatched);
  if (!covered && held !== liveWatched) setHeld(liveWatched);
  const watched = covered ? held : liveWatched;
  const shownWatched = Math.round(useTweened(watched, 300));

  const available = total ?? latest ?? 0;
  const percent = available > 0 ? Math.min(100, (watched / available) * 100) : 0;
  // Aired but unwatched is the one thing to act on, so it alone takes the accent.
  const aired = Math.min(available, latest ?? available);
  const behind = Math.max(0, aired - watched);
  // Show the time the episode actually reaches the user's service, not AniList's.
  const countdown = next ? formatCountdown(adjustedAiringAt(next, offsetMinutes)) : null;
  // Only ever the platform the user actually picked — falling back to the first
  // AniList streaming link would display a choice they never made.
  const activePlatform = platform ?? null;
  // AniList's episode count sometimes lags the schedule, so a still-airing show
  // can read as 100%. "Done" belongs only to shows that have finished airing.
  const complete = !next && available > 0 && percent >= 100;

  const label = selectMode
    ? `${selected ? "Deselect" : "Select"} ${title}`
    : `${title} — watched ${watched} of ${total ?? "?"} episodes${
        unavailable ? ", not found on AniList" : ""
      }. Open episode picker.`;

  return (
    <button
      type="button"
      onClick={() => onActivate(coverRef.current)}
      aria-label={label}
      aria-pressed={selectMode ? selected : undefined}
      style={{ "--i": index }}
      className={[
        // self-start: a stretched <button> centres its content vertically, so a
        // two-line title in the row would push the shorter cards' covers down.
        "group relative self-start cursor-pointer rounded-card text-left",
        "transition-transform duration-200 ease-out",
        "hover:-translate-y-0.5 active:translate-y-0 active:scale-[0.98]",
        leaving ? "animate-leave pointer-events-none" : "",
      ].join(" ")}
    >
      <div
        ref={coverRef}
        className={[
          "relative aspect-[2/3] overflow-hidden rounded-card border bg-surface-2",
          "transition-[border-color,transform] duration-200 ease-out-soft",
          // Selected covers sink back a little, so the picked ones read as a set.
          selected
            ? "scale-[0.96] border-primary-fg ring-2 ring-primary-fg/40"
            : "border-line group-hover:border-line-strong",
        ].join(" ")}
      >
        {cover && !coverFailed ? (
          <img
            src={cover}
            alt=""
            loading="lazy"
            decoding="async"
            onLoad={() => setCoverLoaded(true)}
            onError={() => setCoverFailed(true)}
            className={`h-full w-full object-cover transition-opacity duration-300 ${
              coverLoaded ? "opacity-100" : "opacity-0"
            }`}
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-fg-subtle">
            <ImageBroken size={28} aria-hidden="true" />
          </div>
        )}

        {/* Scrim so the overlay text stays legible on any cover art. */}
        <div
          aria-hidden="true"
          className="absolute inset-x-0 bottom-0 h-2/5 bg-gradient-to-t from-black/85 to-transparent"
        />

        {countdown ? (
          <span className="absolute top-2 left-2 flex h-6 items-center gap-1 rounded-md bg-black/80 px-2 text-xs text-fg">
            Ep {next.episode}
            <span className="text-fg-muted">·</span>
            <span className="tabular">{countdown}</span>
          </span>
        ) : null}

        {/* Same corner as the select checkbox, which takes it over in select mode. */}
        {unavailable && !selectMode ? (
          <span
            className="absolute top-2 right-2 text-warn"
            title="AniList did not return this title"
          >
            <WarningCircle size={16} weight="fill" aria-hidden="true" />
          </span>
        ) : null}

        {selectMode ? (
          <span
            aria-hidden="true"
            className={[
              "absolute top-2 right-2 flex h-6 w-6 items-center justify-center rounded-md border-2",
              selected
                ? "border-primary-fg bg-primary-fg text-bg"
                : "border-white/70 bg-black/40",
            ].join(" ")}
          >
            {selected ? <Check size={12} weight="bold" /> : null}
          </span>
        ) : null}

        <div className="absolute inset-x-0 bottom-0 px-2 pb-2">
          <EpisodeTrack
            watched={watched}
            aired={aired}
            available={available}
            done={complete}
            className="h-1 bg-white/20"
            label={`${watched} of ${available || "unknown"} episodes watched${
              behind ? `, ${behind} to watch` : ""
            }`}
          />
        </div>
      </div>

      <h3
        className="mt-2 line-clamp-2 text-sm leading-5 font-medium text-fg"
        title={titleEnglish ? `${title} · ${titleEnglish}` : title}
      >
        {title}
      </h3>

      <div className="mt-1 flex items-center gap-1.5 text-xs text-fg-subtle">
        <span className="tabular">
          {shownWatched}/{total ?? "?"}
        </span>
        {activePlatform ? (
          <>
            <span aria-hidden="true">·</span>
            <span className="truncate">{activePlatform}</span>
          </>
        ) : null}
        {complete ? (
          <span className="ml-auto flex shrink-0 items-center gap-1 text-up">
            <Check size={12} weight="bold" aria-hidden="true" />
            Done
          </span>
        ) : behind ? (
          <span className="ml-auto shrink-0 text-primary-fg">
            <span className="tabular">{behind}</span> to watch
          </span>
        ) : null}
      </div>
    </button>
  );
}

/**
 * Three-part episode bar: watched (neutral), aired but unwatched (accent), not
 * aired yet (the track). Segments scale with transform, never width, so a
 * progress change animates on the compositor.
 */
export function EpisodeTrack({ watched, aired, available, done, label, className = "" }) {
  const scale = (value) => (available > 0 ? Math.min(1, value / available) : 0);
  return (
    <div
      className={`relative overflow-hidden rounded-full ${className}`}
      role="progressbar"
      aria-valuenow={watched}
      aria-valuemin={0}
      aria-valuemax={available || undefined}
      aria-label={label}
    >
      <div
        className="animate-track-in absolute inset-0 origin-left bg-primary-fg transition-transform duration-300 ease-out-soft"
        style={{ transform: `scaleX(${scale(aired)})` }}
      />
      <div
        className={`animate-track-in absolute inset-0 origin-left transition-transform duration-300 ease-out-soft ${
          done ? "bg-up" : "bg-fg"
        }`}
        style={{ transform: `scaleX(${scale(watched)})` }}
      />
    </div>
  );
}
