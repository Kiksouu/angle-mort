import { expect, test } from "vitest";
import { chargerPaquet, type Paquet, reunir } from "./paquet";
import { petitPaquet } from "./petit-paquet";

const FICHIERS: Record<string, (p: Paquet) => unknown> = {
  "dernier.json": (p) => p.manifest,
  "v1/cameras.geojson": (p) => p.cameras,
  "v1/zones.geojson": (p) => p.zones,
  "v1/reseau.json": (p) => p.reseau,
  "v1/non_couvertes.geojson": (p) => p.nonCouvertes,
  "v1/lieux.json": (p) => p.lieux,
  "v1/contour.geojson": (p) => p.contour,
};

const servir = (p: Paquet, absent = ""): typeof fetch => async (url) => {
  const nom = String(url).replace("/paquet/", "");
  return nom in FICHIERS && nom !== absent
    ? new Response(JSON.stringify(FICHIERS[nom](p)))
    : new Response("", { status: 404 });
};

test("lit la version annoncée par dernier.json", async () => {
  const p = await chargerPaquet("/paquet", { lire: servir(petitPaquet()) });
  expect(p).toEqual(petitPaquet());
});

test.each<[string, typeof fetch, string]>([
  ["réseau coupé", () => Promise.reject(new TypeError("coupé")), "reseau"],
  ["fichier absent", servir(petitPaquet(), "v1/zones.geojson"), "reseau"],
  ["ville pas encore publiée", servir(petitPaquet(), "dernier.json"), "absent"],
  ["page HTML à la place du JSON", async () => new Response("<html>"), "reseau"],
  ["format inconnu", servir(petitPaquet({ format: 99 })), "format"],
  ["aucune caméra", servir(petitPaquet({ cameras: [] })), "incomplet"],
])("%s", async (_, lire, raison) => {
  await expect(chargerPaquet("/paquet", { lire })).rejects.toMatchObject({ raison });
});

const ampute = (change: (p: Paquet) => void) => {
  const p = petitPaquet();
  change(p);
  return servir(p);
};

test.each<[string, typeof fetch]>([
  ["des zones manquent", ampute((p) => { p.manifest.zones = 1480; })],
  ["des caméras manquent", ampute((p) => { p.manifest.cameras = 1480; })],
  ["des rues manquent", ampute((p) => { p.reseau.troncons.pop(); })],
  ["aucun espace libre", ampute((p) => { p.nonCouvertes.features = []; })],
  ["aucun contour", ampute((p) => { p.contour.features = []; })],
])("paquet refusé : %s", async (_, lire) => {
  await expect(chargerPaquet("/paquet", { lire })).rejects.toMatchObject({ raison: "incomplet" });
});

test("un téléchargement qui n'avance plus finit en panne, pas en attente sans fin", async () => {
  const bon = servir(petitPaquet());
  const muet = () => new Response(new ReadableStream({ start: (c) => c.enqueue(new TextEncoder().encode("{")) }));
  const lire: typeof fetch = async (url, o) => (String(url).endsWith("zones.geojson") ? muet() : bon(url, o));
  await expect(chargerPaquet("/paquet", { lire, silenceMs: 30 })).rejects.toMatchObject({ raison: "reseau" });
  const jamais: typeof fetch = () => new Promise(() => {});
  await expect(chargerPaquet("/paquet", { lire: jamais, silenceMs: 30 })).rejects.toMatchObject({ raison: "reseau" });
});

test("annonce la progression jusqu'à 100 %", async () => {
  const p = petitPaquet();
  p.manifest.octets = Object.entries(FICHIERS).filter(([nom]) => nom !== "dernier.json")
    .reduce((s, [, f]) => s + new TextEncoder().encode(JSON.stringify(f(p))).length, 0);
  const parts: number[] = [];
  await chargerPaquet("/paquet", { lire: servir(p), surProgres: (x) => parts.push(x) });
  expect(parts).toEqual([...parts].sort((x, y) => x - y));
  expect(parts.at(-1)).toBeCloseTo(1);
});

test("plusieurs villes réunies : tout s'additionne, chaque source est citée une fois, la date est la plus ancienne", () => {
  const [ici, ailleurs] = [petitPaquet(), petitPaquet({ cameras: ["c2", "c3"] })];
  Object.assign(ailleurs.manifest, { construit_le: "2026-12-20T03:00:00+00:00", attribution: "© contributeurs OpenStreetMap, ODbL · photos Mapillary, CC BY-SA" });
  const p = reunir([ici, ailleurs]);
  expect(p.cameras.features.map((f) => f.properties.id)).toEqual(["c1", "c2", "c3"]);
  expect(p.reseau.troncons).toHaveLength(8);
  expect(p.manifest).toMatchObject({ cameras: 3, zones: 2, troncons: 8, construit_le: "2026-12-20T03:00:00+00:00", attribution: ailleurs.manifest.attribution });
  expect(reunir([ici])).toBe(ici);
});
