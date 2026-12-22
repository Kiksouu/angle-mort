import { expect, test } from "vitest";
import { Fondeur } from "./fondeur";

/** Un ouvrier de théâtre : il répond quand on le lui dit. */
class Faux {
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onerror: (() => void) | null = null;
  recus: { n: number }[] = [];
  fini = false;
  postMessage(m: { n: number }) { this.recus.push(m); }
  terminate() { this.fini = true; }
}
const surfaces = (nom: string) => nom as never;

test("chaque demande reçoit sa réponse, même dans le désordre", async () => {
  const faux = new Faux();
  const f = new Fondeur(() => faux as never);
  const [a, b] = [f.fondre([]), f.fondre([])];
  faux.onmessage!({ data: { n: faux.recus[1]!.n, surfaces: surfaces("b") } });
  faux.onmessage!({ data: { n: faux.recus[0]!.n, surfaces: surfaces("a") } });
  expect([await a, await b]).toEqual([surfaces("a"), surfaces("b")]);
});

test("si l'ouvrier casse, la demande rend null et la suivante repart avec un neuf", async () => {
  const faits: Faux[] = [];
  const f = new Fondeur(() => (faits.push(new Faux()), faits.at(-1)) as never);
  const a = f.fondre([]);
  faits[0]!.onerror!();
  expect(await a).toBeNull();
  expect(faits[0]!.fini).toBe(true);
  void f.fondre([]);
  expect(faits).toHaveLength(2);
});

test("un téléphone sans ouvrier rend null au lieu de planter", async () => {
  expect(await new Fondeur(() => { throw new Error("interdit"); }).fondre([])).toBeNull();
});
