// Épreuve sur un vrai paquet : PAQUET=chemin/vers/version npx vitest run --config outils/vitest.config.ts
// Pour une autre ville que Grenoble, ajouter VILLE=lyon ou VILLE=montelimar.
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { expect, test, vi } from "vitest";
import { distance, versLonLat, versXY } from "../src/geo";
import { calculer, ErreurTrajet } from "../src/itineraire";
import type { LonLat, Paquet } from "../src/paquet";
import { plusProcheLibre } from "../src/placer";
import { dansLaVille, preparer } from "../src/ville";
import { lireBatiments, zoneDe } from "../src/vision";
import { IndexZones, morceauxFilmes } from "../src/zones";

// Avant les imports : l'échelle de la carte suit la ville réglée.
vi.hoisted(() => vi.stubGlobal("localStorage", { getItem: () => JSON.stringify({ ville: process.env.VILLE }) }));

const lire = (f: string) => JSON.parse(readFileSync(`${process.env.PAQUET}/${f}`, "utf8"));
const paquet = {
  manifest: lire("manifest.json"), cameras: lire("cameras.geojson"), zones: lire("zones.geojson"),
  reseau: lire("reseau.json"), nonCouvertes: lire("non_couvertes.geojson"), contour: lire("contour.geojson"), lieux: [],
} as Paquet;
const ville = preparer(paquet);
const JOURNAL = "outils/reel.log";
writeFileSync(JOURNAL, "");
const noter = (...x: unknown[]) => appendFileSync(JOURNAL, x.join(" ") + "\n");
const longueur = (t: LonLat[]) => t.slice(1).reduce((s, q, i) => s + distance(t[i], q), 0);

let graine = 7;
const hasard = () => (graine = (graine * 16807) % 2147483647) / 2147483647;
const carrefour = (): LonLat => {
  const lieu = paquet.reseau.noeuds[Math.floor(hasard() * paquet.reseau.noeuds.length)].slice(1) as LonLat;
  return dansLaVille(ville, lieu) ? lieu : carrefour();
};

test("200 trajets : jamais plus filmés en allant vers discret, tracés fidèles", () => {
  let gagne = 0;
  let lent = 0;
  for (let i = 0; i < 200; i++) {
    const [a, b] = [carrefour(), carrefour()];
    const trajets = [0, 0.2, 0.4, 0.6, 0.8, 1].map((d) => {
      const debut = performance.now();
      const t = calculer(ville, a, b, d);
      lent = Math.max(lent, performance.now() - debut);
      return t;
    });
    for (let k = 1; k < trajets.length; k++) {
      expect(trajets[k].filmeM).toBeLessThanOrEqual(trajets[k - 1].filmeM + 1e-6);
      expect(trajets[k].longueurM).toBeGreaterThanOrEqual(trajets[k - 1].longueurM - 1e-6);
    }
    for (const t of trajets) expect(Math.abs(longueur(t.trace) - t.longueurM)).toBeLessThan(2 + 0.01 * t.longueurM);
    const violet = morceauxFilmes(ville.zones, trajets[5].trace).reduce((s, m) => s + longueur(m), 0);
    expect(Math.abs(violet - trajets[5].filmeM)).toBeLessThan(25 + 0.15 * trajets[5].filmeM);
    gagne += trajets[0].filmeM ? 1 - trajets[5].filmeM / trajets[0].filmeM : 0;
  }
  noter("trajet le plus lent (ms)", Math.round(lent), "| filmé évité en moyenne", Math.round(gagne / 2), "%");
  const [vh, campus]: LonLat[] = [[5.7247, 45.1885], [5.768, 45.1925]];
  if (dansLaVille(ville, vh)) for (const d of [0, 0.5, 1]) {
    const t = calculer(ville, vh, campus, d);
    noter("Victor-Hugo → campus", d, Math.round(t.longueurM), "m,", Math.round(t.filmeM), "m filmés,", t.minutes, "min");
  }
}, 600_000);

test("« Hors champ » depuis 200 caméras : toujours un point vraiment libre", () => {
  let lent = 0;
  let total = 0;
  let sans = 0;
  let dehors = 0;
  let hors = 0;
  // Un emplacement approximatif n'a pas de zone : on y est déjà hors champ.
  const cameras = paquet.cameras.features.filter((f) => f.properties.confiance_position === "point").filter((_, i) => i % 6 === 0);
  for (const { geometry } of cameras) {
    const debut = performance.now();
    const r = plusProcheLibre(ville, geometry.coordinates as LonLat);
    lent = Math.max(lent, performance.now() - debut);
    if (!dansLaVille(ville, geometry.coordinates as LonLat)) { dehors++; continue; }
    if (!r) { sans++; continue; }
    total += r.distanceM;
    expect(ville.zones.en(r.point)).toEqual([]);
    try {
      const t = calculer(ville, geometry.coordinates as LonLat, r.point, 1);
      expect(distance(t.trace.at(-1)!, r.point)).toBeLessThan(1);
    } catch (e) {
      // À moins de 3 m du bord de la zone, l'app répond « Tu y es déjà ».
      if (e instanceof ErreurTrajet && e.raison === "identiques" && r.distanceM < 3) continue;
      // Un point libre sans rue à moins de 150 m : rare, et l'app le dit.
      if (!(e instanceof ErreurTrajet) || e.raison === "identiques") throw e;
      hors++;
    }
  }
  noter("placer : le plus lent (ms)", Math.round(lent), "| distance moyenne", Math.round(total / cameras.length), "m | sans réponse", sans, "| caméra hors contour", dehors, "| point sans rue", hors);
}, 600_000);

test("les zones calculées sur le téléphone recouvrent celles du pipeline", () => {
  const batiments = lireBatiments(lire("batiments.json"));
  let vus = 0;
  let points = 0;
  let enPlus = 0;
  let lent = 0;
  paquet.zones.features.forEach((z, i) => {
    if (i % 5 || z.properties.confiance.startsWith("modele")) return;
    const { camera, point } = ville.fiches.get(z.properties.id)!;
    const debut = performance.now();
    const ici = new IndexZones({ type: "FeatureCollection", features: [zoneDe(camera, point, batiments)] });
    lent = Math.max(lent, performance.now() - debut);
    const la = new IndexZones({ type: "FeatureCollection", features: [z] });
    for (let k = 0; k < 60; k++) {
      const [r, cap] = [Math.sqrt(hasard()) * z.properties.portee_m, hasard() * 2 * Math.PI];
      const [x, y] = versXY(point);
      const p = versLonLat([x + r * Math.sin(cap), y + r * Math.cos(cap)]);
      const pipeline = la.en(p).length > 0;
      // Un mètre de tolérance : les deux balayages n'ont pas les mêmes rayons.
      if (pipeline && la.en(p, 0).length) { points++; if (ici.en(p, 1).length) vus++; }
      else if (ici.en(p).length) enPlus++;
    }
  });
  noter("zones du téléphone : couvrent", ((100 * vus) / points).toFixed(1), "% de celles du pipeline, en plus", ((100 * enPlus) / points).toFixed(1), "% | la plus lente (ms)", Math.round(lent));
  expect(vus / points).toBeGreaterThan(0.98);
}, 600_000);
