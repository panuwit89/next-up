"""Dashboard login: "Continue with Discord", for the people in ALLOWED_DISCORD_IDS.

There is no user table. The signed session cookie (see SessionMiddleware in
main.py) carries the Discord id, display name and avatar URL, fetched at login.
Every /api/* route sits behind `require_user`.

CSRF: the cookie is SameSite=Lax, and the API only takes JSON bodies, which a
cross-site form cannot send without a CORS preflight (CORS is not enabled).
"""

from __future__ import annotations

import logging
import secrets
from urllib.parse import urlencode

import requests
from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import RedirectResponse
from starlette.concurrency import run_in_threadpool

from finance.config import get_settings


logger = logging.getLogger("web.auth")

DISCORD_AUTHORIZE_URL = "https://discord.com/oauth2/authorize"
DISCORD_TOKEN_URL = "https://discord.com/api/oauth2/token"
DISCORD_ME_URL = "https://discord.com/api/users/@me"

auth_router = APIRouter(prefix="/auth", tags=["auth"])
session_router = APIRouter(prefix="/api", tags=["auth"])


def require_user(request: Request) -> dict:
    """Dependency for every dashboard route: a logged-in, allowed user or 401."""
    user = request.session.get("user")
    # Re-checked on every request, so removing an id from the allowlist logs it out.
    if not user or user.get("id") not in get_settings().allowed_discord_ids:
        raise HTTPException(status_code=401, detail="Not logged in.")
    return user


def _redirect_uri(request: Request) -> str:
    # Behind Render's proxy request.base_url can say http://, so prefer the https URL.
    base = get_settings().dashboard_url or str(request.base_url).rstrip("/")
    return f"{base}/auth/discord/callback"


def _fail(reason: str) -> RedirectResponse:
    return RedirectResponse(f"/?login_error={reason}", status_code=303)


def fetch_discord_user(code: str, redirect_uri: str) -> dict:
    """Swap the OAuth code for the user's Discord profile (blocking; run in a thread)."""
    settings = get_settings()
    token = requests.post(
        DISCORD_TOKEN_URL,
        data={
            "grant_type": "authorization_code",
            "code": code,
            "redirect_uri": redirect_uri,
            "client_id": settings.DISCORD_CLIENT_ID,
            "client_secret": settings.DISCORD_CLIENT_SECRET,
        },
        timeout=10,
    )
    token.raise_for_status()
    profile = requests.get(
        DISCORD_ME_URL,
        headers={"Authorization": f"Bearer {token.json()['access_token']}"},
        timeout=10,
    )
    profile.raise_for_status()
    return profile.json()


def _avatar_url(profile: dict) -> str | None:
    if not profile.get("avatar"):
        return None
    return f"https://cdn.discordapp.com/avatars/{profile['id']}/{profile['avatar']}.png?size=64"


@auth_router.get("/discord/login")
async def discord_login(request: Request):
    settings = get_settings()
    if not settings.auth_configured:
        return _fail("not_configured")

    state = secrets.token_urlsafe(24)
    request.session["oauth_state"] = state
    query = urlencode(
        {
            "client_id": settings.DISCORD_CLIENT_ID,
            "response_type": "code",
            "redirect_uri": _redirect_uri(request),
            "scope": "identify",
            "state": state,
        }
    )
    return RedirectResponse(f"{DISCORD_AUTHORIZE_URL}?{query}", status_code=303)


@auth_router.get("/discord/callback")
async def discord_callback(request: Request, code: str | None = None, state: str | None = None):
    expected = request.session.pop("oauth_state", None)
    if not code or not state or not expected or not secrets.compare_digest(state, expected):
        return _fail("bad_state")

    try:
        profile = await run_in_threadpool(fetch_discord_user, code, _redirect_uri(request))
    except Exception:
        logger.exception("Discord login failed while talking to Discord.")
        return _fail("discord_error")

    discord_id = str(profile.get("id", ""))
    if discord_id not in get_settings().allowed_discord_ids:
        logger.warning("Rejected Discord login from non-allowed id %s", discord_id)
        return _fail("not_invited")

    request.session.clear()  # fresh session on login
    request.session["user"] = {
        "id": discord_id,
        "name": profile.get("global_name") or profile.get("username") or "You",
        "avatar": _avatar_url(profile),
    }
    return RedirectResponse("/#/anime", status_code=303)


@session_router.get("/me")
async def me(request: Request) -> dict:
    user = require_user(request)
    return {"id": user["id"], "name": user["name"], "avatar": user.get("avatar")}


@session_router.post("/logout")
async def logout(request: Request) -> dict:
    request.session.clear()
    return {"status": "logged_out"}
