// Une ville minuscule pour les tests : une rue directe filmée, un détour qui ne l'est pas.
import type { Feature, Polygon } from "geojson";
import type { LonLat, Paquet } from "./paquet";

export const ORIGINE: LonLat = [5.7275, 45.1905];
const M_LAT = 1 / 111_132;
const M_LON = 1 / (111_320 * Math.cos((ORIGINE[1] * Math.PI) / 180));

/** Point à x mètres à l'est et y mètres au nord de l'origine. */
export const a = (x: number, y: number): LonLat => [ORIGINE[0] + x * M_LON, ORIGINE[1] + y * M_LAT];

export function rectangle(x1: number, y1: number, x2: number, y2: number, properties = {}): Feature<Polygon> {
  const coordinates = [[a(x1, y1), a(x2, y1), a(x2, y2), a(x1, y2), a(x1, y1)]];
  return { type: "Feature", properties, geometry: { type: "Polygon", coordinates } };
}

const collection = <F>(features: F[]) => ({ type: "FeatureCollection" as const, features });

export function petitPaquet(options: { format?: number; cameras?: string[] } = {}): Paquet {
  const cameras = (options.cameras ?? ["c1"]).map((id) => ({
    type: "Feature" as const,
    geometry: { type: "Point" as const, coordinates: a(50, 5) },
    properties: {
      id, source: "osm" as const, type: "fixe" as const, direction: 180, support: "mur", operateur: null,
      modele_id: null, statut: "a_confirmer", confiance_position: "point" as const, exterieur_sur: true,
    },
  }));
  return {
    manifest: {
      version: "v1", format: options.format ?? 3, construit_le: "2026-12-21T03:00:00+00:00",
      cameras: cameras.length, zones: 1, troncons: 4, octets: 1000, defauts_calibres: false, attribution: "© contributeurs OpenStreetMap, ODbL",
    },
    cameras: collection(cameras),
    // Toute la rue directe (y = 0) est filmée, de A à B.
    zones: collection([rectangle(0, -5, 100, 5, { id: "c1", confiance: "type_et_direction", angle_deg: 70, portee_m: 35 })]) as Paquet["zones"],
    reseau: {
      noeuds: [[1, ...a(0, 0)], [2, ...a(100, 0)], [3, ...a(50, 62.45)], [8, ...a(0, 400)], [9, ...a(50, 400)]],
      troncons: [
        [0, 1, 2, 100, 100, [a(0, 0), a(100, 0)]],
        [1, 1, 3, 80, 0, [a(0, 0), a(50, 62.45)]],
        [2, 3, 2, 80, 0, [a(50, 62.45), a(100, 0)]],
        [3, 8, 9, 50, 0, [a(0, 400), a(50, 400)]],
      ],
    },
    // Une place libre de 60 × 40 m au nord de la zone filmée.
    nonCouvertes: collection([rectangle(20, 5, 80, 45)]),
    // Les caméras ne sont connues que dans ce carré.
    contour: collection([rectangle(-200, -200, 300, 600)]),
    lieux: [["Rue Vicat", ...a(50, 0)]],
  };
}
