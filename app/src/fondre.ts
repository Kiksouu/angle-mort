// Fond les zones qui se croisent en une seule surface. Dessinées une par une, vingt caméras au même endroit
// empilent vingt teintes et vingt contours, et la rue disparaît dessous.
import { type Path64, type Paths64, type PolyPath64, ClipType, FillRule, PolyTree64, booleanOpWithPolyTree, isPositive } from "clipper2-ts";
import type { Feature, MultiPolygon, Position } from "geojson";
import type { Paquet, Zone } from "./paquet";

type Zones = Paquet["zones"]["features"];
/** Le calcul se fait en entiers : un dix-millionième de degré, soit 1 cm. */
const ECHELLE = 1e7;
/** Du plus sûr au plus prudent. À un endroit donné, seul le premier qui s'applique est dessiné. */
const RANGS: Zone["confiance"][][] = [["type_et_direction", "modele_et_direction"], ["modele"], ["prudente"]];

/** Une surface par niveau de confiance, sans recouvrement, et le contour de l'ensemble. */
export function fondre(zones: Zones): Feature<MultiPolygon>[] {
  const parRang = RANGS.map((rang) => zones.filter((z) => rang.includes(z.properties.confiance)).flatMap(anneaux));
  const tout = parRang.flat();
  if (!tout.length) return [];
  // Une passe par surface : chaque rang moins tous ceux qui sont plus sûrs, puis l'ensemble.
  const surfaces = parRang.map((siennes, i) => surface(siennes, parRang.slice(0, i).flat(), RANGS[i]![0]!));
  return [...surfaces, surface(tout, [], "contour")].filter((f) => f.geometry.coordinates.length);
}

function anneaux({ geometry }: Zones[number]): Paths64 {
  const polygones = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
  return polygones.flatMap((polygone) => {
    const chemins = polygone.map((anneau) => anneau.slice(0, -1).map(([x, y]) => ({ x: Math.round(x! * ECHELLE), y: Math.round(y! * ECHELLE) })));
    // Deux zones dessinées en sens contraires s'annuleraient là où elles se croisent.
    return isPositive(chemins[0]!) ? chemins : chemins.map((c) => c.reverse());
  });
}

function surface(chemins: Paths64, moins: Paths64, confiance: string): Feature<MultiPolygon> {
  const arbre = new PolyTree64();
  if (chemins.length) booleanOpWithPolyTree(moins.length ? ClipType.Difference : ClipType.Union, chemins, moins.length ? moins : null, arbre, FillRule.NonZero);
  const coordinates: Position[][][] = [];
  const fermer = (c: Path64): Position[] => [...c, c[0]!].map(({ x, y }) => [x / ECHELLE, y / ECHELLE]);
  const enfants = (n: PolyPath64) => Array.from({ length: n.count }, (_, i) => n.child(i));
  // Un niveau sur deux est un trou ; une surface dans un trou est un nouveau polygone.
  const parcourir = (pleine: PolyPath64): void => {
    const trous = enfants(pleine);
    coordinates.push([pleine, ...trous].map((n) => fermer(n.polygon!)));
    for (const trou of trous) enfants(trou).forEach(parcourir);
  };
  enfants(arbre).forEach(parcourir);
  return { type: "Feature", properties: { confiance }, geometry: { type: "MultiPolygon", coordinates } };
}
