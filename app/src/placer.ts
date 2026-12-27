// « Hors champ » : l'endroit public le plus proche qu'aucune caméra connue ne voit.
import { distance, projeter, versLonLat, versXY, type XY } from "./geo";
import type { LonLat } from "./paquet";
import { dansLaVille, type Ville } from "./ville";
import { dansPolygone } from "./zones";

/** Le GPS dérive : on se tient à cette distance de toute zone filmée et de tout mur. */
const RETRAIT_M = 3;
const AUTOUR_M = 100;
const RAYON_MAX_M = 1600;
const NIVEAUX = ["basse", "moyenne", "haute"] as const;

export type NiveauConfiance = (typeof NIVEAUX)[number];

export interface HorsChamp {
  point: LonLat;
  distanceM: number;
  confiance: NiveauConfiance;
  /** Une caméra déclarée ou repérée, mais pas localisée, se trouve dans le secteur. */
  declaree: boolean;
  /** Le point paraît libre, mais une zone filmée est à portée d'erreur du GPS. */
  incertain: boolean;
}

export function plusProcheLibre(ville: Ville, lieu: LonLat, precisionM = 0): HorsChamp | null {
  if (!dansLaVille(ville, lieu)) return null;
  const libre = ville.zones.en(lieu, RETRAIT_M).length === 0;
  const point = libre ? lieu : chercher(ville, lieu);
  const incertain = libre && ville.zones.en(lieu, precisionM).length > 0;
  return point && { point, distanceM: distance(lieu, point), incertain, ...confianceAutour(ville, point) };
}

function chercher(ville: Ville, lieu: LonLat): LonLat | null {
  const p = versXY(lieu);
  const { libres } = ville;
  for (let rayon = 50; rayon <= RAYON_MAX_M; rayon *= 2) {
    const candidats: { point: XY; ecart: number; poly: number }[] = [];
    for (const { a, b, poly } of libres.autour(p, rayon)) {
      const longueur = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (!longueur) continue;
      const { point } = projeter(p, a, b);
      const normale: XY = [-(b[1] - a[1]) / longueur, (b[0] - a[0]) / longueur];
      for (const cote of [RETRAIT_M, -RETRAIT_M]) {
        const recule: XY = [point[0] + cote * normale[0], point[1] + cote * normale[1]];
        candidats.push({ point: recule, ecart: Math.hypot(recule[0] - p[0], recule[1] - p[1]), poly });
      }
    }
    candidats.sort((x, y) => x.ecart - y.ecart);
    // Au-delà du rayon, un bord pas encore examiné pourrait offrir mieux : on élargit d'abord.
    const bon = candidats.find(
      ({ point, ecart, poly }) =>
        ecart <= rayon - RETRAIT_M && libres.ecartAuBord(point, RETRAIT_M) > RETRAIT_M - 0.1 &&
        ville.zones.en(versLonLat(point), RETRAIT_M - 0.1).length === 0 && (poly < 0 ? libres.polygones.some((p) => dansPolygone(point, p)) : dansPolygone(point, libres.polygones[poly])),
    );
    if (bon) return versLonLat(bon.point);
  }
  return null;
}

function confianceAutour(ville: Ville, lieu: LonLat): Pick<HorsChamp, "confiance" | "declaree"> {
  const proches = [...ville.fiches.values()].filter((f) => distance(f.point, lieu) <= AUTOUR_M);
  const zones = proches.flatMap((f) => f.zone ?? []);
  const connues = zones.filter((z) => z.confiance !== "prudente").length / (zones.length || 1);
  const declaree = proches.some((f) => f.camera.confiance_position === "site");
  // Aucune caméra relevée autour : c'est peut-être vrai, c'est peut-être que personne n'a regardé.
  const niveau = zones.length === 0 ? 1 : connues >= 0.7 ? 2 : connues >= 0.3 ? 1 : 0;
  return { confiance: NIVEAUX[Math.max(0, niveau - (declaree ? 1 : 0))], declaree };
}
