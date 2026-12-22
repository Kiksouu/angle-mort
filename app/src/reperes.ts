// Les repères de la carte : ils sont déjà dans les tuiles du fond, il suffit de les dessiner.
import type { ExpressionSpecification, FilterSpecification } from "maplibre-gl";
import type { Valeurs } from "./reglages";

export type CleFamille = "transports" | "commerces" | "restos" | "services" | "culture";

interface Genre {
  /** « class » des tuiles, ou « class/subclass » quand la classe ne suffit pas. */
  classe: string;
  nom: string;
  glyphe: string;
  /** Assez important pour servir de repère de loin. */
  grand?: true;
}

export interface Famille {
  cle: CleFamille;
  nom: string;
  couleur: string;
  genres: Genre[];
}

const g = (classe: string, nom: string, glyphe: string, grand?: true): Genre => ({ classe, nom, glyphe, ...(grand && { grand }) });

/** Aucune couleur proche du rose : il ne parle que de caméras. */
export const FAMILLES: Famille[] = [
  { cle: "transports", nom: "Bus, tram, gares", couleur: "#0067A6", genres: [
    g("railway/tram_stop", "Arrêt de tram", "tram", true), g("railway/station", "Gare", "gare", true), g("railway/halt", "Gare", "gare", true),
    g("bus/bus_stop", "Arrêt de bus", "bus", true), g("bus/bus_station", "Gare routière", "bus", true),
    g("bicycle_rental", "Vélos en location", "velo"), g("fuel", "Station-service", "essence"), g("parking", "Parking", "parking"),
  ] },
  { cle: "commerces", nom: "Magasins", couleur: "#C2410C", genres: [
    g("shop", "Magasin", "sac"), g("grocery", "Supermarché", "panier", true), g("clothing_store", "Vêtements", "cintre"), g("bakery", "Boulangerie", "pain"),
    g("butcher", "Boucherie", "sac"), g("hairdresser", "Coiffeur", "ciseaux"), g("laundry", "Laverie", "goutte"), g("alcohol_shop", "Caviste", "verre"),
    g("ice_cream", "Glacier", "sac"), g("car", "Garage", "sac"), g("music", "Musique", "sac"),
  ] },
  { cle: "restos", nom: "Restos, cafés, bars", couleur: "#8A5A00", genres: [
    g("restaurant", "Restaurant", "couverts"), g("fast_food", "Restauration rapide", "couverts"), g("cafe", "Café", "tasse"), g("bar", "Bar", "verre"), g("beer", "Bar", "verre"),
  ] },
  { cle: "services", nom: "Santé, services", couleur: "#0B7A4B", genres: [
    g("pharmacy", "Pharmacie", "croix", true), g("hospital", "Hôpital", "croix", true), g("doctors", "Médecin", "croix"), g("dentist", "Dentiste", "croix"),
    g("post", "Poste", "lettre"), g("bank", "Banque", "monnaie"), g("atm", "Distributeur", "monnaie"), g("toilets", "Toilettes", "wc"),
    g("drinking_water", "Eau potable", "goutte"), g("police", "Police", "bouclier", true), g("fire_station", "Pompiers", "bouclier", true), g("lodging", "Hébergement", "lit"),
  ] },
  { cle: "culture", nom: "Lieux publics", couleur: "#5B3E96", genres: [
    g("town_hall", "Mairie, lieu public", "colonnes", true), g("library", "Bibliothèque", "livre", true), g("museum", "Musée", "colonnes", true),
    g("theatre", "Théâtre", "etoile", true), g("cinema", "Cinéma", "film", true), g("attraction", "Lieu à voir", "etoile", true), g("castle", "Château", "colonnes", true),
    g("place_of_worship", "Lieu de culte", "colonnes", true), g("college", "Université", "ecole", true), g("school", "École", "ecole"),
    g("stadium", "Stade", "ballon", true), g("sports_centre", "Sport", "ballon"), g("swimming_pool", "Piscine", "goutte"),
    g("park", "Parc", "arbre", true), g("playground", "Aire de jeux", "arbre"),
  ] },
];

