import { expect, test } from "vitest";
import * as t from "./textes";
import type { Camera, Zone } from "./paquet";

const camera = (c: Partial<Camera> = {}): Camera => ({
  id: "osm-node-1", source: "osm", type: "fixe", direction: 120, support: "mur", operateur: null,
  modele_id: null, statut: "a_confirmer", confiance_position: "point", exterieur_sur: true, ...c,
});
const zone = (z: Partial<Zone> = {}): Zone => ({ id: "osm-node-1", confiance: "type_et_direction", angle_deg: 70, portee_m: 35, ...z });

test("position", () => {
  expect(t.position({ etat: "refusee" })).toBe("Position refusée. Touche la carte pour choisir un point.");
  expect(t.position({ etat: "indisponible" })).toBe("Position introuvable. Touche la carte pour choisir un point.");
  expect(t.position({ etat: "ok", point: [5.7, 45.2], precisionM: 80 })).toBe("Position imprécise, à 80 m près.");
  expect(t.position({ etat: "ok", point: [5.7, 45.2], precisionM: 12 })).toBeNull();
});

test("un refus dit quoi faire, sans geste qui ne marche pas", () => {
  expect(t.positionIndisponible({ etat: "refusee" })).toMatch(/réglages/);
  expect(t.positionIndisponible({ etat: "refusee" })).not.toMatch(/Touche la carte/);
  expect(t.positionIndisponible({ etat: "indisponible" })).toMatch(/introuvable/);
});

test("hors de la ville, on ne prétend rien sur les caméras", () => {
  expect(t.HORS_VILLE).toBe("Tu es en dehors de Grenoble et Saint-Martin-d'Hères.");
  expect(t.HORS_VILLE).not.toMatch(/aucune/i);
});

test("hors champ", () => {
  const r = { point: [5.7, 45.2] as [number, number], distanceM: 17.4, confiance: "moyenne" as const, declaree: false, incertain: false };
  expect(t.horsChamp(r)).toEqual({
    titre: "Hors champ à 17 m", sous: "Aucune caméra connue ne voit ce point.", confiance: "Confiance moyenne",
    detail: "Une caméra privée non relevée reste possible.",
  });
  expect(t.horsChamp({ ...r, distanceM: 0 }).titre).toBe("Tu es hors champ");
  const doute = t.horsChamp({ ...r, distanceM: 0, incertain: true });
  expect(doute.titre).toBe("Une zone filmée est toute proche");
  expect(doute.sous).toMatch(/vérifie sur la carte/i);
  expect(t.horsChamp({ ...r, declaree: true }).detail).toMatch(/^Une caméra signalée/);
});

test("comparaison des trajets", () => {
  const trajet = (longueurM: number, filmeM: number, minutes: number) => ({ trace: [], approches: [], longueurM, filmeM, minutes });
  const rapide = trajet(4013, 1079, 54);
  expect(t.comparaison(trajet(4551, 113, 61), rapide)).toBe("966 m filmés de moins que le trajet rapide, pour 7 min de plus.");
  expect(t.comparaison(trajet(4013, 1000, 54), rapide)).toBe("79 m filmés de moins que le trajet rapide, sans perdre de temps.");
  expect(t.comparaison(rapide, rapide)).toBe("C'est aussi le trajet le plus rapide.");
});

test("fiche", () => {
  expect(t.origine(camera(), zone(), false)).toMatchObject({ titre: "Zone calculée" });
  expect(t.origine(camera(), zone(), false).texte).toMatch(/120°.*70°.*35 m.*estimées/);
  expect(t.origine(camera({ type: "dome", direction: null }), zone({ confiance: "prudente", angle_deg: null, portee_m: 40 }), false))
    .toMatchObject({ titre: "Zone prudente" });
  expect(t.origine(camera({ direction: 20 }), zone({ confiance: "prudente", angle_deg: null, portee_m: 45 }), false).texte)
    .toMatch(/face à un mur/);
  expect(t.origine(camera({ source: "raa" }), null, false).titre).toBe("Emplacement approximatif");
  expect(t.doute(camera({ exterieur_sur: false }))).toBe("Peut-être à l'intérieur : la fiche OpenStreetMap ne le dit pas.");
  expect(t.doute(camera())).toBeNull();
});

