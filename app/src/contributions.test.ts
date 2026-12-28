import { expect, test } from "vitest";
import { type Contributions, deLaVille, fusionner } from "./contributions";
import { distance } from "./geo";
import { calculer } from "./itineraire";
import type { LonLat } from "./paquet";
import { a, petitPaquet, rectangle } from "./petit-paquet";
import { plusProcheLibre } from "./placer";
import { preparer } from "./ville";
import { lireBatiments } from "./vision";

const RIEN: Contributions = { ajouts: [], statuts: {}, corrections: [] };
const DEFAUTS = { angle_deg: { fixe: 70 }, portee_m: { fixe: 35, dome: 30, rotative: 40, panoramique: 20, inconnu: 30 }, marge_prudente_m: 10 };
const coder = (anneau: LonLat[]) => {
  const points = anneau.map(([x, y]) => [Math.round((x - 5.6) * 1e6), Math.round((y - 45.1) * 1e6)]);
  return points.flatMap(([x, y], i) => (i ? [x - points[i - 1][0], y - points[i - 1][1]] : [x, y]));
};
const batiments = (...murs: [number, number, number, number][]) =>
  lireBatiments({ defauts: DEFAUTS, origine: [5.6, 45.1], emprises: murs.map((m) => rectangle(...m).geometry.coordinates.map((r) => coder(r as LonLat[]))) });
const ajout = (x: number, y: number, plus = {}) => {
  const [lon, lat] = a(x, y);
  return { id: "com-1", lon, lat, type: "dome" as const, direction: null, support: "mur", statut: "a_confirmer", ...plus };
};
const ville = (c: Partial<Contributions>, murs = batiments()) => preparer(fusionner(petitPaquet(), { ...RIEN, ...c }, () => murs));

test("sans contribution, le paquet public est rendu tel quel", () => {
  const p = petitPaquet();
  expect(fusionner(p, RIEN, () => batiments())).toBe(p);
});

test("une caméra ajoutée filme aussitôt, et le trajet le sait", () => {
  const avant = calculer(ville({}), a(0, 0), a(100, 0), 1);
  expect(avant.filmeM).toBe(0);
  const v = ville({ ajouts: [ajout(50, 62)] });
  expect(v.zones.en(a(50, 50))).toEqual(["com-1"]);
  expect(v.fiches.get("com-1")).toMatchObject({ camera: { source: "communaute", support: "mur" }, zone: { confiance: "prudente", portee_m: 40 } });
  expect(calculer(v, a(0, 0), a(100, 0), 1).filmeM).toBeGreaterThan(50);
});

test("les ajouts des autres villes n'entrent pas dans la carte", () => {
  const ici = ajout(50, 62);
  const lyon = { ...ici, id: "com-2", lon: 4.835, lat: 45.76 };
  expect(deLaVille({ ...RIEN, ajouts: [ici, lyon] }, ville({})).ajouts).toEqual([ici]);
});

test("le paquet public n'est jamais modifié", () => {
  const p = petitPaquet();
  fusionner(p, { ...RIEN, ajouts: [ajout(50, 62)], statuts: { c1: "masquee" } }, () => batiments());
  expect(p).toEqual(petitPaquet());
});

test("un mur coupe la vue de la caméra ajoutée", () => {
  const v = ville({ ajouts: [ajout(50, 100)] }, batiments([30, 110, 70, 115]));
  expect(v.zones.en(a(50, 108))).toEqual(["com-1"]);
  expect(v.zones.en(a(50, 118))).toEqual([]);
  expect(v.zones.en(a(50, 80))).toEqual(["com-1"]);
});

test("posée sur une façade, elle voit la rue", () => {
  const v = ville({ ajouts: [ajout(50, 200.5, { type: "fixe", direction: 0 })] }, batiments([40, 180, 60, 201]));
  expect(v.zones.en(a(50, 215))).toEqual(["com-1"]);
  expect(v.zones.en(a(50, 190))).toEqual([]);
  expect(v.fiches.get("com-1")!.zone).toMatchObject({ confiance: "type_et_direction", angle_deg: 70, portee_m: 35 });
});

test("une direction face à un mur est tenue pour fausse", () => {
  const v = ville({ ajouts: [ajout(50, 200, { type: "fixe", direction: 0 })] }, batiments([20, 202, 80, 220]));
  expect(v.fiches.get("com-1")!.zone).toMatchObject({ confiance: "prudente" });
  expect(v.zones.en(a(50, 180))).toEqual(["com-1"]);
});

test("masquée ou retirée, une caméra ne filme plus et disparaît", () => {
  for (const statut of ["masquee", "retiree"]) {
    const v = ville({ statuts: { c1: statut } });
    expect(v.fiches.size).toBe(0);
    expect(calculer(v, a(0, 0), a(100, 0), 0)).toMatchObject({ longueurM: 100, filmeM: 0 });
  }
  expect(ville({ ajouts: [ajout(50, 62, { statut: "masquee" })] }).fiches.has("com-1")).toBe(false);
});

test("vérifiée, elle le dit et filme toujours", () => {
  const v = ville({ statuts: { c1: "verifiee" } });
  expect(v.fiches.get("c1")!.camera.statut).toBe("verifiee");
  expect(v.zones.en(a(50, 0))).toEqual(["c1"]);
});

test("les corrections s'appliquent dans l'ordre, champ par champ", () => {
  const vide = { type: null, direction: null, direction_inconnue: false, lon: null, lat: null, support: null };
  const [lon, lat] = a(50, 300);
  const v = ville({ corrections: [
    { camera: "c1", ...vide, direction: 90 }, { camera: "c1", ...vide, direction: 0 }, { camera: "c1", ...vide, lon, lat }, { camera: "disparue", ...vide, direction: 5 },
  ] });
  const f = v.fiches.get("c1")!;
  expect(f.camera).toMatchObject({ direction: 0, type: "fixe", support: "mur" });
  expect(distance(f.point, a(50, 300))).toBeLessThan(0.1);
  expect(v.zones.en(a(50, 0))).toEqual([]);
  expect(v.zones.en(a(50, 320))).toEqual(["c1"]);
});

test("« Hors champ » sort de la zone d'une caméra ajoutée en pleine place", () => {
  const p = petitPaquet();
  p.nonCouvertes.features = [rectangle(-150, 100, 250, 500)];
  const v = preparer(fusionner(p, { ...RIEN, ajouts: [ajout(50, 300)] }, () => batiments()));
  const r = plusProcheLibre(v, a(50, 300))!;
  expect(v.zones.en(r.point)).toEqual([]);
  expect(r.distanceM).toBeGreaterThan(40);
  expect(r.distanceM).toBeLessThan(46);
});

test("sans les bâtiments, la vue n'est pas coupée : plus grand, donc prudent", () => {
  const v = preparer(fusionner(petitPaquet(), { ...RIEN, ajouts: [ajout(50, 100)] }, () => undefined));
  expect(v.zones.en(a(50, 130))).toEqual(["com-1"]);
});

test("une direction reconnue fausse rend la zone prudente", () => {
  const v = ville({ corrections: [{ camera: "c1", type: null, direction: null, direction_inconnue: true, lon: null, lat: null, support: null }] });
  expect(v.fiches.get("c1")).toMatchObject({ camera: { direction: null }, zone: { confiance: "prudente", portee_m: 45 } });
});
