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

Auctions, production settlement, market matching, Telegram Stars payments and admin UI are planned, not yet implemented.

## Local setup
1. Install Node.js 22+ and pnpm 10.
2. Copy `apps/worker/.dev.vars.example` to `apps/worker/.dev.vars`.
3. Set `TELEGRAM_BOT_TOKEN` and a long random `SESSION_SECRET`.
4. Create D1 and set its ID in `apps/worker/wrangler.jsonc`.
5. Run `pnpm install`, `pnpm db:migrate:local`, `pnpm db:seed:local`, then `pnpm dev`.
6. Worker: http://127.0.0.1:8787; Mini App: http://localhost:5173.

## Deploy
From `apps/worker`, create D1 with Wrangler, apply remote migrations, set Worker secrets and deploy. Deploy the Mini App build to Cloudflare Pages and configure the Telegram Bot Menu Button URL.

Never commit bot tokens or session secrets. D1 is authoritative; clients never provide balances or ownership authority.
