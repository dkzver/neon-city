# NEON CITY asset pipeline

## Principle

Game rules and art are separate. Plot ownership, building type, level, prices,
income, production and transactions use stable gameplay identifiers. Renderers
read visual definitions from `apps/mini-app/src/ui/assetManifest.ts`.

## Current building sprites

The city map currently loads the four SVG sprites from
`apps/mini-app/public/assets/buildings/`:

- `shop.svg` — `SHOP`
- `factory.svg` — `FACTORY`
- `office.svg` — `OFFICE`
- `reactor.svg` — `POWER_PLANT`

The manifest uses a 128 × 128 logical canvas and anchor `[0.5, 0.85]`.
The Pixi renderer loads these assets asynchronously and retains its fallback
when a texture cannot be loaded.

## Replace an asset

1. Add the final file under `apps/mini-app/public/assets/buildings/`.
2. Set the corresponding `asset.src` in `assetManifest.ts`.
3. Keep the gameplay key unchanged (for example `SHOP`). Do not rename database
   building types to match filenames.
4. Preserve transparent padding and the ground contact point. Check the sprite
   at multiple zoom levels and while overlapping neighboring plots.
5. Build the mini-app with `npm run build` from the mini-app workspace.

## Prepared WebP pack

A separate WebP source pack has been prepared with `shop.webp`,
`factory.webp`, `office.webp`, and `reactor.webp`. It is not yet committed
to this repository and is not referenced by the runtime manifest. Keep the
current SVG paths until the binary pack and its extracted sprites are present
in the repository; do not point the app at files that are not deployed.

## Recommended formats

- Buildings and characters: transparent WebP or PNG sprites.
- Small UI icons: SVG.
- Animated effects: sprite sheets or short WebP sequences.
- District backgrounds: layered images, not baked into gameplay logic.

Use a consistent isometric camera, transparent canvas, shared pixel density,
and documented anchor points. A new art pack should be a file/manifest change,
not an economy or database migration.
