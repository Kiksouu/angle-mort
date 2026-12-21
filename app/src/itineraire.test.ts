import { expect, test } from "vitest";
import { distance } from "./geo";
import { calculer } from "./itineraire";
import { a, petitPaquet, rectangle } from "./petit-paquet";
import { preparer } from "./ville";

const g = preparer(petitPaquet());
const A = a(0, 0);
const B = a(100, 0);
const aller = (discretion: number) => calculer(g, A, B, discretion);

test("rapide prend la rue directe", () => {
  const t = aller(0);
  expect([t.longueurM, t.filmeM, t.minutes]).toEqual([100, 100, 2]);
});

test("discret prend le détour", () => {
  const t = aller(1);
  expect([t.longueurM, t.filmeM]).toEqual([160, 0]);
});

test("plus discret n'est jamais plus filmé", () => {
  const filmes = [0, 0.05, 0.1, 0.25, 0.5, 0.75, 1].map((d) => aller(d).filmeM);
  expect(filmes).toEqual([...filmes].sort((x, y) => y - x));
  expect(new Set(filmes).size).toBe(2);
});

test("départ au milieu d'une rue compte la moitié", () => {
  const t = calculer(g, a(50, 0), B, 0);
  expect(t.longueurM).toBeCloseTo(50, 0);
  expect(t.filmeM).toBeCloseTo(50, 0);
});

test("deux points de la même rue, dans les deux sens", () => {
  for (const [de, vers] of [[a(20, 0), a(60, 0)], [a(60, 0), a(20, 0)]] as const) {
    const t = calculer(g, de, vers, 0);
    expect(t.longueurM).toBeCloseTo(40, 0);
    expect(distance(t.trace[0], de)).toBeLessThan(1);
    expect(distance(t.trace.at(-1)!, vers)).toBeLessThan(1);
  }
});

test("le tracé va du départ à l'arrivée sans saut", () => {
  const { trace } = aller(1);
  expect(distance(trace[0], A)).toBeLessThan(1);
  expect(distance(trace.at(-1)!, B)).toBeLessThan(1);
  const longueur = trace.slice(1).reduce((s, p, i) => s + distance(trace[i], p), 0);
  expect(longueur).toBeCloseTo(160, 0);
});

test.each([
  ["depart", a(0, 5000), B],
  ["arrivee", A, a(0, 5000)],
  ["identiques", A, a(0.3, 0)],
  ["sans_chemin", A, a(10, 400)],
] as const)("%s", (raison, de, vers) => {
  expect(() => calculer(g, de, vers, 0)).toThrowError(expect.objectContaining({ raison }));
});

test("le trajet part du vrai point et va jusqu'au vrai point, hors rue compris", () => {
  const t = calculer(g, a(10, -30), a(90, 40), 0);
  expect(distance(t.trace[0], a(10, -30))).toBeLessThan(0.1);
  expect(distance(t.trace.at(-1)!, a(90, 40))).toBeLessThan(0.1);
  const longueur = t.trace.slice(1).reduce((s, p, i) => s + distance(t.trace[i], p), 0);
  expect(t.longueurM).toBeCloseTo(longueur, 0);
  expect(t.approches).toHaveLength(2);
});

test("les mètres filmés hors rue comptent aussi", () => {
  // De 30 m au sud jusqu'à la rue : les 5 derniers mètres sont dans la zone.
  const t = calculer(g, a(50, -30), a(50, 0), 0);
  expect(t.longueurM).toBeCloseTo(30, 0);
  expect(t.filmeM).toBeGreaterThan(3);
  expect(t.filmeM).toBeLessThan(8);
});

test("deux points éloignés de part et d'autre d'une rue ne sont pas « déjà là »", () => {
  const t = calculer(g, a(50, -40), a(50, 40), 0);
  expect(t.longueurM).toBeGreaterThan(70);
});

test("un départ hors de la zone relevée est refusé, même près d'une rue", () => {
  const p = petitPaquet();
  p.contour.features = p.contour.features.map(() => rectangle(-10, -10, 300, 600));
  expect(() => calculer(preparer(p), a(0, -40), B, 0)).toThrowError(expect.objectContaining({ raison: "depart" }));
});
