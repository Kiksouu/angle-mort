import { expect, test } from "vitest";
import { distance, versLonLat, versXY } from "./geo";
import { adressePaquet } from "./paquet";
import { DEFAUTS } from "./reglages";
import { choisies, NOMS_VILLES, villeProche, VILLES } from "./villes";

test("chaque ville a son paquet, et Grenoble garde l'adresse d'avant", () => {
  expect(Object.values(VILLES).map((v) => adressePaquet(v, "/paquet"))).toEqual(["/paquet", "/paquet/lyon", "/paquet/montelimar"]);
});

test("toutes les villes d'origine, la dernière regardée en tête", () => {
  expect(choisies(DEFAUTS)).toEqual(["grenoble", "lyon", "montelimar"]);
  expect(choisies({ ...DEFAUTS, ville: "montelimar" })).toEqual(["montelimar", "grenoble", "lyon"]);
  expect(choisies({ ...DEFAUTS, lyon: false, ville: "lyon" })).toEqual(["grenoble", "montelimar"]);
});

test.each([["grenoble", 78.46], ["lyon", 77.67], ["montelimar", 79.33]] as const)("%s : un mètre y vaut un mètre", (nom, kmParDegre) => {
  const [lon, lat] = VILLES[nom].centre;
  expect(distance([lon, lat], [lon + 0.01, lat]) / 10).toBeCloseTo(kmParDegre, 1);
  const [x, y] = versXY([lon, lat]);
  expect(versLonLat([x, y])[0]).toBeCloseTo(lon, 9);
  expect(villeProche([lon + 0.05, lat - 0.05])).toBe(nom);
});

test("une ville garde la même échelle d'un bout à l'autre", () => {
  for (const nom of NOMS_VILLES) {
    const [lon, lat] = VILLES[nom].centre;
    const m = (l: number) => distance([lon, l], [lon + 0.01, l]);
    expect(m(lat - 0.2)).toBe(m(lat + 0.2));
  }
});
