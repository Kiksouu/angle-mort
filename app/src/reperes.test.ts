import { expect, test } from "vitest";
import { FAMILLES, familleDe, filtreReperes, GLYPHES, nomRepere } from "./reperes";

test("chaque genre de lieu a une seule famille et un dessin", () => {
  const genres = FAMILLES.flatMap((f) => f.genres.map((g) => g.classe));
  expect(new Set(genres).size).toBe(genres.length);
  for (const f of FAMILLES) for (const g of f.genres) expect(GLYPHES, g.classe).toHaveProperty(g.glyphe);
});

test("le rose reste réservé aux caméras", () => {
  for (const f of FAMILLES) {
    const [r, v, b] = [1, 3, 5].map((i) => parseInt(f.couleur.slice(i, i + 2), 16));
    expect(r > 180 && b > 120 && v < 120, f.nom).toBe(false);
  }
});

test("un tram, une boulangerie et un café se reconnaissent, une poubelle non", () => {
  expect(familleDe({ class: "railway", subclass: "tram_stop" })?.cle).toBe("transports");
  expect(familleDe({ class: "bakery" })?.cle).toBe("commerces");
  expect(familleDe({ class: "cafe" })?.cle).toBe("restos");
  expect(familleDe({ class: "waste_basket" })).toBeNull();
});

test("le filtre suit les familles choisies, et n'affiche rien quand tout est coupé", () => {
  const rien = { transports: false, commerces: false, restos: false, services: false, culture: false };
  expect(JSON.stringify(filtreReperes(rien, "tout"))).not.toMatch(/bakery|bus/);
  const f = JSON.stringify(filtreReperes({ ...rien, commerces: true }, "tout"));
  expect(f).toMatch(/bakery/);
  expect(f).not.toMatch(/cafe/);
});

test("un repère sans nom garde un nom de genre", () => {
  expect(nomRepere({ class: "bakery", name: "La Friandise" })).toBe("La Friandise");
  expect(nomRepere({ class: "bakery" })).toBe("Boulangerie");
  expect(nomRepere({ class: "railway", subclass: "tram_stop" })).toBe("Arrêt de tram");
});
