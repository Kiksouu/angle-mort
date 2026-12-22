import { expect, test } from "vitest";
import { type Annonce, annonceDuJour, boutiqueNative } from "./offre";

const a = (id: string, du: string, au: string): Annonce => ({ id, annonceur: "Café Test", titre: "t", texte: "x", bouton: "Voir", lien: "https://exemple.fr", du, au });
const LISTE = [a("vieille", "2026-01-01", "2026-06-30"), a("une", "2026-12-01", "2026-12-31"), a("deux", "2026-12-01", "2027-01-31")];

test("seulement les encarts du moment, chacun son tour selon le jour", () => {
  const le = (jour: string) => annonceDuJour(LISTE, new Date(`${jour}T10:00:00Z`))?.id;
  expect(new Set([le("2026-12-22"), le("2026-12-23")])).toEqual(new Set(["une", "deux"]));
  expect(le("2027-01-15")).toBe("deux");
  expect(le("2028-01-01")).toBeUndefined();
  expect(annonceDuJour([], new Date())).toBeNull();
});

test("hors de l'app Android, il n'y a pas de boutique", () => {
  expect(boutiqueNative({})).toBeNull();
});

test("un achat, une annulation et une restauration", async () => {
  let suite: "ok" | "annule" = "annule";
  const NativePurchases = {
    getProduct: async () => ({ product: { priceString: "3,99 €" } }),
    purchaseProduct: async () => { if (suite === "annule") throw new Error("cancelled"); return { productIdentifier: "pro", purchaseState: "1", isAcknowledged: true }; },
    getPurchases: async () => ({ purchases: suite === "ok" ? [{ productIdentifier: "pro", purchaseState: "1" }] : [{ productIdentifier: "autre", purchaseState: "1" }] }),
    restorePurchases: async () => {},
  };
  const b = boutiqueNative({ Capacitor: { isNativePlatform: () => true, Plugins: { NativePurchases } } })!;
  expect(await b.prix()).toBe("3,99 €");
  expect(await b.acheter()).toBe(false);
  expect(await b.possede()).toBe(false);
  suite = "ok";
  expect(await b.acheter()).toBe(true);
  expect(await b.possede()).toBe(true);
});
