// Géométrie à l'échelle d'une ville : le plan local suffit, l'écart est de quelques centimètres.
import type { LonLat } from "./paquet";
import { VILLES } from "./villes";

const MY = 111_132;
/** Chaque ville a son échelle est-ouest, valable jusqu'à mi-chemin de la suivante : aucune rue ne franchit ces limites. */
const BANDES = Object.values(VILLES).map((v) => v.latitude).sort((a, b) => a - b)
  .map((latitude, i, toutes) => ({ jusqua: i + 1 < toutes.length ? (latitude + toutes[i + 1]) / 2 : Infinity, mx: 111_320 * Math.cos((latitude * Math.PI) / 180) }));

function echelle(lat: number): number {
  for (const { jusqua, mx } of BANDES) if (lat < jusqua) return mx;
  return BANDES[0].mx;
}

export type XY = [number, number];

export const versXY = ([lon, lat]: LonLat): XY => [lon * echelle(lat), lat * MY];
export const versLonLat = ([x, y]: XY): LonLat => [x / echelle(y / MY), y / MY];

export function distance(p: LonLat, q: LonLat): number {
  return Math.hypot((p[0] - q[0]) * echelle(p[1]), (p[1] - q[1]) * MY);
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
