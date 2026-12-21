// Réseau piéton du paquet, prêt pour le calcul de trajets.
import { projeter, versLonLat, versXY } from "./geo";
import type { LonLat, Paquet, Troncon } from "./paquet";

export interface Graphe {
  troncons: Troncon[];
  /** Pour chaque carrefour, les tronçons qui en partent. */
  voisins: Map<number, Troncon[]>;
}

/** Le point d'une rue le plus proche d'un lieu, à « part » du début du tronçon. */
export interface Accroche {
  troncon: Troncon;
  part: number;
  point: LonLat;
  ecartM: number;
}

export function construireGraphe({ troncons }: Paquet["reseau"]): Graphe {
  const voisins = new Map<number, Troncon[]>();
  for (const t of troncons) {
    for (const bout of new Set([t[1], t[2]])) {
      const liste = voisins.get(bout);
      if (liste) liste.push(t);
      else voisins.set(bout, [t]);
    }
  }
  return { troncons, voisins };
}

export function accrocher(graphe: Graphe, lieu: LonLat, maxM = 150): Accroche | null {
  const p = versXY(lieu);
  let mieux: { troncon: Troncon; i: number; part: number; point: LonLat } | null = null;
  let ecartM = maxM;
  for (const troncon of graphe.troncons) {
    const trace = troncon[5];
    let debut = versXY(trace[0]);
    for (let i = 1; i < trace.length; i++) {
      const fin = versXY(trace[i]);
      const r = projeter(p, debut, fin);
      if (r.ecart < ecartM) {
        ecartM = r.ecart;
        mieux = { troncon, i, part: r.part, point: versLonLat(r.point) };
      }
      debut = fin;
    }
  }
  if (!mieux) return null;
  const longueurs = segments(mieux.troncon[5]);
  const avant = somme(longueurs.slice(0, mieux.i - 1)) + mieux.part * longueurs[mieux.i - 1];
  return { troncon: mieux.troncon, part: avant / (somme(longueurs) || 1), point: mieux.point, ecartM };
}

/** Morceau d'un tronçon entre deux parts, dans le sens demandé. */
export function morceau(troncon: Troncon, de: number, vers: number): LonLat[] {
  if (de > vers) return morceau(troncon, vers, de).reverse();
  const trace = troncon[5];
  const longueurs = segments(trace);
  const total = somme(longueurs) || 1;
  const a = (part: number): LonLat => {
    let reste = part * total;
    for (let i = 0; i < longueurs.length; i++) {
      if (reste <= longueurs[i] || i === longueurs.length - 1) {
        const f = longueurs[i] ? Math.min(1, reste / longueurs[i]) : 0;
        const [p, q] = [trace[i], trace[i + 1]];
        return [p[0] + f * (q[0] - p[0]), p[1] + f * (q[1] - p[1])];
      }
      reste -= longueurs[i];
    }
    return trace[0];
  };
  const milieu: LonLat[] = [];
  let parcouru = 0;
  for (let i = 1; i < trace.length - 1; i++) {
    parcouru += longueurs[i - 1] / total;
    if (parcouru > de && parcouru < vers) milieu.push(trace[i]);
  }
  return [a(de), ...milieu, a(vers)];
}

const somme = (v: number[]) => v.reduce((s, x) => s + x, 0);

function segments(trace: LonLat[]): number[] {
  const xy = trace.map(versXY);
  return xy.slice(1).map((q, i) => Math.hypot(q[0] - xy[i][0], q[1] - xy[i][1]));
}
