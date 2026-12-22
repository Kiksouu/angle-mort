import { featureFilter } from "@maplibre/maplibre-gl-style-spec";
import { expect, test } from "vitest";
import type { Zone } from "./paquet";
import { type Choix, couches, masquees, zoneVue } from "./filtres";

const TOUT: Choix = { points: true, champs: true, prudentes: true, interieures: true };
const passe = (filtre: unknown, properties: object) =>
  filtre === null || featureFilter(filtre as never).filter({ zoom: 17 } as never, { type: 3, properties } as never);
const zone = (id: string, confiance: Zone["confiance"] = "type_et_direction") => ({ id, confiance });
const INTERIEURES = ["dedans"];

test("par défaut tout se voit, et rien n'est signalé comme masqué", () => {
  const c = couches(TOUT, null, INTERIEURES);
  expect([c.points.visible, c.champs.visible]).toEqual([true, true]);
  expect(passe(c.champs.filtre, zone("a", "prudente")) && passe(c.points.filtre, { id: "dedans" })).toBe(true);
  expect(masquees(TOUT)).toBe(false);
});

test("masquer les zones prudentes laisse les zones sûres et tous les points", () => {
  const c = couches({ ...TOUT, prudentes: false }, null, INTERIEURES);
  expect(passe(c.champs.filtre, zone("a", "prudente"))).toBe(false);
  expect(passe(c.champs.filtre, zone("a"))).toBe(true);
  expect(passe(c.points.filtre, { id: "a" })).toBe(true);
});

test("masquer les caméras peut-être à l'intérieur enlève leur point et leur zone", () => {
  const c = couches({ ...TOUT, interieures: false }, null, INTERIEURES);
  for (const id of ["dedans", "dehors"]) {
    expect(passe(c.points.filtre, { id }), id).toBe(id === "dehors");
    expect(passe(c.champs.filtre, zone(id)), id).toBe(id === "dehors");
  }
});

test("points et zones se masquent séparément", () => {
  expect(couches({ ...TOUT, points: false }, null, []).points.visible).toBe(false);
  expect(couches({ ...TOUT, points: false }, null, []).champs.visible).toBe(true);
  expect(couches({ ...TOUT, champs: false }, null, []).champs.visible).toBe(false);
});

test("une caméra isolée se voit toujours, quels que soient les filtres", () => {
  const c = couches({ points: false, champs: false, prudentes: false, interieures: false }, "dedans", INTERIEURES);
  expect([c.points.visible, c.champs.visible]).toEqual([true, true]);
  expect(passe(c.champs.filtre, zone("dedans", "prudente"))).toBe(true);
  expect(passe(c.champs.filtre, zone("autre"))).toBe(false);
});

test("dès qu'une partie de ce qui filme est cachée, l'app doit le dire", () => {
  for (const cle of ["points", "champs", "prudentes", "interieures"] as const) expect(masquees({ ...TOUT, [cle]: false }), cle).toBe(true);
});

test("les zones fondues suivent exactement les mêmes filtres que les autres", () => {
  for (const prudentes of [true, false]) for (const interieures of [true, false]) {
    const choix = { ...TOUT, prudentes, interieures };
    const vue = zoneVue(choix, INTERIEURES);
    for (const z of [zone("dedans"), zone("a"), zone("a", "prudente"), zone("dedans", "prudente"), zone("a", "modele")])
      expect(vue(z), JSON.stringify([choix, z])).toBe(passe(couches(choix, null, INTERIEURES).champs.filtre, z));
  }
});
