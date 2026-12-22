// Les encres de la carte, de jour et de nuit. L'interface a les siennes dans style.css.
import type { Valeurs } from "./reglages";

export interface Encre {
  /** Fond des étiquettes, et texte par-dessus. */
  papier: string;
  nuit: string;
  /** Trajet, position : ce qui parle de toi. */
  bleu: string;
  /** Partie filmée d'un trajet. */
  violet: string;
  /** Tout ce qui filme. */
  zone: string;
  /** Trois niveaux qui ne doivent jamais se confondre : le sol, la rue, le bâtiment. */
  sol: string;
  rue: string;
  rueTrait: string;
  batiment: string;
  batimentTrait: string;
  /** Grands axes. */
  axe: string;
  axeTrait: string;
  chemin: string;
  parc: string;
  eau: string;
  eauTrame: string;
  rail: string;
  /** Volumes : bas, puis haut. */
  volumeBas: string;
  volumeHaut: string;
  voile: string;
}

export const JOUR: Omit<Encre, "zone"> = {
  papier: "#FFFFFF", nuit: "#1C1B33", bleu: "#0067A6", violet: "#6B3FA0",
  sol: "#ECE7D8", rue: "#FFFFFF", rueTrait: "#C9C2AC",
  batiment: "#9FB9D6", batimentTrait: "#53789F",
  axe: "#FFE08A", axeTrait: "#CFA436", chemin: "#A89F86",
  parc: "#C4DFB4", eau: "#BFE0F2", eauTrame: "#4FA3D1", rail: "#4A4960",
  volumeBas: "#B4C9E0", volumeHaut: "#7C9EC4", voile: "#1C1B33",
};

export const NUIT: Omit<Encre, "zone"> = {
  papier: "#0E0D1E", nuit: "#F3F2EC", bleu: "#4DB5FF", violet: "#C49BFF",
  sol: "#201F3D", rue: "#0E0D1E", rueTrait: "#3A3963",
  batiment: "#4F5596", batimentTrait: "#8F97E0",
  axe: "#5A4A17", axeTrait: "#93792A", chemin: "#6F6C97",
  parc: "#1F4438", eau: "#12314E", eauTrame: "#2F78AD", rail: "#A9A7C9",
  volumeBas: "#454B88", volumeHaut: "#7D86D6", voile: "#000000",
};

/** Autres villes possibles : seules les encres du sol, des bâtiments et des rues changent. */
const PALETTES: Record<Valeurs["palette"], { jour: Partial<Encre>; nuit: Partial<Encre> }> = {
  riso: { jour: {}, nuit: {} },
  kraft: {
    jour: { sol: "#E3CFA9", rue: "#FFFAEE", rueTrait: "#BFA477", batiment: "#C39A68", batimentTrait: "#7F5A30", volumeBas: "#D3AF80", volumeHaut: "#A97C4A", parc: "#BFD09A" },
    nuit: { sol: "#2B2118", rue: "#140E09", rueTrait: "#4B3A29", batiment: "#75563A", batimentTrait: "#C39A6C", volumeBas: "#6B4E34", volumeHaut: "#AF875C", papier: "#140E09" },
  },
  plan: {
    jour: { sol: "#CFE4F5", rue: "#FFFFFF", rueTrait: "#8DB9DD", batiment: "#6FA3D2", batimentTrait: "#1F5D96", volumeBas: "#8DB9E0", volumeHaut: "#4C86BC", parc: "#C5E5D2" },
    nuit: { sol: "#0C2C52", rue: "#041A35", rueTrait: "#235488", batiment: "#2F6CAB", batimentTrait: "#7FBAF2", volumeBas: "#2C64A0", volumeHaut: "#66A3DF", papier: "#041A35" },
  },
};

const ZONES: Record<Valeurs["encre"], { jour: string; nuit: string }> = {
  rose: { jour: "#FF2FA5", nuit: "#FF48B0" },
  orange: { jour: "#F25C05", nuit: "#FF8A3D" },
  vert: { jour: "#00965E", nuit: "#2EE59D" },
};

export function encreDe(sombre: boolean, couleur: Valeurs["encre"], palette: Valeurs["palette"] = "riso"): Encre {
  const moment = sombre ? "nuit" : "jour";
  return { ...(sombre ? NUIT : JOUR), ...PALETTES[palette][moment], zone: ZONES[couleur][moment] };
}

/** Contraste WCAG entre deux couleurs « #RRGGBB ». */
export function contraste(a: string, b: string): number {
  const lumiere = (c: string) => {
    const [r, v, u] = [1, 3, 5].map((i) => {
      const x = parseInt(c.slice(i, i + 2), 16) / 255;
      return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * v + 0.0722 * u;
  };
  const [x, y] = [lumiere(a), lumiere(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}
