import { expect, test } from "vitest";
import { a, petitPaquet, rectangle } from "./petit-paquet";
import { IndexZones, morceauxFilmes, zonesTraversees } from "./zones";

const zones = petitPaquet().zones;
const index = new IndexZones(zones);

test("dit quelles zones couvrent un point", () => {
  expect(index.en(a(50, 0))).toEqual(["c1"]);
  expect(index.en(a(50, 8))).toEqual([]);
});

test("avec une marge, compte aussi une zone toute proche", () => {
  expect(index.en(a(50, 7), 3)).toEqual(["c1"]);
  expect(index.en(a(50, 9), 3)).toEqual([]);
});

test("un trou n'est pas dans la zone, et une zone en plusieurs morceaux compte partout", () => {
  const trouee = rectangle(0, 0, 100, 100, { id: "t" });
  trouee.geometry.coordinates.push(rectangle(40, 40, 60, 60).geometry.coordinates[0]);
  const double = {
    type: "Feature", properties: { id: "d" },
    geometry: { type: "MultiPolygon", coordinates: [rectangle(200, 0, 210, 10), rectangle(300, 0, 310, 10)].map((r) => r.geometry.coordinates) },
  };
  const i = new IndexZones({ type: "FeatureCollection", features: [trouee, double] } as unknown as typeof zones);
  expect(i.en(a(50, 50))).toEqual([]);
  expect(i.en(a(20, 20))).toEqual(["t"]);
  expect([i.en(a(205, 5)), i.en(a(305, 5)), i.en(a(250, 5))]).toEqual([["d"], ["d"], []]);
});

test("isole les morceaux filmés d'un trajet et les caméras croisées", () => {
  const trace = [a(50, 40), a(50, -40)];
  const [morceau, ...reste] = morceauxFilmes(index, trace);
  expect(reste).toEqual([]);
  expect(Math.abs(morceau[0][1] - a(0, 5)[1]) * 111_132).toBeLessThan(2.1);
  expect(zonesTraversees(index, trace)).toEqual(["c1"]);
  expect(zonesTraversees(index, [a(50, 40), a(50, 10)])).toEqual([]);
});
