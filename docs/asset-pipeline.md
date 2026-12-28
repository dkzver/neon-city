# NEON CITY asset pipeline

## Principle

Game rules and art are separate. Plot ownership, building type, level, prices,
income, production and transactions use stable gameplay identifiers. Renderers
read visual definitions from `apps/mini-app/src/ui/assetManifest.ts`.

## Replace an asset

1. Add the final file under `apps/mini-app/public/assets/`.
2. Set the corresponding `asset.src` in `assetManifest.ts`, for example
   `/assets/buildings/shop/shop.webp`.
3. Keep the gameplay key unchanged (for example `SHOP`). Do not rename database
   building types to match filenames.
4. Check isometric footprint, transparent padding, anchor and scale before
   replacing the fallback in the renderer.

## Current status

The registry and visual tokens are connected to the city map and construction
picker. All `src` values are intentionally `null`: the current geometric Pixi
art remains visible and no missing-image requests are made. Final art has not
yet been added.

## Recommended formats

- Buildings and characters: transparent WebP or PNG sprites.
- Small UI icons: SVG.
- Animated effects: sprite sheets or short WebP sequences.
- District backgrounds: layered images, not baked into gameplay logic.

Use a consistent isometric camera, transparent canvas, shared pixel density,
and documented anchor points. A new art pack should be a file/manifest change,
not an economy or database migration.
