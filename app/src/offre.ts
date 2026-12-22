// Deux éditions depuis le même code. « libre » (site, iPhone, APK) : ni encart, ni achat, tout est ouvert.
// « play » : un encart sponsor local, et un achat unique qui l'enlève. Aucune régie, aucun traceur :
// l'encart est dans l'app, et rien n'est contacté avant qu'on le touche.
import annonces from "./annonces.json";

export const EDITION: "libre" | "play" = import.meta.env.VITE_EDITION === "play" ? "play" : "libre";
const PRODUIT = "pro";
const CLE = "angle-mort-pro";

export interface Annonce {
  id: string;
  /** La loi impose de nommer qui paie l'encart. */
  annonceur: string;
  titre: string;
  texte: string;
  bouton: string;
  lien: string;
  /** Jours de début et de fin, inclus. */
  du: string;
  au: string;
}

export const ANNONCES: Annonce[] = annonces;

export function annonceDuJour(liste: Annonce[], maintenant: Date): Annonce | null {
  const jour = maintenant.toISOString().slice(0, 10);
  const actives = liste.filter((a) => a.du <= jour && jour <= a.au);
  return actives.length ? actives[Math.floor(maintenant.getTime() / 86_400_000) % actives.length] : null;
}

export interface Boutique {
  prix(): Promise<string | null>;
  /** Faux si l'utilisateur renonce. */
  acheter(): Promise<boolean>;
  possede(): Promise<boolean>;
}

interface Achat {
  productIdentifier: string;
  purchaseState?: string;
}
interface AchatsNatifs {
  getProduct(o: object): Promise<{ product: { priceString: string } }>;
  purchaseProduct(o: object): Promise<Achat>;
  getPurchases(o: object): Promise<{ purchases: Achat[] }>;
  restorePurchases(): Promise<void>;
}

/** Google Play, par l'extension @capgo/native-purchases. null hors de l'app Android. */
export function boutiqueNative(fenetre: { Capacitor?: { isNativePlatform(): boolean; Plugins: object } }): Boutique | null {
  const natif = fenetre.Capacitor?.isNativePlatform() ? (fenetre.Capacitor.Plugins as { NativePurchases?: AchatsNatifs }).NativePurchases : undefined;
  if (!natif) return null;
  // « 1 » : payé. Un paiement en attente ne débloque rien.
  const payee = (a: Achat) => a.productIdentifier === PRODUIT && (a.purchaseState ?? "1") === "1";
  return {
    prix: () => natif.getProduct({ productIdentifier: PRODUIT, productType: "inapp" }).then((r) => r.product.priceString, () => null),
    acheter: () => natif.purchaseProduct({ productIdentifier: PRODUIT, productType: "inapp", quantity: 1 }).then(payee, () => false),
    possede: async () => {
      await natif.restorePurchases();
      return (await natif.getPurchases({ productType: "inapp" })).purchases.some(payee);
    },
  };
}

/** Vrai quand tout est ouvert : toujours dans l'édition libre, après l'achat dans l'édition Play. */
export class Pro {
  constructor(private memoire: Pick<Storage, "getItem" | "setItem">, private edition: typeof EDITION = EDITION) {}

  get actif(): boolean {
    if (this.edition === "libre") return true;
    try {
      return this.memoire.getItem(CLE) === "oui";
    } catch {
      return false;
    }
  }

  retenir(paye: boolean): void {
    try {
      this.memoire.setItem(CLE, paye ? "oui" : "non");
    } catch {
      // Sans mémoire, Google Play le redira au prochain lancement.
    }
  }
}
