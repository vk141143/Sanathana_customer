export interface PlayerPosition {
  left: number;
  top: number;
}

export interface PlayerPositionBounds {
  minLeft: number;
  maxLeft: number;
  minTop: number;
  maxTop: number;
}

export interface NormalizedPlayerPosition {
  x: number;
  y: number;
}

export const DEFAULT_PLAYER_POSITION: NormalizedPlayerPosition = { x: 1, y: 1 };

export function clampPlayerPosition(position: PlayerPosition, bounds: PlayerPositionBounds): PlayerPosition {
  return {
    left: Math.min(bounds.maxLeft, Math.max(bounds.minLeft, position.left)),
    top: Math.min(bounds.maxTop, Math.max(bounds.minTop, position.top)),
  };
}

export function positionFromNormalized(
  position: NormalizedPlayerPosition,
  bounds: PlayerPositionBounds,
): PlayerPosition {
  const normalizedX = Math.min(1, Math.max(0, position.x));
  const normalizedY = Math.min(1, Math.max(0, position.y));
  return clampPlayerPosition({
    left: bounds.minLeft + normalizedX * (bounds.maxLeft - bounds.minLeft),
    top: bounds.minTop + normalizedY * (bounds.maxTop - bounds.minTop),
  }, bounds);
}

export function normalizePlayerPosition(
  position: PlayerPosition,
  bounds: PlayerPositionBounds,
): NormalizedPlayerPosition {
  const clamped = clampPlayerPosition(position, bounds);
  return {
    x: bounds.maxLeft === bounds.minLeft ? 0 : (clamped.left - bounds.minLeft) / (bounds.maxLeft - bounds.minLeft),
    y: bounds.maxTop === bounds.minTop ? 0 : (clamped.top - bounds.minTop) / (bounds.maxTop - bounds.minTop),
  };
}
