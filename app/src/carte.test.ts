import type { StyleSpecification } from "maplibre-gl";
import { expect, test } from "vitest";
import { type Encre, styleRiso } from "./carte-style";
import liberty from "./liberty.json";

const encre: Encre = {
  papier: "#f0f0f0", nuit: "#111111", bleu: "#0000ff", bleuClair: "#8888ff", rose: "#ff00ff",
  violet: "#800080", batiment: "#dddddd", batimentTrait: "#cccccc", batiment3d: "#eeeeee",
};
const style = styleRiso(liberty as StyleSpecification, encre);
const ids = style.layers.map((l) => l.id);

test("la carte ne parle que de rues et de caméras", () => {
  expect(ids.filter((id) => /^poi_r|road_area_pattern|natural_earth/.test(id))).toEqual([]);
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
