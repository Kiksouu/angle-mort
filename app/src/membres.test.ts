import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import type { Camera } from "./paquet";
import { a } from "./petit-paquet";
import { adresse } from "./serveur";
import * as t from "./textes";

const camera = { type: "fixe", direction: 40, support: "mur" } as Camera;
const fiche = { camera, point: a(0, 0), zone: null };
const vide = { type: null, direction: null, lon: null, lat: null, support: null };

test("l'adresse fabriquée ne dépend ni des majuscules ni des espaces autour", () => {
  expect(adresse("  Ana ")).toBe("ana@angle-mort.invalid");
});

test("une correction se lit d'un coup d'œil", () => {
  expect(t.correction({ ...vide, direction: 95 }, camera)).toBe("Direction : 40° → 95°.");
  const [lon, lat] = a(12, 0);
  expect(t.correction({ ...vide, type: "dome", lon, lat }, camera, a(0, 0))).toBe("Type : fixe → dôme. Déplacée de 12 m.");
  expect(t.correction({ ...vide, support: "poteau" }, null)).toBe("Support : poteau.");
});

test("on n'envoie que ce qui change, et rien si rien ne change", () => {
  const meme = { type: "fixe" as const, direction: 40, support: "mur", point: a(0.3, 0) };
  expect(t.changements(meme, fiche)).toBeNull();
  expect(t.changements({ ...meme, direction: 90 }, fiche)).toEqual({ direction: 90 });
  expect(t.changements({ ...meme, direction: null, support: null }, fiche)).toBeNull();
  expect(t.changements({ ...meme, point: a(5, 0) }, fiche)).toEqual({ point: a(5, 0) });
});

test("dates des commentaires", () => {
  const il = (minutes: number) => t.ilYA("2026-12-21T12:00:00Z", Date.parse("2026-12-21T12:00:00Z") + minutes * 60_000);
  expect([il(-2), il(5), il(90), il(3000)]).toEqual(["à l'instant", "il y a 5 min", "il y a 1 h", "il y a 2 j"]);
});

test("chaque refus du serveur a sa phrase", () => {
  const sql = readFileSync("../serveur/supabase/migrations/20261221190000_communaute.sql", "utf8");
  const refus = new Set([...sql.matchAll(/(?:return |'resultat', |then return )'([a-z_]+)'/g)].map((m) => m[1]));
  for (const interne of ["ok", "decision", "objet"]) refus.delete(interne);
  expect(refus.size).toBeGreaterThan(8);
  for (const r of refus) expect(t.REFUS, r).toHaveProperty(r);
});

test("une caméra d'un membre dit si elle est confirmée", () => {
  const de = (source: Camera["source"], statut: string) => t.source({ ...camera, source, statut });
  expect(de("communaute", "a_confirmer")).toBe("Ajoutée par un utilisateur · à confirmer");
  expect(de("osm", "a_confirmer")).toBe("Relevée dans OpenStreetMap");
  expect(de("osm", "verifiee")).toBe("Relevée dans OpenStreetMap · vérifiée");
});
