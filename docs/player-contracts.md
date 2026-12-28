# Player supply contracts

Migration: `database/migrations/0009_player_contracts.sql`.

Supply contracts let one player request a resource shipment from another player. The buyer funds the full contract up front; a supplier accepts the request and reserves the required inventory. A completed delivery transfers the resources and releases the payment to the supplier.

## Contract lifecycle

1. Buyer creates a contract with resource, quantity, unit price and a 1–7 day acceptance deadline.
2. The full order value (`quantity × unitPrice`) is debited from the buyer's wallet and held in an escrow.
3. Another player accepts the contract. The buyer cannot accept their own contract. The supplier must have the full quantity available; those units are reserved immediately.
4. The supplier confirms delivery. The full reserved quantity moves to the buyer's inventory and escrow is paid to the supplier.
5. The city receives a 2% supplier fee. The supplier receives the remaining 98%.
6. The buyer can cancel an unaccepted contract and receive the full escrow refund. A supplier can cancel an accepted contract; the supplier's inventory reservation is released and the buyer is refunded.
7. Unaccepted contracts expire after the selected deadline and are refunded when the contracts list is next requested. Accepted contracts remain open until delivered or cancelled by the supplier.

## Integrity rules

- A contract has exactly one buyer and at most one supplier.
- The buyer's own contracts are not offered as available jobs.
- Only the buyer may cancel an OPEN contract.
- Only the assigned supplier may deliver or cancel an ACCEPTED contract.
- Inventory reservations prevent the supplier from selling the same units through the resource exchange.
- Escrow prevents the buyer from spending the reserved Credits elsewhere.
- Creation requires an `Idempotency-Key`; retries replay the original result.
- All monetary and inventory changes are performed in ordered D1 batches with conditional updates.

## API

All routes require the authenticated Telegram session.

- `GET /api/v1/contracts` — available city orders, the player's active contracts, inventory and wallet balance.
- `POST /api/v1/contracts` — create a contract. Header: `Idempotency-Key`. JSON: `{ "resourceCode": "METAL", "unitPrice": 100, "quantity": 10, "durationDays": 3 }`.
- `POST /api/v1/contracts/:id/accept` — accept an OPEN contract and reserve the supplier's inventory.
- `POST /api/v1/contracts/:id/deliver` — confirm full delivery and settle the escrow.
- `POST /api/v1/contracts/:id/cancel` — buyer cancels OPEN; assigned supplier cancels ACCEPTED.

## Deployment

Apply migrations in order, including 0007 (building economy), 0008 (market treasury) and 0009 (player contracts), then deploy the Cloudflare Worker:

```bash
pnpm --filter @neon/worker exec wrangler d1 migrations apply neon-city-db --remote
pnpm --filter @neon/worker exec wrangler deploy
```

The Render preview is a static demo and intentionally disables real contracts. Real escrow, reservations, delivery and payouts require the Cloudflare Worker and D1 migrations.
