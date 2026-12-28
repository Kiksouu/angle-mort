// Recherche de rues et de places dans le paquet : aucun serveur ne sait où l'on va.
import type { LonLat, Paquet } from "./paquet";
import { type NomVille, VILLES, villeProche } from "./villes";

export interface Lieu {
  nom: string;
  point: LonLat;
  ville: NomVille;
}

const mots = (texte: string): string[] =>
  texte.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);

/** D'abord les rues de la ville regardée : beaucoup de noms existent dans les trois. */
export function chercher(lieux: Paquet["lieux"], texte: string, regardee: NomVille, max = 6): Lieu[] {
  const cherches = mots(texte);
  if (cherches.join("").length < 2) return [];
  return lieux
    .map(([nom, lon, lat]): Lieu => ({ nom, point: [lon, lat], ville: villeProche([lon, lat]) }))
    .filter(({ nom, ville }) => {
      const presents = mots(nom);
      const possibles = [...presents, ...mots(VILLES[ville].court)];
      // Le nom de la ville précise une rue, il ne suffit pas à la trouver.
      return cherches.some((c) => presents.some((m) => m.startsWith(c))) && cherches.every((c) => possibles.some((m) => m.startsWith(c)));
    })
    .sort((x, y) => Number(y.ville === regardee) - Number(x.ville === regardee) || x.nom.length - y.nom.length || x.nom.localeCompare(y.nom, "fr"))
    .slice(0, max);
}
