import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { type EtatPosition, Gps } from "./position";

function fauxGps() {
  const suivis: { ok: PositionCallback; ko: PositionErrorCallback }[] = [];
  const demandes: typeof suivis = [];
  let arretes = 0;
  const geo = {
    watchPosition: (ok: PositionCallback, ko: PositionErrorCallback) => suivis.push({ ok, ko }),
    getCurrentPosition: (ok: PositionCallback, ko: PositionErrorCallback) => void demandes.push({ ok, ko }),
    clearWatch: () => { arretes++; },
  } as unknown as Geolocation;
  return { geo, suivis, demandes, arretes: () => arretes };
}
const ici = (longitude = 5.7, accuracy = 12) => ({ coords: { longitude, latitude: 45.2, accuracy } }) as GeolocationPosition;
const erreur = (code: number) => ({ code }) as GeolocationPositionError;
const OK = { etat: "ok", point: [5.7, 45.2], precisionM: 12 };

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

function monter() {
  const faux = fauxGps();
  const recus: (EtatPosition | null)[] = [];
  const gps = new Gps((e) => recus.push(e), faux.geo);
  return { ...faux, gps, recus };
}

test("ne demande rien avant qu'on en ait besoin, puis suit la position", async () => {
  const { gps, suivis, recus } = monter();
  expect(suivis).toHaveLength(0);
  const reponse = gps.demander();
  suivis[0].ok(ici());
  await expect(reponse).resolves.toEqual(OK);
  await expect(gps.demander()).resolves.toEqual(OK);
  expect(suivis).toHaveLength(1);
  suivis[0].ok(ici(5.8));
  expect(gps.actuelle).toMatchObject({ point: [5.8, 45.2] });
  expect(recus).toHaveLength(2);
});

test("une petite coupure ne fait pas oublier une position récente", async () => {
  const { gps, suivis } = monter();
  void gps.demander();
  suivis[0].ok(ici());
  suivis[0].ko(erreur(3));
  expect(gps.actuelle).toEqual(OK);
});

test("autorisation retirée : la position est oubliée, et peut être redemandée", async () => {
  const { gps, suivis, recus, arretes } = monter();
  void gps.demander();
  suivis[0].ok(ici());
  suivis[0].ko(erreur(1));
  expect(gps.actuelle).toBeNull();
  expect(recus.at(-1)).toEqual({ etat: "refusee" });
  expect(arretes()).toBe(1);
  const encore = gps.demander();
  suivis[1].ok(ici());
  await expect(encore).resolves.toEqual(OK);
});

test("sans nouvelle du GPS, elle est vérifiée puis abandonnée", () => {
  const { gps, suivis, demandes, recus } = monter();
  void gps.demander();
  suivis[0].ok(ici());
  vi.advanceTimersByTime(25_000);
  expect(demandes).toHaveLength(1);
  expect(gps.actuelle).toEqual(OK);
  vi.advanceTimersByTime(30_000);
  expect(gps.actuelle).toBeNull();
  expect(recus.at(-1)).toEqual({ etat: "indisponible" });
});

test("téléphone immobile : la vérification suffit à la garder", () => {
  const { gps, suivis, demandes } = monter();
  void gps.demander();
  suivis[0].ok(ici());
  for (let i = 0; i < 10; i++) {
    vi.advanceTimersByTime(25_000);
    demandes.at(-1)!.ok(ici());
  }
  expect(gps.actuelle).toEqual(OK);
});

test("au premier essai, le refus et la panne sont transmis, et on peut réessayer", async () => {
  const { gps, suivis } = monter();
  const un = gps.demander();
  suivis[0].ko(erreur(3));
  await expect(un).resolves.toEqual({ etat: "indisponible" });
  const deux = gps.demander();
  suivis[1].ko(erreur(1));
  await expect(deux).resolves.toEqual({ etat: "refusee" });
});

test("sans GPS du tout, le dit", async () => {
  await expect(new Gps(() => {}, undefined).demander()).resolves.toEqual({ etat: "indisponible" });
});
