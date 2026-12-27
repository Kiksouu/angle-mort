import { afterEach, expect, test, vi } from "vitest";
import type { Valeurs } from "./reglages";

/** Relance l'app avec ce réglage : la ville est lue une fois, au chargement. */
async function lancer(ville?: string) {
  vi.resetModules();
  vi.stubGlobal("localStorage", { getItem: () => JSON.stringify({ ville }), setItem: () => {} });
  const [villes, paquet, geo, textes] = await Promise.all([import("./villes"), import("./paquet"), import("./geo"), import("./textes")]);
  return { ...villes, ...paquet, ...geo, textes };
}
afterEach(() => void vi.unstubAllGlobals());

test("chaque ville a son paquet, et Grenoble garde l'adresse d'avant", async () => {
  const { VILLES, adressePaquet } = await lancer();
  expect(Object.values(VILLES).map((v) => adressePaquet(v, "/paquet"))).toEqual(["/paquet", "/paquet/lyon", "/paquet/montelimar"]);
});

test.each<[string | undefined, Valeurs["ville"]]>([
  [undefined, "grenoble"], ["paris", "grenoble"], ["toString", "grenoble"], ["lyon", "lyon"], ["montelimar", "montelimar"],
])("réglage %s : ville %s", async (reglage, attendue) => {
  const { VILLE, VILLES, ADRESSE_PAQUET, adressePaquet, textes } = await lancer(reglage);
  expect(VILLE).toBe(VILLES[attendue]);
  expect(ADRESSE_PAQUET).toBe(adressePaquet(VILLE));
  expect(textes.HORS_VILLE).toBe(`Tu es en dehors de ${VILLE.nom}.`);
  expect(textes.REFUS.hors_ville).toContain(VILLE.nom);
});

test.each([["grenoble", 78.46], ["lyon", 77.67], ["montelimar", 79.33]])("%s : un mètre y vaut un mètre", async (ville, kmParDegre) => {
  const { VILLE, distance } = await lancer(ville);
  const [lon, lat] = VILLE.centre;
  expect(distance([lon, lat], [lon + 0.01, lat]) / 10).toBeCloseTo(kmParDegre, 1);
});
