import { expect, test } from "vitest";
import { DEFAUTS, Reglages } from "./reglages";

function memoire(contenu: Record<string, string> = {}) {
  return { getItem: (c: string) => contenu[c] ?? null, setItem: (c: string, v: string) => void (contenu[c] = v), contenu };
}

test("sans rien d'enregistré, les réglages d'origine", () => {
  expect(new Reglages(memoire()).tout()).toEqual(DEFAUTS);
});

test("un changement prévient et se retrouve au prochain lancement", () => {
  const m = memoire();
  const r = new Reglages(m);
  const vus: string[] = [];
  r.surChangement((cle) => vus.push(cle));
  r.regler("theme", "sombre");
  r.regler("theme", "sombre");
  expect(vus).toEqual(["theme"]);
  expect(new Reglages(m).lire("theme")).toBe("sombre");
});

test("une valeur abîmée ou inconnue est ignorée, les autres sont gardées", () => {
  const m = memoire({ "angle-mort-reglages": JSON.stringify({ ville: "paris", theme: "fluo", rayon: 200, vieux: 1, vibrer: "oui", discretion: 300 }) });
  const r = new Reglages(m);
  expect(r.lire("ville")).toBe("grenoble");
  expect(r.lire("theme")).toBe(DEFAUTS.theme);
  expect(r.lire("rayon")).toBe(200);
  expect(r.lire("vibrer")).toBe(false);
  expect(r.lire("discretion")).toBe(DEFAUTS.discretion);
  expect(r.tout()).not.toHaveProperty("vieux");
  expect(new Reglages(memoire({ "angle-mort-reglages": "{cassé" })).tout()).toEqual(DEFAUTS);
});

test("navigation privée : l'app marche même sans pouvoir enregistrer", () => {
  const r = new Reglages({ getItem: () => { throw new Error("interdit"); }, setItem: () => { throw new Error("plein"); } });
  r.regler("rayon", 50);
  expect(r.lire("rayon")).toBe(50);
});

test("remettre les réglages garde la ville regardée", () => {
  const r = new Reglages(memoire({ "angle-mort-reglages": JSON.stringify({ ville: "lyon", lyon: false, rayon: 50 }) }));
  r.remettre();
  expect(r.tout()).toEqual({ ...DEFAUTS, ville: "lyon" });
});

test("tout remettre à zéro prévient pour chaque réglage changé", () => {
  const r = new Reglages(memoire());
  r.regler("rayon", 50);
  r.regler("viseur", false);
  const vus: string[] = [];
  r.surChangement((cle) => vus.push(cle));
  r.remettre();
  expect(vus.sort()).toEqual(["rayon", "viseur"]);
  expect(r.tout()).toEqual(DEFAUTS);
});
