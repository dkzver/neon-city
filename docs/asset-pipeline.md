# NEON CITY asset pipeline

## Principle

Game rules and art are separate. Plot ownership, building type, level, prices,
income, production and transactions use stable gameplay identifiers. Renderers
read visual definitions from `apps/mini-app/src/ui/assetManifest.ts`.

## Current building sprites

The city map uses four transparent WebP sprites from
`apps/mini-app/public/assets/buildings/`:

- `shop.webp` — `SHOP`
- `factory.webp` — `FACTORY`
- `office.webp` — `OFFICE`
- `reactor.webp` — `POWER_PLANT`

The manifest matches each sprite's actual transparent WebP canvas: shop 128 × 119, factory 128 × 118, office 128 × 118, reactor 128 × 117. All use anchor `[0.5, 0.85]`.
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

## Source pack

The four optimized WebP sprites are committed individually and served by the
mini-app. The original ZIP is a convenience source bundle; it is not required
at runtime. Avoid adding the ZIP to the public assets directory because the
application only needs the individual images.

## Recommended formats

- Buildings and characters: transparent WebP or PNG sprites.
- Small UI icons: SVG.
- Animated effects: sprite sheets or short WebP sequences.
- District backgrounds: layered images, not baked into gameplay logic.

Use a consistent isometric camera, transparent canvas, shared pixel density,
and documented anchor points. A new art pack should be a file/manifest change,
not an economy or database migration.
