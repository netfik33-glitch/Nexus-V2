# NEXUS V2 | CS2 Virtual League

Telegram Mini App starter for a Counter-Strike 2 virtual league, with HLTV-inspired information architecture and an original visual design.

## Features in this build
- Responsive NEXUS V2 dark esports interface.
- Telegram bot with `/start`, `/league`, `/help`.
- Telegram Mini App signature validation on the backend.
- Roles: Owner, Admin, Editor, Viewer.
- Owner-only staff management and audit log.
- Team and player database, roster roles, ratings and player stat fields.
- Match creation: BO1 / BO3 / BO5, simulation, manual score/MVP/status editing.
- Transfer registration with team budget updates and transfer history.
- Seasons: start a new season and archive the previous active season.
- Ranking table: 3 points for a match win.
- Newsroom and public pages.
- SQLite database.

## Run locally
Requires Node.js 18+.

```bash
npm install
cp .env.example .env
npm start
```

In a second terminal run the Telegram bot:

```bash
npm run bot
```

Open `http://localhost:3000` for local preview. If `BOT_TOKEN` is empty, the app uses a local owner preview mode. Do not deploy with this mode enabled.

## Telegram setup
1. Create a bot using `@BotFather`.
2. Put its token in `BOT_TOKEN`.
3. Set your numeric Telegram user ID in `OWNER_TELEGRAM_ID`.
4. Deploy the app to a public HTTPS host.
5. Set `MINI_APP_URL` to that HTTPS address.
6. Configure the Mini App URL in BotFather.
7. Start the web server and bot.

The backend verifies Telegram `initData` using the bot token. Never use `initDataUnsafe` as proof of identity.

## Staff roles
- Owner: all permissions, staff management, season creation, deletion and audit log.
- Admin / Editor: create and edit teams, players, matches, transfers and news.
- Viewer: public read-only access.

To add a staff member, open Control Room as Owner and enter their numeric Telegram ID. They must open the Mini App using the same Telegram account.

## Important limitations
This is a development starter, not a hardened production service. Before public use, add backups, rate limiting, CSRF/origin protections where applicable, stronger validation, transaction rollback/approval flows, and a full round/map simulation engine. Current match simulation generates a series score, not authentic round-by-round CS2 statistics. Ranking is a basic 3-points-per-win table. Transfer fee budget handling is a simple ledger model.