test("erreurs lisibles", () => {
  expect(t.TRAJET_IMPOSSIBLE.arrivee).toMatch(/arrivée/);
  expect(t.PAQUET_ILLISIBLE.reseau).toMatch(/connexion/);
  expect(t.PAQUET_ILLISIBLE.format).toMatch(/Recharge/);
});

test("l'app ne promet jamais l'invisibilité", async () => {
  const { readFileSync } = await import("node:fs");
  for (const f of ["src/textes.ts", "src/interface.ts", "index.html"]) {
    expect(readFileSync(f, "utf8")).not.toMatch(/invisible|non filmé/i);
  }
});

test("le témoin dit ce qu'il sait, au singulier comme au pluriel, sans rien promettre", () => {
  expect(t.temoin("filme", 1, 4, 100)).toEqual({ titre: "Filmé ici", detail: "1 caméra te voit" });
  expect(t.temoin("filme", 3, 4, 100).detail).toBe("3 caméras te voient");
  expect(t.temoin("libre", 0, 1, 50).detail).toBe("1 caméra à 50 m");
  expect(t.temoin("libre", 0, 0, 50).detail).toBe("Aucune relevée à 50 m");
  expect(t.temoin("dehors", 0, 0, 50).titre).toBe("Zone non relevée");
  expect(t.etatLieu("libre", 0).join("")).toMatch(/personne n'a relevées/);
  expect(t.etatLieu("filme", 2).join("")).toBe("Filmé par 2 caméras connues.");
});

test("une relevée ancienne est dite peut-être disparue, sauf si un membre l'a vue", () => {
  expect(t.doute(camera({ presence_sure: true }))).toBeNull();
  expect(t.doute(camera({ presence_sure: false }))).toMatch(/^Peut-être disparue/);
  expect(t.doute(camera({ presence_sure: false, statut: "verifiee" }))).toBeNull();
  expect(t.doute(camera({ presence_sure: false, exterieur_sur: false }))).toMatch(/disparue.*intérieur/);
});

test("une adresse déclarée dit combien de caméras y sont autorisées", () => {
  const site = (c: Partial<Camera>) => camera({ source: "raa", type: "inconnu", direction: null, support: null, confiance_position: "site", ...c });
  expect(t.typeCamera(site({ nombre: 3 }))).toBe("3 caméras autorisées");
  expect(t.typeCamera(site({ nombre: 1 }))).toBe("1 caméra autorisée");
  expect(t.typeCamera(site({}))).toBe("1 caméra autorisée");
  expect(t.typeCamera(site({ nombre: null }))).toBe("Caméras autorisées");
  expect(t.origine(site({ nombre: 3 }), null, false).texte).toMatch(/des caméras.*Aucune zone/);
  expect(t.details(site({ adresse: "2 rue Vicat", operateur: "Tabac Vicat", nombre: null })))
    .toEqual([["Adresse", "2 rue Vicat"], ["Lieu", "Tabac Vicat"], ["Nombre", "non précisé"]]);
  expect(t.typeCamera(site({ source: "reperee", nombre: 4 }))).toBe("4 caméras repérées");
  expect(t.source(site({ source: "reperee" }))).toBe("Vue sur une photo ou citée par la presse");
});

test("l'adresse ne s'affiche que si on la connaît", () => {
  expect(t.details(camera({ adresse: "2 rue Vicat" }))[0]).toEqual(["Adresse", "2 rue Vicat"]);
  for (const c of [camera(), camera({ adresse: null })]) expect(t.details(c).map(([nom]) => nom)).toEqual(["Direction", "Support", "Opérateur"]);
});
