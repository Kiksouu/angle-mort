// Fusionne ce qu'ont fait les membres avec le paquet public, sur le téléphone.
import type { Feature, MultiPolygon, Point, Polygon } from "geojson";
import type { Camera, LonLat, Paquet, Troncon, TypeCamera, Zone } from "./paquet";
import { dansLaVille, type Ville } from "./ville";
import { type Batiments, SANS_BATIMENTS, zoneDe } from "./vision";
import { IndexZones, metresFilmes } from "./zones";

export interface Ajout {
  id: string;
  lon: number;
  lat: number;
  type: TypeCamera;
  direction: number | null;
  support: string | null;
  statut: string;
}

export interface Correction {
  camera: string;
  type: TypeCamera | null;
  direction: number | null;
  direction_inconnue: boolean;
  lon: number | null;
  lat: number | null;
  support: string | null;
}

export interface Contributions {
  ajouts: Ajout[];
  /** Statut des caméras OSM que les votes ou un modérateur ont tranché. */
  statuts: Record<string, string>;
  /** Corrections acceptées, de la plus ancienne à la plus récente. */
  corrections: Correction[];
}

type FeatureZone = Feature<Polygon | MultiPolygon, Zone>;
type Boite = [number, number, number, number];
const CACHEES = ["masquee", "retiree"];

/** Le serveur garde les ajouts de toutes les villes : on n'en retient que ceux des villes affichées. */
export const deLaVille = (c: Contributions, ville: Pick<Ville, "releve">): Contributions =>
  ({ ...c, ajouts: c.ajouts.filter(({ lon, lat }) => dansLaVille(ville, [lon, lat])) });

export function fusionner(paquet: Paquet, c: Contributions, batimentsDe: (lieu: LonLat) => Batiments | undefined): Paquet {
  if (!c.ajouts.length && !c.corrections.length && !Object.keys(c.statuts).length) return paquet;

  const cameras = new Map<string, Feature<Point, Camera>>(paquet.cameras.features.map((f) => [f.properties.id, f]));
  const aRecalculer = new Set<string>();
  for (const { lon, lat, ...ajout } of c.ajouts) {
    cameras.set(ajout.id, {
      type: "Feature",
      geometry: { type: "Point", coordinates: [lon, lat] },
      properties: { ...ajout, source: "communaute", operateur: null, modele_id: null, confiance_position: "point", exterieur_sur: true },
    });
    aRecalculer.add(ajout.id);
  }
  for (const { camera, lon, lat, direction_inconnue, ...champs } of c.corrections) {
    const f = cameras.get(camera);
    if (!f) continue;
    const connus = Object.fromEntries(Object.entries(champs).filter(([, v]) => v !== null));
    const geometry: Point = lon !== null && lat !== null ? { type: "Point", coordinates: [lon, lat] } : f.geometry;
    cameras.set(camera, { ...f, geometry, properties: { ...f.properties, ...connus, ...(direction_inconnue && { direction: null }) } });
    aRecalculer.add(camera);
  }
  for (const [id, statut] of Object.entries(c.statuts)) {
    const f = cameras.get(id);
    if (f) cameras.set(id, { ...f, properties: { ...f.properties, statut } });
  }
  const cachees = new Set([...cameras.values()].filter((f) => CACHEES.includes(f.properties.statut)).map((f) => f.properties.id));
  for (const id of cachees) cameras.delete(id);

  const nouvelles: FeatureZone[] = [...aRecalculer]
    .filter((id) => cameras.has(id))
    .map((id) => {
      const { properties, geometry } = cameras.get(id)!;
      const lieu = geometry.coordinates as LonLat;
      return zoneDe(properties, lieu, batimentsDe(lieu) ?? SANS_BATIMENTS);
    });
  const perimee = (z: FeatureZone) => cachees.has(z.properties.id) || aRecalculer.has(z.properties.id);
  const retirees = paquet.zones.features.filter(perimee);
  const zones = { ...paquet.zones, features: [...paquet.zones.features.filter((z) => !perimee(z)), ...nouvelles] };

  return {
    ...paquet,
    cameras: { ...paquet.cameras, features: [...cameras.values()] },
    zones,
    reseau: { ...paquet.reseau, troncons: exposer(paquet.reseau.troncons, new IndexZones(zones), [...nouvelles, ...retirees].map(boite)) },
    // Le bord des nouvelles zones : en pleine place, c'est là que commence l'endroit libre.
    bords: { type: "FeatureCollection", features: nouvelles as Feature<Polygon>[] },
  };
}

/** Recompte les mètres filmés des rues qui touchent une zone changée, et d'elles seules. */
function exposer(troncons: Troncon[], index: IndexZones, changees: Boite[]): Troncon[] {
  return troncons.map((t) => {
    const b = boiteDe(t[5]);
    const touche = changees.some((c) => b[0] <= c[2] && b[2] >= c[0] && b[1] <= c[3] && b[3] >= c[1]);
    return touche ? [t[0], t[1], t[2], t[3], Math.min(t[3], metresFilmes(index, t[5])), t[5]] : t;
  });
}

const boite = ({ geometry }: FeatureZone): Boite =>
  boiteDe((geometry.type === "Polygon" ? geometry.coordinates : geometry.coordinates.flat()).flat() as LonLat[]);

function boiteDe(points: LonLat[]): Boite {
  const b: Boite = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of points) {
    b[0] = Math.min(b[0], x);
    b[1] = Math.min(b[1], y);
    b[2] = Math.max(b[2], x);
    b[3] = Math.max(b[3], y);
  }
  return b;
}