/** Tracés sur une grille de 24, remplis d'une seule couleur. */
export const GLYPHES: Record<string, string> = {
  tram: "M9 2h6v1.600h-2.200V5H16a2 2 0 0 1 2 2v9a2.500 2.500 0 0 1-2 2.400L18 21h-2.400l-1.700-2.500h-3.800L8.400 21H6l2-2.600A2.500 2.500 0 0 1 6 16V7a2 2 0 0 1 2-2h3.200V3.600H9zM8 7.500V12h8V7.500zM9 14.200a1.300 1.300 0 1 0 0 2.600 1.300 1.300 0 0 0 0-2.600zm6 0a1.300 1.300 0 1 0 0 2.600 1.300 1.300 0 0 0 0-2.600z",
  bus: "M7 3h10a2.500 2.500 0 0 1 2.500 2.500V17a1.500 1.500 0 0 1-1 1.400V20.500h-3V18.500h-7v2h-3v-2.100a1.500 1.500 0 0 1-1-1.400V5.500A2.500 2.500 0 0 1 7 3zM6.500 6.500V12h11V6.500zM8 14a1.400 1.400 0 1 0 0 2.800A1.400 1.400 0 0 0 8 14zm8 0a1.400 1.400 0 1 0 0 2.800 1.400 1.400 0 0 0 0-2.800z",
  gare: "M8 2.500h8a3 3 0 0 1 3 3V15a3 3 0 0 1-2.600 3l2 3.500H16l-1.800-3H9.800L8 21.500H5.600l2-3.500A3 3 0 0 1 5 15V5.500a3 3 0 0 1 3-3zM7.500 6v5h9V6zm4.500 7a1.600 1.600 0 1 0 0 3.200 1.600 1.600 0 0 0 0-3.200z",
  velo: "M6 11.500a4.500 4.500 0 1 0 4.400 5.500h2.200l3.300-6 .8 1.300a4.500 4.500 0 1 0 1.900-1L15.500 6H12v2h2.300l.7 1.200H9.700L9 7.500h1V6H6v1.500h1.200L8.600 11l-.6 1a4.500 4.500 0 0 0-2-.5zm0 2c.4 0 .7 0 1 .2L5.500 16.500l1 .5h1.900A2.500 2.500 0 1 1 6 13.500zm12 0a2.500 2.500 0 1 1 0 5 2.500 2.500 0 0 1 0-5zm-7.500-2.500h3.700l-2.300 4z",
  essence: "M6 3h8a1 1 0 0 1 1 1v7h1a2 2 0 0 1 2 2v3.500a1 1 0 0 0 2 0V9l-3-3 1.200-1.200L21.500 8v8.500a2.800 2.800 0 0 1-5.500 0V13h-1v8H5V4a1 1 0 0 1 1-1zm1 2.500V10h6V5.500z",
  parking: "M7 3h6.500a5.500 5.500 0 0 1 0 11H10.500v7H7zm3.500 3v5h2.700a2.500 2.500 0 0 0 0-5z",
  sac: "M12 2a4 4 0 0 1 4 4v1h4l-1 14H5L4 7h4V6a4 4 0 0 1 4-4zm0 2a2 2 0 0 0-2 2v1h4V6a2 2 0 0 0-2-2zM8 9.500V12h2V9.500zm6 0V12h2V9.500z",
  panier: "M2 3h3.200l.8 3h15l-2 9H7.700L5 5H2zM8.500 17a2 2 0 1 0 0 4 2 2 0 0 0 0-4zm8 0a2 2 0 1 0 0 4 2 2 0 0 0 0-4z",
  cintre: "M12 3a3 3 0 0 1 1.200 5.700L22 15.500a2 2 0 0 1-1.200 3.500H3.200A2 2 0 0 1 2 15.500l8.800-6.600V7.200A1 1 0 1 0 11 5a1 1 0 0 0-1 1H8a4 4 0 0 1 4-3zm0 8l-7.500 6h15z",
  pain: "M7 5c5-2.500 12-2 14 1s-.5 6-2 6.500V19H5v-6.500C2.500 12 2 7.500 7 5zm1.500 4L10 13h2l-1.500-4zm4.500 0l1.500 4h2L15 9z",
  ciseaux: "M7 3l5 7.500L17 3l2 1-5.300 9 1.500 2.300a3.500 3.500 0 1 1-1.800 1.100L12 14.200l-1.400 2.200a3.500 3.500 0 1 1-1.800-1.100L10.300 13 5 4zM7.500 17a1.500 1.500 0 1 0 0 3 1.500 1.500 0 0 0 0-3zm9 0a1.500 1.500 0 1 0 0 3 1.500 1.500 0 0 0 0-3z",
  couverts: "M6 2h1.500v6H9V2h1.500v7a3 3 0 0 1-1.700 2.700V22H6.500V11.700A3 3 0 0 1 4.500 9V2zm10 0c2.500 1 3.500 4 3.500 7.500 0 2.500-.7 4-2 4.500v8h-2.500V2z",
  tasse: "M4 6h13v2h1.500a3.500 3.500 0 0 1 0 7H17a5 5 0 0 1-5 4H9a5 5 0 0 1-5-5zm13 4v3h1.500a1.500 1.500 0 0 0 0-3zM4 20.500h13V22H4zM8 2h1.500v2.500H8zm4 0h1.500v2.500H12z",
  verre: "M4 3h16l-6.800 9v7H17v2H7v-2h3.800v-7zm3.800 2.500l1.500 2h5.400l1.500-2z",
  croix: "M9 3h6v6h6v6h-6v6H9v-6H3V9h6z",
  lettre: "M3 5h18v14H3zm3 2.500l6 5 6-5zM5.500 9.500v7h13v-7L12 15z",
  monnaie: "M12 2.500a9.500 9.500 0 1 0 0 19 9.500 9.500 0 0 0 0-19zM15.500 7l-1 1.800A3.300 3.300 0 0 0 10.300 10H14v1.600H9.800v1H14v1.600h-3.700a3.300 3.300 0 0 0 4.200 1.200l1 1.800A5.400 5.400 0 0 1 8 14.200H6.500v-1.600h1.200v-1H6.500V10H8a5.400 5.400 0 0 1 7.500-3z",
  wc: "M7 2.500a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM4.500 7.500h5V14H8.700v7.500H5.300V14h-.8zM17 2.500a2 2 0 1 0 0 4 2 2 0 0 0 0-4zm-1.800 5h3.600l2 7.500H19v6.500h-4V15h-1.800z",
  goutte: "M12 2c4 5.500 7 8.800 7 12.500a7 7 0 1 1-14 0C5 10.800 8 7.500 12 2zm-3.500 12.500A3.700 3.700 0 0 0 12 18.500V17a2.200 2.200 0 0 1-2-2.500z",
  bouclier: "M12 2l8 3v6.500c0 5-3.500 8.500-8 10.500-4.500-2-8-5.500-8-10.500V5zm0 5l-1.300 2.800-3 .3 2.300 2-.7 3L12 13.600l2.700 1.500-.7-3 2.300-2-3-.3z",
  lit: "M2 5h2.500v8H11V8h7a4 4 0 0 1 4 4v7h-2.500v-3h-15v3H2zm5.500 3a2 2 0 1 0 0 4 2 2 0 0 0 0-4z",
  colonnes: "M12 2l10 5v2H2V7zM4 10.500h3V18H4zm6.500 0h3V18h-3zm6.500 0h3V18h-3zM2 19.500h20V22H2z",
  livre: "M3 4c3.500-1 6.500-.5 8.200 1v15C9.500 18.500 6.500 18 3 19zm18 0c-3.500-1-6.500-.5-8.200 1v15c1.700-1.500 4.700-2 8.200-1z",
  etoile: "M12 2l3 6.500 7 .8-5.200 4.800 1.400 7L12 17.600 5.800 21.100l1.400-7L2 9.300l7-.8z",
  film: "M3 4h18v16H3zm2 2v2h2V6zm0 5v2h2v-2zm0 5v2h2v-2zM17 6v2h2V6zm0 5v2h2v-2zm0 5v2h2v-2zM9 8.500v7l6-3.500z",
  ecole: "M12 3l11 5.500-11 5.500L4 10v6H2V9zm6.500 9.300V17c-3 3-10 3-13 0v-4.700l6.500 3.200z",
  ballon: "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 5.500l4 3-1.500 4.700h-5L8 10.500z",
  arbre: "M12 2c4 0 6.500 2.800 6 6 2.500 1.500 2.500 6-1.500 7H13.500v7h-3v-7H7.500C3.500 14 3.500 9.500 6 8c-.5-3.200 2-6 6-6z",
};

