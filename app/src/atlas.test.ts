import { expect, test } from "vitest";
import { Atlas } from "./atlas";
import { ErreurPaquet } from "./paquet";
import { petitPaquet } from "./petit-paquet";

test("une ville ne se télécharge qu'une fois, même demandée deux fois de suite", async () => {
  const lues: string[] = [];
  const atlas = new Atlas(async (base) => (lues.push(base), petitPaquet()));
  const [a, b] = await Promise.all([atlas.charger("lyon"), atlas.charger("lyon")]);
  expect(a).toBe(b);
  await atlas.charger("grenoble");
  expect(lues.map((l) => l.replace(/.*paquet/, ""))).toEqual(["/lyon", ""]);
});

test("après un échec, la demande suivante réessaie", async () => {
  let essais = 0;
  const atlas = new Atlas(async () => {
    if (!essais++) throw new ErreurPaquet("reseau");
    return petitPaquet();
  });
  await expect(atlas.charger("lyon")).rejects.toMatchObject({ raison: "reseau" });
  expect(await atlas.charger("lyon")).toEqual(petitPaquet());
});
