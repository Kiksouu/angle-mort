// Les réglages de l'utilisateur, gardés sur le téléphone seulement.

export interface Valeurs {
  /** La dernière regardée : la carte s'y ouvre au lancement. */
  ville: "grenoble" | "lyon" | "montelimar";
  /** Villes affichées. Une ville masquée n'est ni chargée ni comptée. */
  grenoble: boolean;
  lyon: boolean;
  montelimar: boolean;
  theme: "auto" | "clair" | "sombre";
  /** Couleurs de la ville. */
  palette: "riso" | "kraft" | "plan";
  /** Couleur de ce qui filme : le rose se confond pour certains daltoniens. */
  encre: "rose" | "orange" | "vert";
  zones: "contours" | "douces" | "normales" | "fortes";
  /** Filtres de la carte : les points des caméras, leurs zones, et deux familles de zones incertaines. */
  points: boolean;
  champs: boolean;
  /** Une seule teinte et un seul contour là où plusieurs caméras se croisent. */
  fondues: boolean;
  prudentes: boolean;
  interieures: boolean;
  noms: boolean;
  relief: boolean;
  transports: boolean;
  commerces: boolean;
  restos: boolean;
  services: boolean;
  culture: boolean;
  /** « discrets » : les transports et les grands lieux seulement, avant de zoomer. */
  densite: "discrets" | "tout";
  isoler: boolean;
  rayon: 50 | 100 | 200;
  viseur: boolean;
  vibrer: boolean;
  ecran: boolean;
  discretion: number;
  gaucher: boolean;
  grand: boolean;
}

export const DEFAUTS: Valeurs = {
  ville: "grenoble", grenoble: true, lyon: true, montelimar: true, theme: "auto", palette: "riso", encre: "rose", zones: "normales", relief: false,
  points: true, champs: true, fondues: true, prudentes: true, interieures: true, noms: true,
  transports: true, commerces: true, restos: true, services: true, culture: true, densite: "tout",
  isoler: false, rayon: 100, viseur: true, vibrer: false, ecran: false, discretion: 50, gaucher: false, grand: false,
};

const CHOIX: Partial<Record<keyof Valeurs, readonly unknown[]>> = {
  ville: ["grenoble", "lyon", "montelimar"],
  theme: ["auto", "clair", "sombre"],
  palette: ["riso", "kraft", "plan"],
  encre: ["rose", "orange", "vert"],
  zones: ["contours", "douces", "normales", "fortes"],
  densite: ["discrets", "tout"],
  rayon: [50, 100, 200],
};
const CLE = "angle-mort-reglages";
const CLES = Object.keys(DEFAUTS) as (keyof Valeurs)[];

function valable(cle: keyof Valeurs, v: unknown): boolean {
  if (cle === "discretion") return typeof v === "number" && v >= 0 && v <= 100;
  return CHOIX[cle]?.includes(v) ?? typeof v === "boolean";
}

export class Reglages {
  private valeurs: Valeurs;
  private ecouteurs: ((cle: keyof Valeurs) => void)[] = [];

  constructor(private memoire: Pick<Storage, "getItem" | "setItem"> = localStorage) {
    let lues: Record<string, unknown> = {};
    try {
      lues = JSON.parse(memoire.getItem(CLE) ?? "{}");
    } catch {
      // Mémoire interdite ou abîmée : on repart des réglages d'origine.
    }
    const bonnes = CLES.filter((cle) => valable(cle, lues[cle])).map((cle) => [cle, lues[cle]]);
    this.valeurs = { ...DEFAUTS, ...Object.fromEntries(bonnes) };
  }

  lire<C extends keyof Valeurs>(cle: C): Valeurs[C] {
    return this.valeurs[cle];
  }

  tout(): Valeurs {
    return { ...this.valeurs };
  }

  regler<C extends keyof Valeurs>(cle: C, valeur: Valeurs[C]): void {
    if (this.valeurs[cle] === valeur) return;
    this.valeurs[cle] = valeur;
    try {
      this.memoire.setItem(CLE, JSON.stringify(this.valeurs));
    } catch {
      // Navigation privée ou mémoire pleine : le réglage vaut jusqu'à la fermeture.
    }
    for (const prevenir of this.ecouteurs) prevenir(cle);
  }

  /** Sauf la ville regardée : on remet l'app à neuf, on ne déménage pas. */
  remettre(): void {
    for (const cle of CLES) if (cle !== "ville") this.regler(cle, DEFAUTS[cle] as never);
  }

  surChangement(prevenir: (cle: keyof Valeurs) => void): void {
    this.ecouteurs.push(prevenir);
  }
}
