// Les villes proposées, chacune avec son paquet de données. La carte réunit celles que les filtres gardent.
import type { LonLat } from "./paquet";
import type { Valeurs } from "./reglages";

export type NomVille = Valeurs["ville"];

export interface VilleProposee {
  court: string;
  /** Sous-dossier du paquet, vide pour la première ville : son adresse n'a pas changé. */
  dossier: string;
  centre: LonLat;
  /** Latitude où les mètres sont justes. */
  latitude: number;
}

export const VILLES: Record<NomVille, VilleProposee> = {
  grenoble: { court: "Grenoble · SMH", dossier: "", centre: [5.7276, 45.1906], latitude: 45.18 },
  lyon: { court: "Lyon · Villeurbanne", dossier: "lyon", centre: [4.835, 45.76], latitude: 45.76 },
  montelimar: { court: "Montélimar", dossier: "montelimar", centre: [4.7499, 44.5565], latitude: 44.5565 },
};
export const NOMS_VILLES = Object.keys(VILLES) as NomVille[];

/** Celles que les filtres gardent, la dernière regardée en tête. */
export function choisies(reglages: Pick<Valeurs, "ville" | NomVille>): NomVille[] {
  const gardees = NOMS_VILLES.filter((nom) => reglages[nom]);
  return gardees.sort((a, b) => Number(b === reglages.ville) - Number(a === reglages.ville));
}

/** À vol d'oiseau en degrés : ces villes sont à plus de 80 km les unes des autres. */
export function villeProche([lon, lat]: LonLat): NomVille {
  const ecart = (nom: NomVille) => Math.hypot(VILLES[nom].centre[0] - lon, VILLES[nom].centre[1] - lat);
  return NOMS_VILLES.reduce((a, b) => (ecart(b) < ecart(a) ? b : a));
}
