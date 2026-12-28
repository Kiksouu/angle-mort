// Le paquet et ce qu'on en prépare une fois pour toutes.
import { EspaceLibre } from "./bords";
import { versXY, type XY } from "./geo";
import { construireGraphe, type Graphe } from "./graphe";
import type { Camera, LonLat, Paquet, Zone } from "./paquet";
import { dansPolygone, IndexZones } from "./zones";

export interface FicheCamera {
  camera: Camera;
  point: LonLat;
  /** null : implantation déclarée dont on ne connaît pas l'emplacement exact. */
  zone: Zone | null;
}

export interface Ville {
  paquet: Paquet;
  graphe: Graphe;
  zones: IndexZones;
  libres: EspaceLibre;
  fiches: Map<string, FicheCamera>;
  releve: XY[][][];
}

export const relever = ({ contour }: Paquet): XY[][][] =>
  contour.features.map((f) => f.geometry.coordinates.map((anneau) => anneau.map((c) => versXY(c as LonLat))));

export function preparer(paquet: Paquet): Ville {
  const zones = new Map(paquet.zones.features.map((f) => [f.properties.id, f.properties]));
  const fiches = new Map(
    paquet.cameras.features.map((f) => [
      f.properties.id,
      { camera: f.properties, point: f.geometry.coordinates as LonLat, zone: zones.get(f.properties.id) ?? null },
    ]),
  );
  return {
    paquet,
    graphe: construireGraphe(paquet.reseau),
    zones: new IndexZones(paquet.zones),
    libres: new EspaceLibre(paquet.nonCouvertes, paquet.bords),
    fiches,
    releve: relever(paquet),
  };
}

/** Une adresse déclarée en préfecture compte pour toutes ses caméras, pour une seule si leur nombre n'est pas précisé, moins celles déjà relevées. */
export const compterCameras = (fiches: Iterable<FicheCamera>): number =>
  [...fiches].reduce((total, { camera }) => total + (camera.nombre ?? 1) - (camera.deja_relevees ?? 0), 0);

/** Au-delà, les caméras n'ont pas toutes été relevées : l'app ne peut rien affirmer. */
export const dansLaVille = ({ releve }: Pick<Ville, "releve">, lieu: LonLat): boolean =>
  releve.some((polygone) => dansPolygone(versXY(lieu), polygone));
