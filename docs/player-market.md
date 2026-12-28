# Player resource market

Migration: `database/migrations/0008_player_market.sql`.

The base schema already defines `market_orders`, `market_trades`, `escrows` and `inventories`. Migration 0008 initializes the city treasury and adds indexes for open order-book and trade-history queries.

## Order types

The first market release uses limit orders:

- BUY requires an `Idempotency-Key` and reserves `price × quantity` Credits in an escrow linked to the order. Repeating the same key replays the original response instead of creating a second order.
- SELL reserves the requested quantity in the player's inventory. Reserved units cannot be offered again.
- Incoming orders match the best compatible opposite orders, with price priority and then creation-time priority.
- The execution price is the resting order's limit price.
- Players cannot trade against their own orders.
- Unfilled order quantity stays open and can be cancelled.
- Cancelling a BUY releases the remaining escrow. Cancelling a SELL releases its unfilled reserved inventory.

## Settlement and fees

- Seller pays a 2% city fee, rounded down to the nearest whole Credit.
- Seller receives the remaining proceeds.
- When a BUY order executes below its limit, the difference is returned to the buyer.
- The city fee is accumulated in `city_treasury`.
- Market fills are recorded in `market_trades`; escrow debits, refunds and seller proceeds are recorded in the Credits transaction ledger.
- The Worker uses conditional updates and D1 batches to avoid filling the same remaining quantity twice.

## API

All routes require the authenticated Telegram session.

- `GET /api/v1/market?resource=METAL` — order book, own active orders, recent trades, stock, wallet and city treasury.
- `POST /api/v1/market/orders` — create a limit order. Requires the `Idempotency-Key` header. JSON: `{ "side": "BUY" | "SELL", "resourceCode": "METAL", "price": 100, "quantity": 5 }`.
- `POST /api/v1/market/orders/:id/cancel` — cancel the player's remaining open order.

Initial supported resources: METAL, ENERGY, ELECTRONICS, COMPONENTS and GOODS. The UI refreshes the order book every 20 seconds.

## Deployment

Apply migrations in order, including 0007 (building economy) and 0008 (market), then deploy the Worker:

```bash
pnpm --filter @neon/worker exec wrangler d1 migrations apply neon-city-db --remote
pnpm --filter @neon/worker exec wrangler deploy
```

Render serves the static demo frontend. Live order matching, escrow and inventory reservations require the Cloudflare Worker and D1 migrations to be deployed. The demo UI intentionally disables real orders.
