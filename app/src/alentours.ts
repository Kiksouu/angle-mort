// Ce qui filme autour d'un point, recalculé à chaque pas.
import { distance, versXY } from "./geo";
import type { LonLat } from "./paquet";
import { dansLaVille, type FicheCamera, type Ville } from "./ville";

export interface Voisine {
  fiche: FicheCamera;
  distanceM: number;
  /** Degrés depuis le nord, dans le sens des aiguilles d'une montre. */
  cap: number;
  teVoit: boolean;
}

/** « peut-etre » : une zone est à portée d'erreur du GPS, l'app ne tranche pas. */
export type Etat = "filme" | "peut-etre" | "libre" | "dehors";

export function cap(de: LonLat, vers: LonLat): number {
  const [a, b] = [versXY(de), versXY(vers)];
  return ((Math.atan2(b[0] - a[0], b[1] - a[1]) * 180) / Math.PI + 360) % 360;
}

export function camerasAutour(ville: Ville, lieu: LonLat, rayonM: number): Voisine[] {
  const voient = new Set(ville.zones.en(lieu));
  return [...ville.fiches.values()]
    .map((fiche) => ({ fiche, distanceM: distance(fiche.point, lieu), cap: cap(lieu, fiche.point), teVoit: voient.has(fiche.camera.id) }))
    .filter((v) => v.distanceM <= rayonM || v.teVoit)
    .sort((a, b) => a.distanceM - b.distanceM);
}

export function etatIci(ville: Ville, lieu: LonLat, precisionM: number): Etat {
  if (!dansLaVille(ville, lieu)) return "dehors";
  if (ville.zones.en(lieu).length) return "filme";
  return ville.zones.en(lieu, precisionM).length ? "peut-etre" : "libre";
}

export interface Rue {
  nom: string;
  trace: LonLat[];
}

/** Noms des rues qui traversent la zone d'une caméra, les plus couvertes d'abord. */
export function ruesVues(ville: Ville, { camera, point, zone }: FicheCamera, rues: Rue[]): string[] {
  if (!zone) return [];
  // Une rue arrive en plusieurs morceaux, parfois en double d'une tuile à l'autre : on compte des points, pas des mètres.
  const vus = new Map<string, Set<string>>();
  for (const { nom, trace } of rues) {
    if (!nom) continue;
    for (const p of pointsDe(trace)) {
      if (distance(p, point) > zone.portee_m || !ville.zones.en(p).includes(camera.id)) continue;
      const cle = `${p[0].toFixed(5)},${p[1].toFixed(5)}`;
      vus.set(nom, (vus.get(nom) ?? new Set()).add(cle));
    }
  }
  return [...vus].sort((a, b) => b[1].size - a[1].size).map(([nom]) => nom);
}

function* pointsDe(trace: LonLat[]): Generator<LonLat> {
  for (let i = 1; i < trace.length; i++) {
    const [p, q] = [trace[i - 1], trace[i]];
    const n = Math.max(1, Math.ceil(distance(p, q) / 4));
    for (let k = 0; k <= n; k++) yield [p[0] + ((q[0] - p[0]) * k) / n, p[1] + ((q[1] - p[1]) * k) / n];
  }
}
