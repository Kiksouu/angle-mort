// Géométrie à l'échelle d'une ville : le plan local suffit, l'écart est de quelques centimètres.
import type { LonLat } from "./paquet";
import { VILLE } from "./villes";

const MX = 111_320 * Math.cos((VILLE.latitude * Math.PI) / 180);
const MY = 111_132;

export type XY = [number, number];

export const versXY = ([lon, lat]: LonLat): XY => [lon * MX, lat * MY];
export const versLonLat = ([x, y]: XY): LonLat => [x / MX, y / MY];

export function distance(p: LonLat, q: LonLat): number {
  return Math.hypot((p[0] - q[0]) * MX, (p[1] - q[1]) * MY);
}

/** Point du segment ab le plus proche de p, et sa position entre 0 (a) et 1 (b). */
export function projeter(p: XY, a: XY, b: XY): { point: XY; part: number; ecart: number } {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const carre = dx * dx + dy * dy;
  const part = carre ? Math.min(1, Math.max(0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / carre)) : 0;
  const point: XY = [a[0] + part * dx, a[1] + part * dy];
  return { point, part, ecart: Math.hypot(p[0] - point[0], p[1] - point[1]) };
}
