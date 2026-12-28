export type GridPosition = { x: number; y: number };

export function isValidAvatarMove(
  current: GridPosition,
  next: GridPosition,
  width: number,
  height: number
): boolean {
  if (!Number.isInteger(next.x) || !Number.isInteger(next.y)) return false;
  if (next.x < 0 || next.y < 0 || next.x >= width || next.y >= height) return false;
  const dx = Math.abs(next.x - current.x);
  const dy = Math.abs(next.y - current.y);
  return dx <= 1 && dy <= 1 && (dx + dy > 0);
}

export function getFacing(current: GridPosition, next: GridPosition): string {
  const dx = Math.sign(next.x - current.x);
  const dy = Math.sign(next.y - current.y);
  if (dx === 0 && dy < 0) return "N";
  if (dx > 0 && dy < 0) return "NE";
  if (dx > 0 && dy === 0) return "E";
  if (dx > 0 && dy > 0) return "SE";
  if (dx === 0 && dy > 0) return "S";
  if (dx < 0 && dy > 0) return "SW";
  if (dx < 0 && dy === 0) return "W";
  return "NW";
}
