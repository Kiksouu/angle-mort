import { expect, test } from "vitest";
import { distance } from "./geo";
import type { Paquet } from "./paquet";
import { a, petitPaquet, rectangle } from "./petit-paquet";
import { dansLaVille, preparer } from "./ville";
import { plusProcheLibre } from "./placer";

const FILME = a(50, 0);
const avec = (change: (p: Paquet) => void) => {
  const p = petitPaquet();
  change(p);
  return preparer(p);
};
const ville = preparer(petitPaquet());

test("déjà hors champ : on reste sur place", () => {
  expect(plusProcheLibre(ville, a(50, 25))).toMatchObject({ distanceM: 0, point: a(50, 25) });
});

test("trop près d'une zone filmée, on s'en écarte", () => {
  expect(plusProcheLibre(ville, a(50, 6))!.distanceM).toBeGreaterThan(1);
});

test("le point rendu est libre, loin du bord, et le plus proche possible", () => {
  const r = plusProcheLibre(ville, FILME)!;
  expect(ville.zones.en(r.point, 2.9)).toEqual([]);
  expect(r.distanceM).toBeCloseTo(8, 0);
  expect(distance(FILME, r.point)).toBeCloseTo(r.distanceM, 0);
});

test("ne tombe pas dans un trou de l'espace libre", () => {
  const v = avec((p) => p.nonCouvertes.features[0].geometry.coordinates.push(rectangle(40, 5.5, 60, 15).geometry.coordinates[0]));
  const { point } = plusProcheLibre(v, FILME)!;
  const [x, y] = [(point[0] - a(0, 0)[0]) / (a(1, 0)[0] - a(0, 0)[0]), (point[1] - a(0, 0)[1]) * 111_132];
  expect(x > 40 && x < 60 && y > 5.5 && y < 15).toBe(false);
});

test("hors de la ville : aucune réponse plutôt qu'une fausse", () => {
  expect(dansLaVille(ville, [4.8357, 45.764])).toBe(false);
  expect(plusProcheLibre(ville, [4.8357, 45.764])).toBeNull();
});

test("la confiance suit ce qu'on sait des caméras proches", () => {
  expect(plusProcheLibre(ville, FILME)!.confiance).toBe("haute");
  const prudente = avec((p) => { p.zones.features[0].properties.confiance = "prudente"; });
  expect(plusProcheLibre(prudente, FILME)!.confiance).toBe("basse");
});

test("une implantation déclarée proche baisse la confiance", () => {
  const v = avec((p) => {
    const f = structuredClone(p.cameras.features[0]);
    Object.assign(f.properties, { id: "raa-1", source: "raa", confiance_position: "site" });
    p.cameras.features.push(f);
  });
  expect(plusProcheLibre(v, FILME)).toMatchObject({ confiance: "moyenne", declaree: true });
});

test("avec un GPS imprécis, une zone à portée d'erreur empêche d'affirmer « hors champ »", () => {
  expect(plusProcheLibre(ville, a(50, 20), 5)).toMatchObject({ distanceM: 0, incertain: false });
  expect(plusProcheLibre(ville, a(50, 20), 20)).toMatchObject({ distanceM: 0, incertain: true });
});

test("juste au-delà du contour relevé, aucune réponse même près d'une rue", () => {
  const v = avec((p) => { p.contour.features = [rectangle(-10, -10, 110, 110)]; });
  expect(plusProcheLibre(v, a(50, -30))).toBeNull();
  expect(plusProcheLibre(v, a(50, 25))).not.toBeNull();
});
