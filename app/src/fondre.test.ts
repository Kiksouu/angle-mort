import type { Feature, MultiPolygon } from "geojson";
import { expect, test } from "vitest";
import { fondre } from "./fondre";
import { distance } from "./geo";
import type { LonLat, Paquet, Zone } from "./paquet";
import { a, rectangle } from "./petit-paquet";
import { dansPolygone } from "./zones";

type Zones = Paquet["zones"]["features"];
const zone = (x1: number, y1: number, x2: number, y2: number, confiance: Zone["confiance"] = "type_et_direction", id = "z") =>
  rectangle(x1, y1, x2, y2, { id, confiance, angle_deg: 70, portee_m: 35 }) as unknown as Zones[number];
const part = (f: Feature<MultiPolygon>[], confiance: string) => f.find((z) => z.properties!.confiance === confiance);
const dans = (f: Feature<MultiPolygon> | undefined, p: LonLat) => !!f && f.geometry.coordinates.some((poly) => dansPolygone(p, poly as never));

test("vingt zones au même endroit n'en font qu'une, avec un seul contour", () => {
  const f = fondre(Array.from({ length: 20 }, (_, i) => zone(i, 0, 40 + i, 30)));
  expect(part(f, "type_et_direction")!.geometry.coordinates).toHaveLength(1);
  const contour = part(f, "contour")!.geometry.coordinates;
  expect(contour).toHaveLength(1);
  expect(contour[0]).toHaveLength(1);
  for (const x of [1, 30, 58]) expect(dans(part(f, "contour"), a(x, 15)), `${x} m`).toBe(true);
  expect(dans(part(f, "contour"), a(61, 15))).toBe(false);
});

test("deux zones éloignées restent deux zones", () => {
  expect(part(fondre([zone(0, 0, 10, 10), zone(50, 0, 60, 10)]), "contour")!.geometry.coordinates).toHaveLength(2);
});

test("là où une caméra est sûre et une autre prudente, seul le plus sûr est dessiné", () => {
  const f = fondre([zone(0, 0, 40, 20), zone(20, 0, 80, 20, "prudente"), zone(60, 0, 100, 20, "modele")]);
  const lues = (x: number) => ["type_et_direction", "modele", "prudente"].filter((c) => dans(part(f, c), a(x, 10)));
  expect([10, 30, 50, 70, 90].map(lues)).toEqual([["type_et_direction"], ["type_et_direction"], ["prudente"], ["modele"], ["modele"]]);
  expect(part(f, "contour")!.geometry.coordinates).toHaveLength(1);
});

test("un coin que personne ne filme, au milieu des autres, reste un trou", () => {
  const f = part(fondre([zone(0, 0, 90, 20), zone(0, 60, 90, 80), zone(0, 0, 20, 80), zone(70, 0, 90, 80)]), "contour")!;
  expect(f.geometry.coordinates[0]).toHaveLength(2);
  expect(dans(f, a(45, 40))).toBe(false);
});

test("le sens de dessin d'une zone ne change rien", () => {
  const inverse = zone(20, 0, 60, 20);
  (inverse.geometry.coordinates as LonLat[][])[0]!.reverse();
  expect(dans(part(fondre([zone(0, 0, 40, 20), inverse]), "contour"), a(30, 10))).toBe(true);
});

test("les bords ne bougent pas de plus de 5 cm", () => {
  const coin = part(fondre([zone(0, 0, 10, 10)]), "contour")!.geometry.coordinates[0]![0]![0]! as unknown as LonLat;
  expect(Math.min(...[a(0, 0), a(10, 0), a(10, 10), a(0, 10)].map((p) => distance(p, coin)))).toBeLessThan(0.05);
});

test("aucune zone, rien à dessiner", () => expect(fondre([])).toEqual([]));
