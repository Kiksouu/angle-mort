import { expect, test } from "vitest";
import { type Fenetre, geolocalisation } from "./natif";

const tour = () => new Promise((r) => setTimeout(r));
const LIEU = { coords: { longitude: 5.7, latitude: 45.2, accuracy: 9 } };

function telephone(refus?: string) {
  let suivre: (p: unknown, e?: unknown) => void = () => {};
  const arretes: string[] = [];
  const Geolocation = {
    watchPosition: async (_: unknown, cb: typeof suivre) => { if (refus) throw { code: refus }; suivre = cb; return "n7"; },
    clearWatch: async ({ id }: { id: string }) => void arretes.push(id),
    getCurrentPosition: async () => { if (refus) throw { code: refus }; return LIEU; },
  };
  const fenetre = { Capacitor: { isNativePlatform: () => true, Plugins: { Geolocation } } };
  return { fenetre: fenetre as unknown as Fenetre, arretes, envoyer: (p: unknown, e?: unknown) => suivre(p, e) };
}

test("dans un navigateur, on garde le GPS du navigateur", () => {
  const geolocation = {} as Geolocation;
  expect(geolocalisation({ navigator: { geolocation } })).toBe(geolocation);
});

test("dans l'app installée, la position vient du téléphone", async () => {
  const { fenetre, envoyer, arretes } = telephone();
  const recus: unknown[] = [];
  const geo = geolocalisation(fenetre)!;
  const id = geo.watchPosition((p) => recus.push(p), () => recus.push("erreur"));
  await tour();
  envoyer(LIEU);
  envoyer(null, { code: "OS-PLUG-GLOC-0010" });
  expect(recus).toEqual([LIEU, "erreur"]);
  geo.clearWatch(id);
  await tour();
  expect(arretes).toEqual(["n7"]);
});

test("un refus d'autorisation est reconnu, une autre panne non", async () => {
  for (const [code, attendu] of [["OS-PLUG-GLOC-0003", 1], ["OS-PLUG-GLOC-0010", 2]] as const) {
    const codes: number[] = [];
    const geo = geolocalisation(telephone(code).fenetre)!;
    geo.watchPosition(() => {}, (e) => codes.push(e.code));
    geo.getCurrentPosition(() => {}, (e) => codes.push(e.code));
    await tour();
    expect(codes).toEqual([attendu, attendu]);
  }
});
