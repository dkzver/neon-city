export type AssetDefinition = {
  /** Public URL served by Vite/Cloudflare Pages. Null keeps the vector fallback active. */
  src: string | null;
  /** Optional logical dimensions for a future sprite renderer. */
  width?: number;
  height?: number;
  anchor?: readonly [number, number];
};

export type BuildingVisual = {
  color: number;
  glyph: string;
  asset: AssetDefinition;
};

/**
 * Single source of truth for replaceable game art.
 *
 * Keep gameplay identifiers (SHOP, FACTORY, etc.) stable. Replacing art should
 * require changing only the asset entry below, never economy or ownership code.
 * Until final art is ready, src=null deliberately uses the existing Pixi vector
 * placeholder instead of requesting a missing file.
 */
export const BUILDING_VISUALS: Record<string, BuildingVisual> = {
  SHOP: {
    color: 0x58f5ff,
    glyph: "▤",
    asset: { src: "/assets/buildings/shop.webp", width: 128, height: 119, anchor: [0.5, 0.85] }
  },
  FACTORY: {
    color: 0xffb45e,
    glyph: "⚙",
    asset: { src: "/assets/buildings/factory.webp", width: 128, height: 118, anchor: [0.5, 0.85] }
  },
  OFFICE: {
    color: 0x9b7bff,
    glyph: "▥",
    asset: { src: "/assets/buildings/office.webp", width: 128, height: 118, anchor: [0.5, 0.85] }
  },
  POWER_PLANT: {
    color: 0xf5d76e,
    glyph: "ϟ",
    asset: { src: "/assets/buildings/reactor.webp", width: 128, height: 117, anchor: [0.5, 0.85] }
  }
};

export const GAME_ASSETS = {
  avatar: {
    player: { src: null, width: 48, height: 64, anchor: [0.5, 0.9] },
    batu: { src: null, width: 96, height: 128, anchor: [0.5, 0.9] }
  },
  districts: {
    steppe: { src: null },
    forge: { src: null },
    trade: { src: null },
    neon: { src: null }
  },
  environment: {
    road: { src: null },
    streetProps: { src: null },
    skyline: { src: null }
  },
  effects: {
    construction: { src: null },
    production: { src: null }
  }
} satisfies Record<string, unknown>;

const DEFAULT_BUILDING_VISUAL: BuildingVisual = {
  color: 0x58f5ff,
  glyph: "⌂",
  asset: { src: null }
};

export function getBuildingVisual(type: string | null | undefined): BuildingVisual {
  return type ? BUILDING_VISUALS[type] ?? DEFAULT_BUILDING_VISUAL : DEFAULT_BUILDING_VISUAL;
}
