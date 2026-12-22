import type { StyleSpecification } from "maplibre-gl";
import { describe, expect, test } from "vitest";
import { styleRiso } from "./carte-style";
import { contraste, encreDe } from "./encres";
import liberty from "./liberty.json";

const style = styleRiso(liberty as StyleSpecification, encreDe(false, "rose"));
const ids = style.layers.map((l) => l.id);
const peinture = (id: string) => JSON.stringify(style.layers.find((l) => l.id === id)!.paint);

const CAS = (["riso", "kraft", "plan"] as const).flatMap((p) => [[p, "jour"], [p, "nuit"]] as const);
describe.each(CAS)("%s, de %s", (palette, moment) => {
  const sombre = moment === "nuit";
  const e = encreDe(sombre, "rose", palette);
  test("on ne confond pas une rue et un bâtiment", () => {
    expect(contraste(e.rue, e.batiment)).toBeGreaterThan(1.9);
    expect(contraste(e.rue, e.batimentTrait)).toBeGreaterThan(3);
    expect(contraste(e.sol, e.batiment)).toBeGreaterThan(1.5);
    expect(contraste(e.rue, e.volumeHaut)).toBeGreaterThan(2.5);
  });
  test("ce qui filme ressort de la rue, dans chaque couleur au choix", () => {
    for (const c of ["rose", "orange", "vert"] as const) expect(contraste(encreDe(sombre, c, palette).zone, e.rue), c).toBeGreaterThan(3);
  });
  test("les noms de rue se lisent partout", () => {
    for (const fond of [e.rue, e.sol, e.parc, e.eau, e.axe]) expect(contraste(e.nuit, fond)).toBeGreaterThan(4.5);
    expect(contraste(e.nuit, e.papier)).toBeGreaterThan(12);
  });
  test("le trajet et sa partie filmée se distinguent de la rue", () => {
    expect(contraste(e.bleu, e.rue)).toBeGreaterThan(4.5);
    expect(contraste(e.violet, e.rue)).toBeGreaterThan(4.5);
  });
});

test("les places piétonnes sont peintes comme des rues", () => {
  expect(peinture("road_area_pattern")).toBe(`{"fill-color":"${encreDe(false, "rose").rue}"}`);
});

test("les lieux d'origine laissent la place aux repères de l'app", () => {
  expect(ids.filter((id) => /^poi_|natural_earth/.test(id))).toEqual([]);
  expect(ids).toContain("highway-name-minor");
});

test("les bâtiments restent visibles à tous les zooms en 2D", () => {
  expect(style.layers.find((l) => l.id === "building")).not.toHaveProperty("maxzoom");
});

test("aucune requête ailleurs que chez OpenFreeMap", () => {
  const { layers: _, ...sources } = style;
  const hotes = [...JSON.stringify(sources).matchAll(/https?:\/\/([^/"]+)/g)].map((m) => m[1]);
  expect(hotes.length).toBeGreaterThan(0);
  expect(new Set(hotes)).toEqual(new Set(["tiles.openfreemap.org"]));
});

test("le style d'origine n'est pas modifié", () => {
  expect((liberty as StyleSpecification).layers.some((l) => l.id === "natural_earth")).toBe(true);
});
