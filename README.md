# NEON CITY

Telegram Mini App: shared isometric multiplayer city and open player economy.

## Stack
- React + Vite + PixiJS
- Cloudflare Workers + Hono
- Cloudflare D1
- Durable Objects for district realtime rooms
- TypeScript

## MVP scaffold
Includes Telegram initData verification, signed sessions, D1 schema and seed for one district with 200 plots, player/map APIs, guarded plot purchase, a Durable Object WebSocket room and a minimal Mini App.

Implemented game systems include player achievements, shared city events, passive building economy, escrow-backed resource market orders, player supply contracts, production queues and offline production automation. The Cloudflare Worker and D1 migrations must be deployed for authoritative multiplayer functionality; the Render preview is a static demo.

- [Business logistics and player-built roads](docs/business-logistics.md)

## Local development and verification
The project does not depend on GitHub Actions. Install Node.js 22+ and pnpm 10, then run:

```bash
pnpm install
pnpm check
```

`pnpm check` builds the Worker and Mini App and runs the Worker tests.

For local development:
1. Copy `apps/worker/.dev.vars.example` to `apps/worker/.dev.vars`.
2. Set `TELEGRAM_BOT_TOKEN` and a long random `SESSION_SECRET`.
3. Create D1 and set its ID in `apps/worker/wrangler.jsonc` (or use the configured local D1 database).
4. Run `pnpm db:migrate:local`, then `pnpm db:seed:local`.
5. Run `pnpm dev`.
6. Worker: http://127.0.0.1:8787; Mini App: http://localhost:5173.

## Deploy
From `apps/worker`, create D1 with Wrangler, apply remote migrations, set Worker secrets and deploy. Deploy the Mini App build to Cloudflare Pages and configure the Telegram Bot Menu Button URL.

Never commit bot tokens or session secrets. D1 is authoritative; clients never provide balances or ownership authority.

## Building progression
- Building upgrades: `docs/building-upgrades.md`.
- Production chains and level-based manufacturing speed: `docs/production-chains.md`.
- Upgrade price is based on the current building level; income and passive resource output scale with level.

## Automatic production
- Player-configured automatic production and scheduled one-minute background ticks: `docs/production-chains.md`.
- The Render deployment is a static preview; Cloudflare Worker Cron and D1 require separate deployment and migration.

## Player warehouse
- Shared resource capacity, capacity-aware production and trade, and paid warehouse upgrades: `docs/production-chains.md`.

- Local enterprise inventories and central-warehouse freight transfers: `docs/business-logistics.md`.

- Player-owned freight fleet and vehicle dispatch: `database/migrations/0014_logistics_fleet.sql` and `docs/business-logistics.md`.
