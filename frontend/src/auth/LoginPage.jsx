import { DiscordLogo } from "@phosphor-icons/react";

import Logo from "../components/Logo.jsx";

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
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col items-center justify-center px-6 text-center">
      <Logo size={48} />
      <h1 className="mt-4 text-xl font-semibold tracking-tight text-fg">{appName}</h1>
      <p className="mt-1 text-sm text-fg-muted">Sign in to see your anime and stocks.</p>

      {message ? (
        <p
          role="alert"
          className="mt-5 w-full rounded-control border border-danger/30 bg-danger/10 px-3 py-2 text-sm text-danger"
        >
          {message}
        </p>
      ) : null}

      {/* A normal link: the whole OAuth round trip is server-side redirects. */}
      <a
        href="/auth/discord/login"
        className="touch-target mt-6 inline-flex h-11 w-full items-center justify-center gap-2 rounded-control bg-primary px-4 text-sm font-medium text-white shadow-raise transition-colors duration-150 hover:bg-primary-hover"
      >
        <DiscordLogo size={20} weight="fill" aria-hidden="true" />
        Continue with Discord
      </a>
    </main>
  );
}
