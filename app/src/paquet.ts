// Lecture du paquet de données construit chaque nuit (pipeline/README.md).
import type { FeatureCollection, MultiPolygon, Point, Polygon } from "geojson";

export type LonLat = [number, number];
export type TypeCamera = "fixe" | "dome" | "rotative" | "panoramique" | "inconnu";
export type Confiance = "modele_et_direction" | "modele" | "type_et_direction" | "prudente";

export interface Camera {
  id: string;
  source: "osm" | "communaute" | "raa";
  type: TypeCamera;
  direction: number | null;
  support: string | null;
  operateur: string | null;
  modele_id: string | null;
  statut: string;
  confiance_position: "point" | "site";
  exterieur_sur: boolean;
}

export interface Zone {
  id: string;
  confiance: Confiance;
  angle_deg: number | null;
  portee_m: number;
}

export interface Manifest {
  version: string;
  format: number;
  construit_le: string;
  cameras: number;
  zones: number;
  troncons: number;
  /** Taille des fichiers une fois décompressés. */
  octets: number;
  defauts_calibres: boolean;
  attribution: string;
}

/** id, u, v, longueur en m, mètres filmés, tracé de u vers v. */
export type Troncon = [number, number, number, number, number, LonLat[]];

export interface Paquet {
  manifest: Manifest;
  cameras: FeatureCollection<Point, Camera>;
  zones: FeatureCollection<Polygon | MultiPolygon, Zone>;
  reseau: { noeuds: [number, number, number][]; troncons: Troncon[] };
  nonCouvertes: FeatureCollection<Polygon>;
  lieux: [string, number, number][];
  /** Au-delà, les caméras ne sont pas toutes connues. */
  contour: FeatureCollection<Polygon>;
  /** Zones des caméras ajoutées ou corrigées par les membres, absentes du paquet public. */
  bords?: FeatureCollection<Polygon>;
}

/** Dans l'app Android les écrans sont embarqués, mais les données viennent toujours du site. */
export const ADRESSE_PAQUET: string = import.meta.env.VITE_PAQUET || `${import.meta.env.BASE_URL}paquet`;

const FORMAT = 3;
const FICHIERS = ["cameras.geojson", "zones.geojson", "reseau.json", "non_couvertes.geojson", "lieux.json", "contour.geojson"];

export class ErreurPaquet extends Error {
  constructor(readonly raison: "reseau" | "format" | "incomplet") {
    super(`paquet illisible : ${raison}`);
  }
}

interface Options {
  lire?: typeof fetch;
  /** Part téléchargée, de 0 à 1. */
  surProgres?: (part: number) => void;
  /** Au-delà de ce silence, le téléchargement est abandonné. */
  silenceMs?: number;
}

export async function chargerPaquet(base: string, options: Options = {}): Promise<Paquet> {
  const { lire = fetch, surProgres = () => {}, silenceMs = 20_000 } = options;
  const arret = new AbortController();
  let couper: (e: Error) => void;
  const silence = new Promise<never>((_, refuser) => (couper = refuser));
  let minuterie: ReturnType<typeof setTimeout>;
  const signeDeVie = () => {
    clearTimeout(minuterie);
    minuterie = setTimeout(() => couper(new ErreurPaquet("reseau")), silenceMs);
  };
  signeDeVie();
  try {
    return await Promise.race([telecharger(), silence]);
  } finally {
    clearTimeout(minuterie!);
    arret.abort();
  }

  async function telecharger(): Promise<Paquet> {
    let recus = 0;
    let total = Infinity;
    const json = async (nom: string, requete?: RequestInit) => {
      try {
        const reponse = await lire(`${base}/${nom}`, { ...requete, signal: arret.signal });
        if (reponse.ok) {
          const texte = await lireTexte(reponse, (octets) => {
            signeDeVie();
            recus += octets;
            surProgres(Math.min(1, recus / total));
          });
          return JSON.parse(texte);
        }
      } catch {
        // Réseau coupé ou contenu illisible : même conséquence pour l'utilisateur.
      }
      throw new ErreurPaquet("reseau");
    };

    const manifest: Manifest = await json("dernier.json", { cache: "no-cache" });
    if (manifest.format !== FORMAT) throw new ErreurPaquet("format");
    recus = 0;
    total = manifest.octets;
    const [cameras, zones, reseau, nonCouvertes, lieux, contour] = await Promise.all(
      FICHIERS.map((nom) => json(`${manifest.version}/${nom}`)),
    );
    // Une carte à moitié vide laisserait croire que rien ne filme.
    const complet =
      cameras.features.length > 0 && cameras.features.length === manifest.cameras &&
      zones.features.length > 0 && zones.features.length === manifest.zones &&
      reseau.troncons.length > 0 && reseau.troncons.length === manifest.troncons &&
      nonCouvertes.features.length > 0 && contour.features.length > 0;
    if (!complet) throw new ErreurPaquet("incomplet");
    return { manifest, cameras, zones, reseau, nonCouvertes, lieux, contour };
  }
}

async function lireTexte(reponse: Response, surMorceau: (octets: number) => void): Promise<string> {
  const lecteur = reponse.body!.getReader();
  const decodeur = new TextDecoder();
  let texte = "";
  for (let m = await lecteur.read(); !m.done; m = await lecteur.read()) {
    surMorceau(m.value.length);
    texte += decodeur.decode(m.value, { stream: true });
  }
  return texte + decodeur.decode();
}
