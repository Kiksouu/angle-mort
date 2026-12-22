import { createExpression, validateStyleMin } from "@maplibre/maplibre-gl-style-spec";
import type { StyleSpecification } from "maplibre-gl";
import { describe, expect, test } from "vitest";
import { opacitesZones, styleRiso, traitZones } from "./carte-style";
import { contraste, encreDe } from "./encres";
import liberty from "./liberty.json";

const style = styleRiso(liberty as StyleSpecification, encreDe(false, "rose"));
const ids = style.layers.map((l) => l.id);
const peinture = (id: string) => JSON.stringify(style.layers.find((l) => l.id === id)!.paint);

const CAS = (["riso", "kraft", "plan"] as const).flatMap((p) => [[p, "jour"], [p, "nuit"]] as const);
describe.each(CAS)("%s, de %s", (palette, moment) => {
  const sombre = moment === "nuit";
  const e = encreDe(sombre, "rose", palette);
  test("on ne confond pas une rue et un bâtiment", () => {
    expect(contraste(e.rue, e.batiment)).toBeGreaterThan(1.9);
    expect(contraste(e.rue, e.batimentTrait)).toBeGreaterThan(3);
    expect(contraste(e.sol, e.batiment)).toBeGreaterThan(1.5);
    expect(contraste(e.rue, e.volumeHaut)).toBeGreaterThan(2.5);
  });
  test("ce qui filme ressort de la rue, dans chaque couleur au choix", () => {
    for (const c of ["rose", "orange", "vert"] as const) expect(contraste(encreDe(sombre, c, palette).zone, e.rue), c).toBeGreaterThan(3);
  });
  test("les noms de rue se lisent partout", () => {
    for (const fond of [e.rue, e.sol, e.parc, e.eau, e.axe]) expect(contraste(e.nuit, fond)).toBeGreaterThan(4.5);
    expect(contraste(e.nuit, e.papier)).toBeGreaterThan(12);
  });
  test("le trajet et sa partie filmée se distinguent de la rue", () => {
    expect(contraste(e.bleu, e.rue)).toBeGreaterThan(4.5);
    expect(contraste(e.violet, e.rue)).toBeGreaterThan(4.5);
  });
});

describe("largeur des rues", () => {
  const largeur = (id: string, zoom: number): number => {
    const lue = createExpression((style.layers.find((l) => l.id === id)!.paint as Record<string, unknown>)["line-width"]);
    if (lue.result === "error") throw new Error(id);
    return lue.value.evaluate({ zoom });
  };
  /** Mètres au sol couverts par un pixel, à la latitude de Grenoble. */
  const metres = (id: string, zoom: number) => (largeur(id, zoom) * 40075016.686 * Math.cos((45.19 * Math.PI) / 180)) / (512 * 2 ** zoom);
  const VRAIES = { road_minor: 7, bridge_street: 7, tunnel_minor: 7, road_secondary_tertiary: 9, road_trunk_primary: 10, road_service_track: 4, road_pietonne: 6 };

  test.each(Object.entries(VRAIES))("%s garde sa taille au sol en zoomant", (id, m) => {
    for (const z of [16, 17, 18.5, 20, 22]) expect(metres(id, z), `zoom ${z}`).toBeCloseTo(m, 1);
  });
  test("elle ne rétrécit jamais en zoomant", () => {
    for (const id of Object.keys(VRAIES)) for (let z = 12; z < 22; z += 0.25) expect(largeur(id, z + 0.25), `${id} ${z}`).toBeGreaterThanOrEqual(largeur(id, z));
  });
  test("chaque rue garde un bord visible", () => {
    for (const [bord, rue] of [["road_minor_casing", "road_minor"], ["bridge_street_casing", "bridge_street"], ["tunnel_street_casing", "tunnel_minor"], ["road_service_track_casing", "road_service_track"], ["road_trunk_primary_casing", "road_trunk_primary"], ["road_pietonne_casing", "road_pietonne"]] as const)
      for (const z of [15, 16, 18, 20]) expect(largeur(bord, z) - largeur(rue, z), `${bord} ${z}`).toBeGreaterThanOrEqual(1);
  });
  test("les bâtiments passent devant : une rue s'arrête à la façade", () => {
    const rues = ids.flatMap((id, i) => (/^(road|bridge|tunnel)_/.test(id) ? [i] : []));
    expect(ids.indexOf("building")).toBeGreaterThan(Math.max(...rues.filter((i) => style.layers[i]!.type === "line")));
  });
  test("trottoirs et passages piétons restent dessinés par-dessus la chaussée", () => {
    expect(ids.indexOf("road_path_pedestrian")).toBeGreaterThan(ids.indexOf("road_trunk_primary"));
  });
  test("le style obtenu est valide", () => {
    expect(validateStyleMin(style as never).map((e) => e.message)).toEqual([]);
  });
});

