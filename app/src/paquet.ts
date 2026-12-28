// Lecture du paquet de données construit chaque nuit (pipeline/README.md).
import type { FeatureCollection, MultiPolygon, Point, Polygon } from "geojson";
import type { VilleProposee } from "./villes";

export type LonLat = [number, number];
export type TypeCamera = "fixe" | "dome" | "rotative" | "panoramique" | "inconnu";
export type Confiance = "modele_et_direction" | "modele" | "type_et_direction" | "prudente";

export interface Camera {
  id: string;
  source: "osm" | "communaute" | "raa" | "reperee";
  type: TypeCamera;
  direction: number | null;
  support: string | null;
  operateur: string | null;
  modele_id: string | null;
  statut: string;
  confiance_position: "point" | "site";
  exterieur_sur: boolean;
  /** Ces trois champs manquent dans les anciens paquets. Faux : relevée il y a longtemps, à vérifier. */
  presence_sure?: boolean;
  adresse?: string | null;
  /** Caméras autorisées ou repérées dehors à cette adresse, null si ce n'est pas précisé. */
  nombre?: number | null;
  /** Parmi elles, celles sans doute déjà sur la carte. */
  deja_relevees?: number;
}

/** Peut-être enlevée depuis. Un membre qui l'a vue lève le doute. */
export const disparue = (c: Camera): boolean => c.presence_sure === false && c.statut !== "verifiee";

/** Peut-être à l'intérieur, ou peut-être plus là. */
export const incertaine = (c: Camera): boolean => !c.exterieur_sur || disparue(c);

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
const RACINE: string = import.meta.env.VITE_PAQUET || `${import.meta.env.BASE_URL}paquet`;

export const adressePaquet = ({ dossier }: Pick<VilleProposee, "dossier">, racine = RACINE): string => (dossier ? `${racine}/${dossier}` : racine);

/** Plusieurs villes en un seul paquet. Leurs identifiants viennent d'OpenStreetMap ou portent leur commune : aucun ne se répète. */
export function reunir(paquets: Paquet[]): Paquet {
  if (paquets.length === 1) return paquets[0];
  const manifests = paquets.map((p) => p.manifest);
  const somme = (cle: "cameras" | "zones" | "troncons" | "octets") => manifests.reduce((s, m) => s + m[cle], 0);
  const collection = <F>(lire: (p: Paquet) => { features: F[] }) => ({ type: "FeatureCollection" as const, features: paquets.flatMap((p) => lire(p).features) });
  // La plus ancienne : la date affichée ne doit pas flatter la ville restée en arrière.
  const ancien = manifests.reduce((a, b) => (b.construit_le < a.construit_le ? b : a));
  return {
    manifest: {
      ...ancien, cameras: somme("cameras"), zones: somme("zones"), troncons: somme("troncons"), octets: somme("octets"),
      defauts_calibres: manifests.every((m) => m.defauts_calibres),
      attribution: [...new Set(manifests.flatMap((m) => m.attribution.split(" · ")))].join(" · "),
    },
    cameras: collection((p) => p.cameras),
    zones: collection((p) => p.zones),
    reseau: { noeuds: paquets.flatMap((p) => p.reseau.noeuds), troncons: paquets.flatMap((p) => p.reseau.troncons) },
    nonCouvertes: collection((p) => p.nonCouvertes),
    lieux: paquets.flatMap((p) => p.lieux),
    contour: collection((p) => p.contour),
  };
}

const FORMAT = 3;
/** Son absence veut dire que la ville n'a encore rien publié. */
const DERNIER = "dernier.json";
const FICHIERS = ["cameras.geojson", "zones.geojson", "reseau.json", "non_couvertes.geojson", "lieux.json", "contour.geojson"];

export class ErreurPaquet extends Error {
  constructor(readonly raison: "reseau" | "absent" | "format" | "incomplet") {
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
      let absent = false;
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
        absent = reponse.status === 404 && nom === DERNIER;
      } catch {
        // Réseau coupé ou contenu illisible : même conséquence pour l'utilisateur.
      }
      throw new ErreurPaquet(absent ? "absent" : "reseau");
    };

    const manifest: Manifest = await json(DERNIER, { cache: "no-cache" });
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
