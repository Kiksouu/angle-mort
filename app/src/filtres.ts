// Ce que l'utilisateur choisit de voir de ce qui filme. Ça ne change que l'affichage : le témoin et les
// trajets comptent toujours toutes les caméras.
import type { FilterSpecification } from "maplibre-gl";
import type { Zone } from "./paquet";
import type { Valeurs } from "./reglages";

export type Choix = Pick<Valeurs, "points" | "champs" | "prudentes" | "interieures">;
export const CLES_CAMERAS = ["points", "champs", "prudentes", "interieures"] as const;

export interface Couche {
  visible: boolean;
  filtre: FilterSpecification | null;
}

/** Vrai si une partie de ce qui filme n'est pas dessinée : l'écran doit alors le rappeler. */
export const masquees = (choix: Choix): boolean => CLES_CAMERAS.some((cle) => !choix[cle]);

export function couches(choix: Choix, seule: string | null, interieures: string[]): { points: Couche; champs: Couche } {
  // Isoler une caméra passe avant les filtres : on a demandé à la voir.
  if (seule !== null) {
    const elle: Couche = { visible: true, filtre: ["==", ["get", "id"], seule] };
    return { points: elle, champs: elle };
  }
  const dehors = choix.interieures ? [] : [["!", ["in", ["get", "id"], ["literal", interieures]]]];
  const sures = choix.prudentes ? [] : [["!=", ["get", "confiance"], "prudente"]];
  const tous = (conditions: unknown[]) => (conditions.length ? (["all", ...conditions] as FilterSpecification) : null);
  return { points: { visible: choix.points, filtre: tous(dehors) }, champs: { visible: choix.champs, filtre: tous([...dehors, ...sures]) } };
}

/** Le même tri que `couches`, pour les zones que l'on fond avant de les donner à la carte. */
export function zoneVue(choix: Choix, interieures: string[]): (zone: Pick<Zone, "id" | "confiance">) => boolean {
  const dedans = new Set(choix.interieures ? [] : interieures);
  return ({ id, confiance }) => !dedans.has(id) && (choix.prudentes || confiance !== "prudente");
}
