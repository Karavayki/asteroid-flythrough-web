/** Levels of detail: near rocks get many triangles, far ones few. Pure maths, tested in Node. */
import { CAMERA_FOV, REF_ASPECT } from "./config";
import { DEG } from "./vec";

/** Icosphere detail per level, nearest first (detail 4 has 5120 triangles, 1 has 80). */
export const LOD_DETAILS = [4, 3, 2, 1] as const;
/** A rock whose radius on screen is at least this many pixels uses that level. */
export const LOD_MIN_PX = [70, 18, 5, 0] as const;

export function lodFor(radiusPx: number): number {
  for (let i = 0; i < LOD_MIN_PX.length; i++) if (radiusPx >= LOD_MIN_PX[i]) return i;
  return LOD_MIN_PX.length - 1;
}

/** Radius on screen, in pixels, of a ball of radius r at distance d, for a view `heightPx` tall. */
export function screenRadius(r: number, d: number, vfovDeg: number, heightPx: number): number {
  if (d <= r) return Infinity;
  return (r / d) * (heightPx / 2) / Math.tan((vfovDeg / 2) * DEG);
}

/**
 * The vertical field of view for a window of this shape. The original was 100 degrees tall at
 * 16:9; the port keeps that sideways view on wider screens (so nothing gets cut off) and never
 * goes past 100 degrees tall on narrow ones (so phones held upright don't get a fish-eye view).
 */
export function verticalFov(aspect: number): number {
  const halfH = Math.atan(Math.tan((CAMERA_FOV / 2) * DEG) * REF_ASPECT);
  const v = (2 * Math.atan(Math.tan(halfH) / aspect)) / DEG;
  return Math.min(CAMERA_FOV, v);
}
