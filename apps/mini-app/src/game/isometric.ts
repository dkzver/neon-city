export const TILE_WIDTH = 128;
export const TILE_HEIGHT = 64;
export function gridToScreen(x: number, y: number) { return { x: (x - y) * TILE_WIDTH / 2, y: (x + y) * TILE_HEIGHT / 2 }; }
export function screenToGrid(x: number, y: number) {
  return { x: Math.round(x / TILE_WIDTH + y / TILE_HEIGHT), y: Math.round(y / TILE_HEIGHT - x / TILE_WIDTH) };
}