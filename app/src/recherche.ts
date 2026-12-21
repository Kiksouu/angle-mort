// Recherche de rues et de places dans le paquet : aucun serveur ne sait où l'on va.
import type { LonLat, Paquet } from "./paquet";

export interface Lieu {
  nom: string;
  point: LonLat;
}

const mots = (texte: string): string[] =>
  texte.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);

export function chercher(lieux: Paquet["lieux"], texte: string, max = 6): Lieu[] {
  const cherches = mots(texte);
  if (cherches.join("").length < 2) return [];
  return lieux
    .filter(([nom]) => {
      const presents = mots(nom);
      return cherches.every((c) => presents.some((m) => m.startsWith(c)));
    })
    .sort((x, y) => x[0].length - y[0].length || x[0].localeCompare(y[0], "fr"))
    .slice(0, max)
    .map(([nom, lon, lat]) => ({ nom, point: [lon, lat] }));
}
