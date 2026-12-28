import { expect, test } from "vitest";
import { chercher } from "./recherche";

const L: [string, number, number][] = [
  ["Avenue de la Victoire", 5.7, 45.1], ["Rue Félix Poulat", 5.72, 45.19], ["Rue Vicat", 5.73, 45.18],
  ["Quai de l'Isère", 5.74, 45.2],
];
const noms = (t: string) => chercher(L, t, "grenoble").map((r) => r.nom);

test.each(["felix poulat", "Félix-Poulat", "RUE FELIX", "poulat  fé"])("« %s »", (t) => {
  expect(noms(t)).toEqual(["Rue Félix Poulat"]);
});
test("apostrophe droite, courbe ou absente", () => {
  for (const t of ["l'isere", "l’isère", "quai isere"]) expect(noms(t)).toEqual(["Quai de l'Isère"]);
});
test("le nom le plus court d'abord", () => expect(noms("vic")).toEqual(["Rue Vicat", "Avenue de la Victoire"]));
test("une lettre ne suffit pas", () => expect(noms(" v ")).toEqual([]));
test("rend la position et limite le nombre", () => {
  expect(chercher(L, "vicat", "grenoble")).toEqual([{ nom: "Rue Vicat", point: [5.73, 45.18], ville: "grenoble" }]);
  expect(chercher(L, "rue", "grenoble", 1)).toHaveLength(1);
});

test("le même nom dans trois villes : celle qu'on regarde d'abord, ou celle qu'on nomme", () => {
  const partout: typeof L = [["Rue de la République", 4.75, 44.558], ["Rue de la République", 4.836, 45.763], ["Rue de la République", 5.728, 45.19]];
  const villes = (t: string) => chercher(partout, t, "lyon").map((r) => r.ville);
  expect(villes("republique")[0]).toBe("lyon");
  expect(villes("republique")).toHaveLength(3);
  expect(villes("republique montelimar")).toEqual(["montelimar"]);
  expect(villes("lyon")).toEqual([]);
});
