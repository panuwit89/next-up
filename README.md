# NextUp

**Never miss a new anime episode, and get your stock news without opening ten apps.**

NextUp is a personal helper that watches two things for you:

- 📺 **Anime** — it tells your Discord server the moment a new episode of a show you follow is out.
- 💹 **Stocks** — every Monday morning it sends a short summary of your stocks to LINE.
- 🖥️ **A dashboard** — one web page where you can see both, and keep track of what you have watched.

---

## What you get

### 📺 New-episode alerts on Discord

Follow a show and forget about it. When a new episode airs, the bot posts in your
channel with the poster, the score and a link to the show.

Talk to the bot with these commands:

| Type this | And you get |
|---|---|
| `/subscribe` | Follow a show. Type its name and pick it from the list. |
| `/unsubscribe` | Stop following a show. |
| `/list` | Every show you follow and when the next episode comes. |
| `/onair` | Popular shows airing right now. |
| `/episodes` | How many episodes are out, and the latest five. |
| `/setoffset` | Your streaming service gets episodes later than Japan? Tell the bot how many minutes late, and it waits before it alerts you. |

### 💹 A weekly stock summary on LINE

Every **Monday at 10:00** (Bangkok time) you get a set of swipeable cards, one per
stock:

- the price and how much it moved this week
- recent company results and what analysts think
- the latest news about that company
- a one-line note in Thai that sums it up

The numbers always come from real market data. AI only writes the short note,
and if the AI is down you still get the cards with the news headline instead.

Want an update now? Just send the bot a stock name, like `NVDA` or `tsmc`.

### 🖥️ The dashboard

Sign in with your Discord account. Only people you allow can get in.

- **Anime tab** — posters of every show you follow, sorted into *On Air*,
  *Catching Up* and *Completed*. Tap an episode to mark how far you have watched,
  and pick which service you watch it on.
- **Finance tab** — your stocks in one table. Tap a stock to see its price
  chart and news. Stocks you add here also show up in Monday's LINE summary.

---

## Set it up

You need free accounts for:
[Discord](https://discord.com/developers) (a bot),
[LINE](https://developers.line.biz) (a Messaging API channel),
[MongoDB Atlas](https://www.mongodb.com/atlas) (the database),
[Render](https://render.com) (hosting),
and API keys from [OpenAI](https://platform.openai.com),
[NewsAPI](https://newsapi.org) and [Twelve Data](https://twelvedata.com).

### Run it on your computer

```bash
python -m venv .venv
.venv/Scripts/python -m pip install -r requirements.txt
```

Copy `.env.example` to `.env`, fill in your keys, then start it:

```bash
.venv/Scripts/python -m uvicorn main:app --reload --port 8080
```

Open `http://localhost:8080` for the dashboard.

> ⚠️ This starts the **real** Discord bot. If your online copy is also running,
> every alert arrives twice. To work on the dashboard only, leave
> `DISCORD_TOKEN=` empty.

### Put it online (Render, free)

1. Create **one** Web Service on Render from this repo. `render.yaml` already has
   the build and start commands.
2. Add your keys as environment variables (the list is below).
3. In the LINE console, set the webhook to `https://<your-app>.onrender.com/webhook`.
4. In MongoDB Atlas, allow access from anywhere (`0.0.0.0/0`). Render's address changes.
5. In your Discord application, under **OAuth2 → Redirects**, add
   `https://<your-app>.onrender.com/auth/discord/callback` so the dashboard login works.
6. Set up a free uptime pinger (UptimeRobot or cron-job.org) to open
   `https://<your-app>.onrender.com/health` every 10 minutes.

Step 6 matters: Render's free plan puts the app to sleep after 15 quiet
minutes, and a sleeping app sends no alerts.

Everything runs as **one** service on purpose. Render's free plan gives about
750 hours a month, which is enough for one always-on app and not for two.

### Settings

Paste values **without quotes**.

| Setting | What it is |
|---|---|
| `DISCORD_TOKEN` | Your Discord bot's token |
| `MONGO_URI` | Your MongoDB connection string |
| `LINE_CHANNEL_SECRET`, `LINE_CHANNEL_ACCESS_TOKEN` | From your LINE channel |
| `LINE_USER_ID` | Who receives the Monday summary. Don't know it? Send `id` to the LINE bot. |
| `OPENAI_API_KEY` | Writes the Thai notes (or use `GEMINI_API_KEY` with `LLM_PROVIDER=gemini`) |
| `NEWSAPI_KEY` | Company news |
| `TWELVEDATA_API_KEY` | Stock prices (needed online, see the notes) |
| `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET` | Dashboard login, from the same Discord application |
| `SESSION_SECRET` | Any long random text. Render makes one for you. |
| `ALLOWED_DISCORD_IDS` | Discord user ids allowed into the dashboard, comma separated |

Optional: `STOCK_SYMBOLS` (the starting stocks, used only on the very first run),
`SCHEDULE_DAY_OF_WEEK` / `SCHEDULE_HOUR` / `SCHEDULE_MINUTE` and `TIMEZONE` (when
the summary is sent), `TRIGGER_TOKEN` (send the summary now with
`POST /trigger`), `OPENAI_MODEL`. See `.env.example` for all of them.

---

## Good to know

- **Show data comes from [AniList](https://anilist.co)**, and AniList limits how
  often you can ask. With many shows, one check round takes a minute or two.
- **Some airing shows have no total episode count** on AniList yet. The dashboard
  then shows how many have aired so far.
- **Market cap and P/E are often empty online.** Yahoo Finance blocks most
  cloud servers, so prices come from Twelve Data instead, which doesn't have
  those two figures.
- **Free plans have limits**: NewsAPI about 100 requests a day, Twelve Data about
  800 a day. NextUp saves answers for a while so it stays under them.

---

## For developers

<details>
<summary>How the code is organised</summary>

One FastAPI process does everything: it serves the dashboard and the LINE
webhook, runs the Discord bot on the same event loop, and runs two schedulers
(the 10-minute episode check and the weekly summary).

```
main.py         starts everything: web server, Discord bot, schedulers
anime/          Discord bot: commands, episode check, AniList queries, subscriptions
finance/        LINE bot: weekly summary, prices, news, AI notes, card layout
web/            dashboard API: login, anime and stock routes, cache
frontend/       dashboard source (React + Vite + Tailwind)
static/         built dashboard
tests/          pytest
```

**Why `static/` is in git:** Render's Python build has no Node, so the dashboard
is built on your computer. After changing anything in `frontend/`, run
`cd frontend && npm install && npm run build` and commit `static/`.

**Prices:** `finance/services/market_data.py` tries Yahoo first. When Yahoo
answers "too many requests", it switches to Twelve Data for 30 minutes.

**Tests:** `pip install -r requirements-dev.txt && pytest`

**API docs:** open `/docs` while the app runs. Every `/api/*` route needs a
dashboard login.

</details>

<details>
<summary>Database (MongoDB)</summary>

| Collection | Holds |
|---|---|
| `subscriptions` | shows each Discord server follows, the last episode announced, the delay |
| `watch_progress` | how far you have watched, and on which service |
| `stock_watchlist` | your stocks |
| `meta` | a marker that the stock list was set up once |
| `cache` | saved API answers, deleted when they expire |

**Before changing anything here:** `subscriptions.last_episode` means *the last
episode the bot announced*. It is not how far you have watched; that is
`watch_progress.watched_episode`. Merging the two breaks the alerts: the bot
either announces old episodes again or goes quiet.

</details>