interface Proprietes {
  class?: string;
  subclass?: string;
  name?: string;
}

const PAR_CLASSE = new Map(FAMILLES.flatMap((famille) => famille.genres.map((genre) => [genre.classe, { famille, genre }] as const)));
const trouver = ({ class: classe, subclass }: Proprietes) => PAR_CLASSE.get(`${classe}/${subclass}`) ?? PAR_CLASSE.get(classe ?? "") ?? null;

export const familleDe = (p: Proprietes): Famille | null => trouver(p)?.famille ?? null;
export const genreDe = (p: Proprietes): string => trouver(p)?.genre.nom ?? "Lieu";
export const nomRepere = (p: Proprietes): string => p.name || genreDe(p);
export const imageDe = (famille: Famille, genre: Genre): string => `repere-${famille.cle}-${genre.glyphe}`;

const condition = ({ classe }: Genre): ExpressionSpecification => {
  const [c, s] = classe.split("/");
  return s ? ["all", ["==", ["get", "class"], c], ["==", ["get", "subclass"], s]] : ["==", ["get", "class"], c];
};

/** Quels lieux dessiner. « discrets » : seulement les grands repères tant qu'on n'est pas tout près. */
export function filtreReperes(choix: Pick<Valeurs, CleFamille>, densite: Valeurs["densite"]): FilterSpecification {
  const garder = (grands: boolean) =>
    FAMILLES.filter((f) => choix[f.cle]).flatMap((f) => f.genres.filter((genre) => !grands || genre.grand).map(condition));
  const [grands, tous] = [garder(true), garder(false)];
  const seuil = densite === "tout" ? 16 : 18;
  return ["step", ["zoom"], ["any", ...grands], seuil, ["any", ...tous]] as unknown as FilterSpecification;
}

/** L'image de chaque lieu, d'après son genre. */
export const EXPRESSION_IMAGE = ["case", ...FAMILLES.flatMap((f) => f.genres.flatMap((genre) => [condition(genre), imageDe(f, genre)])), ""] as unknown as ExpressionSpecification;
