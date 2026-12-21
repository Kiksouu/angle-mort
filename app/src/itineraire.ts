// Trajet le moins exposé, calculé sur le téléphone : rien ne part sur le réseau.
import { distance } from "./geo";
import { type Accroche, accrocher, type Graphe, morceau } from "./graphe";
import type { LonLat, Troncon } from "./paquet";
import { dansLaVille, type Ville } from "./ville";
import { metresFilmes } from "./zones";

/** Au plus discret, un mètre filmé coûte autant que neuf mètres libres. */
const PENALITE_MAX = 8;
/** En dessous, les deux points sont le même endroit. */
const SUR_PLACE_M = 3;
const METRES_PAR_MINUTE = 4500 / 60;

export interface Trajet {
  /** Du départ réel à l'arrivée réelle. */
  trace: LonLat[];
  /** Les bouts en ligne droite entre un lieu et la rue la plus proche : l'app n'y connaît pas le chemin. */
  approches: LonLat[][];
  longueurM: number;
  filmeM: number;
  minutes: number;
}

export class ErreurTrajet extends Error {
  constructor(readonly raison: "depart" | "arrivee" | "identiques" | "sans_chemin") {
    super(`trajet impossible : ${raison}`);
  }
}

/** Un bout de tronçon parcouru de la part « de » à la part « vers ». */
interface Pas {
  troncon: Troncon;
  de: number;
  vers: number;
}

export function calculer(ville: Ville, depart: LonLat, arrivee: LonLat, discretion: number): Trajet {
  const { graphe } = ville;
  const debut = dansLaVille(ville, depart) && accrocher(graphe, depart);
  if (!debut) throw new ErreurTrajet("depart");
  const fin = dansLaVille(ville, arrivee) && accrocher(graphe, arrivee);
  if (!fin) throw new ErreurTrajet("arrivee");
  if (distance(depart, arrivee) < SUR_PLACE_M) throw new ErreurTrajet("identiques");
  const rues = assembler(chercher(graphe, debut, fin, PENALITE_MAX * discretion));
  const approches = [[depart, debut.point], [fin.point, arrivee]].filter(([p, q]) => distance(p, q) > 0.5);
  const longueurM = rues.longueurM + approches.reduce((s, [p, q]) => s + distance(p, q), 0);
  return {
    trace: [depart, ...(rues.trace.length ? rues.trace : [debut.point]), arrivee],
    approches,
    longueurM,
    filmeM: rues.filmeM + approches.reduce((s, a) => s + metresFilmes(ville.zones, a), 0),
    minutes: Math.ceil(longueurM / METRES_PAR_MINUTE),
  };
}

function chercher(graphe: Graphe, debut: Accroche, fin: Accroche, penalite: number): Pas[] {
  const cout = ({ troncon, de, vers }: Pas) => Math.abs(vers - de) * (troncon[3] + penalite * troncon[4]);
  const couts = new Map<number, number>();
  const venu = new Map<number, { pas: Pas; avant: number | null }>();
  const faits = new Set<number>();
  const tas = new Tas();
  const proposer = (carrefour: number, total: number, pas: Pas, avant: number | null) => {
    if (total < (couts.get(carrefour) ?? Infinity)) {
      couts.set(carrefour, total);
      venu.set(carrefour, { pas, avant });
      tas.ajouter(total, carrefour);
    }
  };

  let meilleur = Infinity;
  let dernier: { pas: Pas; avant: number | null } | null = null;
  const arriver = (total: number, pas: Pas, avant: number | null) => {
    if (total < meilleur) {
      meilleur = total;
      dernier = { pas, avant };
    }
  };

  if (debut.troncon === fin.troncon) {
    const direct = { troncon: debut.troncon, de: debut.part, vers: fin.part };
    arriver(cout(direct), direct, null);
  }
  for (const [carrefour, vers] of [[debut.troncon[1], 0], [debut.troncon[2], 1]]) {
    const pas = { troncon: debut.troncon, de: debut.part, vers };
    proposer(carrefour, cout(pas), pas, null);
  }

  for (let tete = tas.retirer(); tete && tete[0] < meilleur; tete = tas.retirer()) {
    const [total, carrefour] = tete;
    if (faits.has(carrefour)) continue;
    faits.add(carrefour);
    for (const [bout, de] of [[fin.troncon[1], 0], [fin.troncon[2], 1]]) {
      if (bout !== carrefour) continue;
      const pas = { troncon: fin.troncon, de, vers: fin.part };
      arriver(total + cout(pas), pas, carrefour);
    }
    for (const troncon of graphe.voisins.get(carrefour)!) {
      const direct = troncon[1] === carrefour;
      const pas = { troncon, de: direct ? 0 : 1, vers: direct ? 1 : 0 };
      proposer(direct ? troncon[2] : troncon[1], total + cout(pas), pas, carrefour);
    }
  }

  const chemin: Pas[] = [];
  let etape = dernier as { pas: Pas; avant: number | null } | null;
  if (!etape) throw new ErreurTrajet("sans_chemin");
  while (etape) {
    chemin.unshift(etape.pas);
    etape = etape.avant === null ? null : venu.get(etape.avant)!;
  }
  return chemin;
}

function assembler(chemin: Pas[]): Pick<Trajet, "trace" | "longueurM" | "filmeM"> {
  let longueurM = 0;
  let filmeM = 0;
  const trace: LonLat[] = [];
  for (const { troncon, de, vers } of chemin) {
    const part = Math.abs(vers - de);
    if (!part) continue;
    longueurM += part * troncon[3];
    filmeM += part * troncon[4];
    trace.push(...morceau(troncon, de, vers).slice(trace.length ? 1 : 0));
  }
  return { trace, longueurM, filmeM };
}

/** Tas binaire de couples (coût, carrefour), le moins cher en tête. */
class Tas {
  private v: [number, number][] = [];

  ajouter(cout: number, carrefour: number): void {
    const { v } = this;
    let i = v.push([cout, carrefour]) - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (v[parent][0] <= v[i][0]) break;
      [v[parent], v[i]] = [v[i], v[parent]];
      i = parent;
    }
  }

  retirer(): [number, number] | undefined {
    const { v } = this;
    const tete = v[0];
    const fin = v.pop();
    if (v.length && fin) {
      v[0] = fin;
      for (let i = 0; ; ) {
        let petit = i;
        for (const enfant of [2 * i + 1, 2 * i + 2]) {
          if (enfant < v.length && v[enfant][0] < v[petit][0]) petit = enfant;
        }
        if (petit === i) break;
        [v[petit], v[i]] = [v[i], v[petit]];
        i = petit;
      }
    }
    return tete;
  }
}
