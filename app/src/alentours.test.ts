import { expect, test } from "vitest";
import { cap, camerasAutour, etatIci, ruesVues } from "./alentours";
import { a, petitPaquet } from "./petit-paquet";
import { preparer } from "./ville";

const ville = preparer(petitPaquet());

test("les caméras proches, de la plus proche à la plus loin, avec ce qu'elles voient de moi", () => {
  const p = petitPaquet({ cameras: ["c1", "c2"] });
  p.cameras.features[1].geometry.coordinates = a(50, 40);
  const l = camerasAutour(preparer(p), a(50, 0), 100);
  expect(l.map((x) => x.fiche.camera.id)).toEqual(["c1", "c2"]);
  expect(l.map((x) => x.teVoit)).toEqual([true, false]);
  expect(l[0].distanceM).toBeCloseTo(5, 0);
  expect(camerasAutour(preparer(p), a(50, 0), 20)).toHaveLength(1);
});

test("le cap se lit comme sur une boussole", () => {
  expect(cap(a(0, 0), a(0, 10))).toBeCloseTo(0);
  expect(cap(a(0, 0), a(10, 0))).toBeCloseTo(90, 0);
  expect(cap(a(0, 0), a(-10, 0))).toBeCloseTo(270, 0);
});

test("filmé, peut-être, rien de connu, ou hors de la zone relevée", () => {
  expect(etatIci(ville, a(50, 0), 5)).toBe("filme");
  expect(etatIci(ville, a(50, 12), 5)).toBe("libre");
  expect(etatIci(ville, a(50, 12), 20)).toBe("peut-etre");
  expect(etatIci(ville, [4.8357, 45.764], 5)).toBe("dehors");
});

test("les rues que voit une caméra, de la plus couverte à la moins couverte", () => {
  const fiche = ville.fiches.get("c1")!;
  const rues = ruesVues(ville, fiche, [
    { nom: "Rue Vicat", trace: [a(-50, 0), a(150, 0)] },
    { nom: "Place Grenette", trace: [a(60, -40), a(60, 40)] },
    { nom: "Rue Vicat", trace: [a(-50, 0), a(150, 0)] },
    { nom: "Rue Loin", trace: [a(0, 300), a(100, 300)] },
    { nom: "", trace: [a(0, 0), a(100, 0)] },
  ]);
  expect(rues).toEqual(["Rue Vicat", "Place Grenette"]);
});
