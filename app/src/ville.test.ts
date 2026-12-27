import { expect, test } from "vitest";
import type { Camera } from "./paquet";
import { petitPaquet } from "./petit-paquet";
import { compterCameras, preparer } from "./ville";

test("le compteur additionne les caméras autorisées, et une pour chaque caméra sans nombre", () => {
  const p = petitPaquet({ cameras: ["ancienne", "relevee", "site", "imprecis"] });
  const nombres: Partial<Camera>[] = [{}, { nombre: 1 }, { nombre: 9, deja_relevees: 2 }, { nombre: null }];
  p.cameras.features.forEach((f, i) => Object.assign(f.properties, nombres[i]));
  expect(compterCameras(preparer(p).fiches.values())).toBe(10);
});