test("les places piétonnes sont peintes comme des rues", () => {
  expect(peinture("road_area_pattern")).toBe(`{"fill-color":"${encreDe(false, "rose").rue}"}`);
});

test("les lieux d'origine laissent la place aux repères de l'app", () => {
  expect(ids.filter((id) => /^poi_|natural_earth/.test(id))).toEqual([]);
  expect(ids).toContain("highway-name-minor");
});

test("les bâtiments restent visibles à tous les zooms en 2D", () => {
  expect(style.layers.find((l) => l.id === "building")).not.toHaveProperty("maxzoom");
});

test("aucune requête ailleurs que chez OpenFreeMap", () => {
  const { layers: _, ...sources } = style;
  const hotes = [...JSON.stringify(sources).matchAll(/https?:\/\/([^/"]+)/g)].map((m) => m[1]);
  expect(hotes.length).toBeGreaterThan(0);
  expect(new Set(hotes)).toEqual(new Set(["tiles.openfreemap.org"]));
});

test("le style d'origine n'est pas modifié", () => {
  expect((liberty as StyleSpecification).layers.some((l) => l.id === "natural_earth")).toBe(true);
});

describe("les zones filmées laissent voir la rue", () => {
  const FORCES = ["contours", "douces", "normales", "fortes"] as const;
  const a = (expression: unknown, zoom: number): number => {
    const lue = createExpression(expression);
    if (lue.result === "error") throw new Error("illisible");
    return lue.value.evaluate({ zoom });
  };
  const COUCHES = Object.keys(opacitesZones("normales", false)) as (keyof ReturnType<typeof opacitesZones>)[];

  test("de près, le remplissage s'allège et le contour s'épaissit", () => {
    for (const force of FORCES) {
      for (const c of COUCHES) expect(a(opacitesZones(force, false)[c], 18.5), `${force} ${c}`).toBeLessThanOrEqual(0.62 * a(opacitesZones(force, false)[c], 16.5));
      expect(a(traitZones(force), 18.5)).toBeGreaterThan(1.5 * a(traitZones(force), 16));
    }
  });
  test("trois zones superposées ne bouchent pas la rue", () => {
    for (const c of COUCHES) expect(1 - (1 - a(opacitesZones("normales", false)[c], 18.5)) ** 3, c).toBeLessThan(0.7);
  });
  test("une zone reste toujours teintée, même réduite à son contour", () => {
    for (const force of FORCES) for (const z of [14, 16.5, 18.5, 21]) for (const c of ["zones-prudent-fond", "zones-modele-fond", "zones-connu"] as const) expect(a(opacitesZones(force, false)[c], z)).toBeGreaterThan(0.03);
  });
  test("du plus léger au plus fort", () => {
    for (const z of [14, 16.5, 18.5]) for (const c of COUCHES) {
      const suite = FORCES.map((f) => a(opacitesZones(f, false)[c], z));
      expect(suite, `${c} ${z}`).toEqual([...suite].sort((x, y) => x - y));
      expect(Math.max(...suite)).toBeLessThanOrEqual(1);
    }
  });
  test("une zone estompée est toujours plus pâle", () => {
    for (const force of FORCES) for (const c of COUCHES) for (const z of [14, 16.5, 18.5]) expect(a(opacitesZones(force, true)[c], z)).toBeLessThanOrEqual(a(opacitesZones(force, false)[c], z));
  });
});
