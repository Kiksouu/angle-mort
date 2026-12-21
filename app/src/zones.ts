// Ce que voient les caméras, point par point.
import { distance, projeter, versXY, type XY } from "./geo";
import type { LonLat, Paquet } from "./paquet";

type Anneau = XY[];

interface Entree {
  id: string;
  polygones: Anneau[][];
  boite: [number, number, number, number];
}

export class IndexZones {
  private entrees: Entree[];

  constructor(zones: Paquet["zones"]) {
    this.entrees = zones.features.map(({ geometry, properties }) => {
      const brut = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
      const polygones = brut.map((p) => p.map((anneau) => anneau.map((c) => versXY(c as LonLat))));
      const xs = polygones.flatMap((p) => p[0].map((c) => c[0]));
      const ys = polygones.flatMap((p) => p[0].map((c) => c[1]));
      return { id: properties.id, polygones, boite: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] };
    });
  }

  /** Caméras dont la zone couvre le point, ou passe à moins de margeM de lui. */
  en(lieu: LonLat, margeM = 0): string[] {
    const p = versXY(lieu);
    return this.entrees
      .filter(({ polygones, boite: [x1, y1, x2, y2] }) =>
        p[0] >= x1 - margeM && p[0] <= x2 + margeM && p[1] >= y1 - margeM && p[1] <= y2 + margeM &&
        polygones.some((poly) => dansPolygone(p, poly) || (margeM > 0 && ecartAuBord(p, poly) < margeM)))
      .map((e) => e.id);
  }
}

export function dansPolygone(p: XY, anneaux: Anneau[]): boolean {
  let dedans = false;
  for (const anneau of anneaux) {
    for (let i = 0, j = anneau.length - 1; i < anneau.length; j = i++) {
      const [xi, yi] = anneau[i];
      const [xj, yj] = anneau[j];
      if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) dedans = !dedans;
    }
  }
  return dedans;
}

export function ecartAuBord(p: XY, anneaux: Anneau[]): number {
  let mini = Infinity;
  for (const anneau of anneaux) {
    for (let i = 1; i < anneau.length; i++) mini = Math.min(mini, projeter(p, anneau[i - 1], anneau[i]).ecart);
  }
  return mini;
}

/** Un point tous les 2 m au plus le long du tracé. */
function* echantillons(trace: LonLat[]): Generator<LonLat> {
  yield trace[0];
  for (let i = 1; i < trace.length; i++) {
    const [p, q] = [trace[i - 1], trace[i]];
    const [a, b] = [versXY(p), versXY(q)];
    const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 2));
    for (let k = 1; k <= n; k++) yield [p[0] + ((q[0] - p[0]) * k) / n, p[1] + ((q[1] - p[1]) * k) / n];
  }
}

export function morceauxFilmes(index: IndexZones, trace: LonLat[]): LonLat[][] {
  const morceaux: LonLat[][] = [];
  let courant: LonLat[] | null = null;
  for (const p of echantillons(trace)) {
    if (index.en(p).length) {
      if (!courant) morceaux.push((courant = []));
      courant.push(p);
    } else courant = null;
  }
  return morceaux.filter((m) => m.length > 1);
}

/** Mètres du tracé qu'au moins une caméra voit. */
export function metresFilmes(index: IndexZones, trace: LonLat[]): number {
  const points = [...echantillons(trace)];
  return points.slice(1).reduce((s, p, i) => s + (index.en(p).length ? distance(points[i], p) : 0), 0);
}

export function zonesTraversees(index: IndexZones, trace: LonLat[]): string[] {
  const ids = new Set<string>();
  for (const p of echantillons(trace)) for (const id of index.en(p)) ids.add(id);
  return [...ids];
}
