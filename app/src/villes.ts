// Les villes proposées, chacune avec son paquet de données. Une seule à la fois, celle des réglages.
import type { LonLat } from "./paquet";
import { DEFAUTS, Reglages, type Valeurs } from "./reglages";

export interface VilleProposee {
  /** S'écrit après « de » : « les caméras de… ». */
  nom: string;
  court: string;
  /** Sous-dossier du paquet, vide pour la première ville : son adresse n'a pas changé. */
  dossier: string;
  centre: LonLat;
  /** Latitude où les mètres sont justes. */
  latitude: number;
}

export const VILLES: Record<Valeurs["ville"], VilleProposee> = {
  grenoble: { nom: "Grenoble et Saint-Martin-d'Hères", court: "Grenoble · SMH", dossier: "", centre: [5.7276, 45.1906], latitude: 45.18 },
  lyon: { nom: "Lyon et Villeurbanne", court: "Lyon · Villeurbanne", dossier: "lyon", centre: [4.835, 45.76], latitude: 45.76 },
  montelimar: { nom: "Montélimar", court: "Montélimar", dossier: "montelimar", centre: [4.7499, 44.5565], latitude: 44.5565 },
};

function choisie(): Valeurs["ville"] {
  try {
    return new Reglages().lire("ville");
  } catch {
    // Pas de mémoire du tout, comme dans les tests.
    return DEFAUTS.ville;
  }
}

/** Fixée au lancement : changer de ville recharge la page, donc rien ne se mélange. */
export const VILLE = VILLES[choisie()];
