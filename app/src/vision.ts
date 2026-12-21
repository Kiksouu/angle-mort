// Ce que voit une caméra ajoutée ou corrigée. Mêmes règles que pipeline/anglemort/zones.py, à une
// exception près : le bâtiment qui porte la caméra est toujours transparent. Plus grand, donc prudent.
import type { Feature, Polygon } from "geojson";
import { EspaceLibre } from "./bords";
import { projeter, versLonLat, versXY, type XY } from "./geo";
import type { Camera, LonLat, TypeCamera, Zone } from "./paquet";
import { dansPolygone } from "./zones";

const PORTEUR_M = 1.5;
/** En dessous de cette part visible, la direction et les murs se contredisent. */
const PART_VISIBLE_MIN = 0.1;

export interface FichierBatiments {
  defauts: { angle_deg: { fixe: number }; portee_m: Record<TypeCamera, number>; marge_prudente_m: number };
  origine: LonLat;
  /** Anneaux de chaque bâtiment : premier point puis écarts, en millionièmes de degré. */
  emprises: number[][][];
}

export interface Batiments {
  defauts: FichierBatiments["defauts"];
  murs: EspaceLibre;
}

/** Valeurs du pipeline, au cas où le fichier des bâtiments manque. */
const DEFAUTS: FichierBatiments["defauts"] = {
  angle_deg: { fixe: 70 },
  portee_m: { fixe: 35, dome: 30, rotative: 40, panoramique: 20, inconnu: 30 },
  marge_prudente_m: 10,
};
export const SANS_BATIMENTS: Batiments = { defauts: DEFAUTS, murs: new EspaceLibre({ type: "FeatureCollection", features: [] }) };

export function lireBatiments({ defauts, origine, emprises }: FichierBatiments): Batiments {
  const anneau = (ecarts: number[]): LonLat[] => {
    const points: LonLat[] = [];
    let [x, y] = [0, 0];
    for (let i = 0; i < ecarts.length; i += 2) {
      x += ecarts[i];
      y += ecarts[i + 1];
      points.push([origine[0] + x / 1e6, origine[1] + y / 1e6]);
    }
    return points;
  };
  const features = emprises.map((e): Feature<Polygon> => ({ type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: e.map(anneau) } }));
  return { defauts, murs: new EspaceLibre({ type: "FeatureCollection", features }) };
}

export function zoneDe(camera: Camera, lieu: LonLat, batiments: Batiments): Feature<Polygon, Zone> {
  const { angle_deg, portee_m, marge_prudente_m } = batiments.defauts;
  const portee = portee_m[camera.type];
  if (camera.type === "fixe" && camera.direction !== null) {
    const { contour, part } = balayer(lieu, camera.direction, angle_deg.fixe, portee, batiments.murs);
    if (part >= PART_VISIBLE_MIN) return zone(camera.id, contour, "type_et_direction", angle_deg.fixe, portee);
  }
  const large = portee + marge_prudente_m;
  return zone(camera.id, balayer(lieu, 0, 360, large, batiments.murs).contour, "prudente", null, large);
}

function zone(id: string, contour: LonLat[], confiance: Zone["confiance"], angle_deg: number | null, portee_m: number): Feature<Polygon, Zone> {
  return { type: "Feature", properties: { id, confiance, angle_deg, portee_m }, geometry: { type: "Polygon", coordinates: [contour] } };
}

/** Un rayon par degré, arrêté au premier mur. « part » : surface vue sur surface théorique. */
function balayer(lieu: LonLat, direction: number, angle: number, portee: number, murs: EspaceLibre): { contour: LonLat[]; part: number } {
  const c = versXY(lieu);
  const proches = [...murs.autour(c, portee)];
  const porteurs = new Set(proches.filter((m) => projeter(c, m.a, m.b).ecart < PORTEUR_M).map((m) => m.poly));
  for (const poly of new Set(proches.map((m) => m.poly))) if (dansPolygone(c, murs.polygones[poly])) porteurs.add(poly);
  const obstacles = proches.filter((m) => !porteurs.has(m.poly));

  const contour: XY[] = [];
  let carres = 0;
  for (let i = 0; i <= angle; i++) {
    const cap = ((direction - angle / 2 + i) * Math.PI) / 180;
    const [dx, dy] = [Math.sin(cap), Math.cos(cap)];
    let longueur = portee;
    for (const { a, b } of obstacles) longueur = Math.min(longueur, rencontre(c, dx, dy, a, b));
    carres += (longueur / portee) ** 2;
    contour.push([c[0] + dx * longueur, c[1] + dy * longueur]);
  }
  const ferme = angle >= 360 ? [...contour.slice(0, -1), contour[0]] : [c, ...contour, c];
  return { contour: ferme.map(versLonLat), part: carres / (angle + 1) };
}

/** Distance du mur ab le long du rayon, Infinity s'il ne le croise pas. */
function rencontre([x, y]: XY, dx: number, dy: number, a: XY, b: XY): number {
  const [ex, ey] = [b[0] - a[0], b[1] - a[1]];
  const det = ex * dy - ey * dx;
  if (Math.abs(det) < 1e-12) return Infinity;
  const [ax, ay] = [a[0] - x, a[1] - y];
  const long = (ex * ay - ey * ax) / det;
  const surMur = (dx * ay - dy * ax) / det;
  return long >= 0 && surMur >= 0 && surMur <= 1 ? long : Infinity;
}
