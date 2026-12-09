import os
from urllib.parse import parse_qs, urlparse

# Must be set before `main` is imported: settings and the session middleware read them once.
os.environ.update(
    MONGO_URI="mongodb://localhost:1",
    DISCORD_CLIENT_ID="cid",
    DISCORD_CLIENT_SECRET="secret",
    SESSION_SECRET="test-secret",
    ALLOWED_DISCORD_IDS="111",
    TRIGGER_TOKEN="",
)

import pytest
from fastapi.testclient import TestClient

import main
import web.auth as auth


@pytest.fixture
def client():
    return TestClient(main.app, follow_redirects=False)


def start_login(client):
    """Hit the login route and return the `state` Discord would echo back."""
    response = client.get("/auth/discord/login")
    assert response.status_code == 303
    query = parse_qs(urlparse(response.headers["location"]).query)
    return query["state"][0]


def fake_discord(monkeypatch, discord_id):
    monkeypatch.setattr(
        auth,
        "fetch_discord_user",
        lambda code, redirect_uri: {"id": discord_id, "global_name": "Nu", "avatar": "abc"},
    )


def test_api_needs_login(client):
    for path in ("/api/me", "/api/anime", "/api/stocks"):
        assert client.get(path).status_code == 401
    assert client.post("/api/stocks", json={"symbol": "NVDA"}).status_code == 401
    assert client.request("DELETE", "/api/anime", json={"anime_ids": [1]}).status_code == 401


def test_public_routes_stay_public(client):
    assert client.get("/health").status_code == 200


def test_bad_state_is_rejected(client):
    start_login(client)
    response = client.get("/auth/discord/callback?code=x&state=wrong")
    assert "login_error=bad_state" in response.headers["location"]
    assert client.get("/api/me").status_code == 401


def test_callback_without_login_start_is_rejected(client):
    response = client.get("/auth/discord/callback?code=x&state=anything")
    assert "login_error=bad_state" in response.headers["location"]


def test_stranger_is_refused(client, monkeypatch):
    fake_discord(monkeypatch, "999")
    state = start_login(client)
    response = client.get(f"/auth/discord/callback?code=x&state={state}")
    assert "login_error=not_invited" in response.headers["location"]
    assert client.get("/api/me").status_code == 401


def test_allowed_user_logs_in_and_out(client, monkeypatch):
    fake_discord(monkeypatch, "111")
    state = start_login(client)
    response = client.get(f"/auth/discord/callback?code=x&state={state}")
    assert response.headers["location"] == "/#/anime"

    me = client.get("/api/me").json()
    assert me["name"] == "Nu" and me["avatar"].endswith("/111/abc.png?size=64")

    # The state is single-use: replaying the callback must not log in again.
    client.post("/api/logout")
    assert client.get("/api/me").status_code == 401
    replay = client.get(f"/auth/discord/callback?code=x&state={state}")
    assert "login_error=bad_state" in replay.headers["location"]


def test_removing_id_from_allowlist_logs_out(client, monkeypatch):
    fake_discord(monkeypatch, "111")
    state = start_login(client)
    client.get(f"/auth/discord/callback?code=x&state={state}")
    assert client.get("/api/me").status_code == 200

    monkeypatch.setattr(auth, "get_settings", lambda: type("S", (), {"allowed_discord_ids": {"222"}})())
    assert client.get("/api/me").status_code == 401


def test_webhook_without_owner_only_answers_id(client, monkeypatch):
    from finance.line_client import LineTextEvent

    queued, replies = [], []
    monkeypatch.setattr(main, "run_ondemand_brief", lambda *a: queued.append(a))
    monkeypatch.setattr(main.line_client, "reply_message", lambda token, text: replies.append(text))
    events = [LineTextEvent("t1", "NVDA", "U1"), LineTextEvent("t2", "id", "U1")]
    monkeypatch.setattr(main.line_client, "parse_webhook_events", lambda body, sig: events)
    monkeypatch.setattr(main, "get_settings", lambda: type("S", (), {"LINE_USER_ID": ""})())

    assert client.post("/webhook", content=b"{}").status_code == 200
    assert queued == [] and replies == ["LINE_USER_ID=U1"]
