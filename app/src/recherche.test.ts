import { expect, test } from "vitest";
import { chercher } from "./recherche";

const L: [string, number, number][] = [
  ["Avenue de la Victoire", 5.7, 45.1], ["Rue Félix Poulat", 5.72, 45.19], ["Rue Vicat", 5.73, 45.18],
  ["Quai de l'Isère", 5.74, 45.2],
];
const noms = (t: string) => chercher(L, t).map((r) => r.nom);

test.each(["felix poulat", "Félix-Poulat", "RUE FELIX", "poulat  fé"])("« %s »", (t) => {
  expect(noms(t)).toEqual(["Rue Félix Poulat"]);
});
test("apostrophe droite, courbe ou absente", () => {
  for (const t of ["l'isere", "l’isère", "quai isere"]) expect(noms(t)).toEqual(["Quai de l'Isère"]);
});
test("le nom le plus court d'abord", () => expect(noms("vic")).toEqual(["Rue Vicat", "Avenue de la Victoire"]));
test("une lettre ne suffit pas", () => expect(noms(" v ")).toEqual([]));
test("rend la position et limite le nombre", () => {
  expect(chercher(L, "vicat")).toEqual([{ nom: "Rue Vicat", point: [5.73, 45.18] }]);
  expect(chercher(L, "rue", 1)).toHaveLength(1);
});
