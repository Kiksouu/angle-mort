// Bords de l'espace libre, rangés par carrés de 25 m pour ne regarder que ceux qui sont proches.
import { projeter, versXY, type XY } from "./geo";
import type { LonLat, Paquet } from "./paquet";

const PAS = 25;

export interface Bord {
  a: XY;
  b: XY;
  /** Rang du polygone dans « polygones », -1 pour un bord ajouté. */
  poly: number;
}

export class EspaceLibre {
  readonly polygones: XY[][][];
  private grille = new Map<string, Bord[]>();

  constructor(nonCouvertes: Paquet["nonCouvertes"], ajoutes: Paquet["bords"] = undefined) {
    const lire = (c: Paquet["nonCouvertes"]) =>
      c.features.map((f) => f.geometry.coordinates.map((anneau) => anneau.map((p) => versXY(p as LonLat))));
    const ranger = (anneaux: XY[][], poly: number) => {
      for (const anneau of anneaux) {
        for (let i = 1; i < anneau.length; i++) this.ranger({ a: anneau[i - 1], b: anneau[i], poly });
      }
    };
    this.polygones = lire(nonCouvertes);
    this.polygones.forEach(ranger);
    if (ajoutes) for (const anneaux of lire(ajoutes)) ranger(anneaux, -1);
  }

  /** Bords dont un point au moins est à moins de rayon, et quelques-uns un peu plus loin. */
  autour([x, y]: XY, rayon: number): Set<Bord> {
    const trouves = new Set<Bord>();
    for (const cle of carres(x - rayon, y - rayon, x + rayon, y + rayon)) {
      for (const bord of this.grille.get(cle) ?? []) trouves.add(bord);
    }
    return trouves;
  }

  /** Distance au bord le plus proche, Infinity s'il n'y en a pas à moins de maxM. */
  ecartAuBord(p: XY, maxM: number): number {
    let mini = Infinity;
    for (const { a, b } of this.autour(p, maxM)) mini = Math.min(mini, projeter(p, a, b).ecart);
    return mini;
  }

  private ranger(bord: Bord): void {
    const { a, b } = bord;
    const boite = [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])] as const;
    for (const cle of carres(...boite)) {
      const liste = this.grille.get(cle);
      if (liste) liste.push(bord);
      else this.grille.set(cle, [bord]);
    }
  }
}

function* carres(x1: number, y1: number, x2: number, y2: number): Generator<string> {
  for (let i = Math.floor(x1 / PAS); i <= Math.floor(x2 / PAS); i++) {
    for (let j = Math.floor(y1 / PAS); j <= Math.floor(y2 / PAS); j++) yield `${i},${j}`;
  }
}
