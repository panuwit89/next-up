import { Component } from "react";
import { ArrowClockwise, WarningCircle } from "@phosphor-icons/react";

import Button from "./Button.jsx";

/** Shimmering placeholder. Always sized to the real content to avoid layout shift. */
export function Skeleton({ className = "" }) {
  return <div className={`skeleton rounded-control ${className}`} aria-hidden="true" />;
}

/** Nothing to show yet — never a blank region. */
export function EmptyState({ icon: Icon, title, description, action }) {
  return (
    // Rises in, so emptying a list reads as the last item leaving rather than a page swap.
    <div className="animate-rise-in flex flex-col items-center justify-center rounded-card border border-dashed border-line px-6 py-14 text-center">
      {Icon ? (
        <span className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-surface-2 text-fg-subtle">
          <Icon size={24} aria-hidden="true" />
        </span>
      ) : null}
      <p className="text-sm font-medium text-fg">{title}</p>
      {description ? (
        <p className="mt-1 max-w-sm text-sm text-fg-muted">{description}</p>
      ) : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

/** Failure state — states the cause and always offers the recovery path. */
export function ErrorState({ error, onRetry, compact = false }) {
  const message = error?.message ?? "Something went wrong.";

  if (compact) {
    return (
      <div
        role="alert"
        className="flex items-center gap-2 rounded-control border border-danger/30 bg-danger/10 px-3 py-2 text-sm text-danger"
      >
        <WarningCircle size={16} weight="fill" aria-hidden="true" />
        <span className="min-w-0 flex-1">{message}</span>
        {onRetry ? (
          <button
            type="button"
            onClick={onRetry}
            className="shrink-0 cursor-pointer font-medium underline underline-offset-2 hover:no-underline"
          >
            Retry
          </button>
        ) : null}
      </div>
    );
  }

  return (
    <div
      role="alert"
      className="flex flex-col items-center justify-center rounded-card border border-danger/30 bg-danger/5 px-6 py-14 text-center"
    >
      <span className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-danger/15 text-danger">
        <WarningCircle size={24} weight="fill" aria-hidden="true" />
      </span>
      <p className="text-sm font-medium text-fg">Could not load this</p>
      <p className="mt-1 max-w-sm text-sm text-fg-muted">{message}</p>
      {onRetry ? (
        <Button variant="secondary" className="mt-4" onClick={onRetry}>
          <ArrowClockwise size={16} weight="bold" aria-hidden="true" />
          Try again
        </Button>
      ) : null}
    </div>
  );
}

/**
 * Catches a render crash so one broken view shows a recovery path instead of
 * a white screen. Give it a `key` that changes on navigation to reset it.
 */
export class ErrorBoundary extends Component {
  state = { error: null };

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    console.error(error, info.componentStack);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <ErrorState
        error={{ message: "Something on this page broke. Reloading usually fixes it." }}
        onRetry={() => window.location.reload()}
      />
    );
  }
}
