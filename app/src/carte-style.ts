// Le style Liberty d'OpenFreeMap, réimprimé avec les encres de l'app.
import type { ExpressionSpecification, LayerSpecification, LineLayerSpecification, StyleSpecification } from "maplibre-gl";
import type { Encre } from "./encres";

// Les lieux d'origine sont redessinés par reperes.ts, avec les icônes de l'app.
const RETIREES = /^(natural_earth|poi_.*)$/;
const GRANDS_AXES = /motorway|trunk|primary|secondary|tertiary/;
const RUES = /^(road|bridge|tunnel)_/;

// Largeur vraie de la chaussée, en mètres, et largeurs en pixels tant qu'on voit la ville de trop loin
// pour l'échelle vraie. OpenStreetMap ne donne presque jamais la largeur d'une rue : ce sont des moyennes.
// Les bâtiments, imprimés par-dessus, ramènent une rue plus étroite à ses façades.
const LARGEURS: [RegExp, metres: number, deLoin: [zoom: number, pixels: number][]][] = [
  [/_link(_|$)/, 5, [[12.5, 0], [14, 2.5]]],
  [/motorway|trunk|primary/, 10, [[11, 1.5], [14, 4.5]]],
  [/secondary|tertiary/, 9, [[11, 1], [14, 3.3]]],
  [/minor|street/, 7, [[13.5, 0], [14, 2.5]]],
  [/pietonne/, 6, [[13.5, 0], [14, 2]]],
  [/service/, 4, [[14.5, 0]]],
];
const PIXELS_PAR_METRE = (512 / 40075016.686) / Math.cos((45.19 * Math.PI) / 180);

/** Entre 16 et 22, la base 2 suit exactement l'échelle de la carte : la rue garde sa taille au sol. */
function largeurRue(id: string): unknown[] | null {
  const trouvee = LARGEURS.find(([motif]) => motif.test(id));
  if (!trouvee) return null;
  const [, metres, deLoin] = trouvee;
  const bord = (z: number) => (!id.includes("casing") ? 0 : z < 15 ? 1.2 : z < 22 ? 2 : 8);
  const paliers = [...deLoin, ...[16, 22].map((z) => [z, metres * PIXELS_PAR_METRE * 2 ** z] as const)];
  return ["interpolate", ["exponential", 2], ["zoom"], ...paliers.flatMap(([z, l]) => [z, l + bord(z)])];
}

/** Liberty trace une rue piétonne comme un sentier. Ici c'est une rue, avec sa largeur et ses bords. */
function separerPietonnes(layers: LayerSpecification[]): LayerSpecification[] {
  const sentiers = layers.find((l) => l.id === "road_path_pedestrian") as LineLayerSpecification;
  const pietonne: ExpressionSpecification = ["==", ["get", "subclass"], "pedestrian"];
  const filtre = sentiers.filter as ExpressionSpecification;
  const rue = (id: string) => ({ ...sentiers, id, filter: ["all", filtre, pietonne], layout: { "line-cap": "round", "line-join": "round" }, paint: {} }) as LineLayerSpecification;
  const chemins = { ...sentiers, filter: ["all", filtre, ["!", pietonne]] } as LineLayerSpecification;
  return layers.filter((l) => l !== sentiers).flatMap((l) => {
    if (l.id === "road_link_casing") return [rue("road_pietonne_casing"), l];
    if (l.id === "road_link") return [rue("road_pietonne"), l];
    // Trottoirs et passages piétons passent au-dessus des chaussées élargies.
    return l.id === "road_major_rail" ? [chemins, l] : [l];
  });
}

export function styleRiso(liberty: StyleSpecification, encre: Encre): StyleSpecification {
  const { ne2_shaded: _, ...sources } = liberty.sources;
  const layers = separerPietonnes(structuredClone(liberty.layers).filter((l) => !RETIREES.test(l.id)));
  for (const couche of layers) {
    // Noms et flèches grandissent avec la rue.
    if (couche.id.startsWith("highway-name")) Object.assign(couche.layout!, { "text-size": ["interpolate", ["linear"], ["zoom"], 13, 12, 16, 13.5, 18, 17, 20, 23] });
    if (couche.id.startsWith("road_one_way")) Object.assign(couche.layout!, { "icon-size": ["interpolate", ["linear"], ["zoom"], 16, 0.9, 20, 2.2] });
    // Liberty arrête l'emprise plate au zoom 14 ; la vue 2D en a besoin partout.
    if (couche.id === "building") delete couche.maxzoom;
    const peinture = peindre(couche, encre);
    // Les motifs d'origine ne vont pas avec une couleur unie : ces couches repartent de zéro.
    const neuve = couche.id === "water" || couche.id === "road_area_pattern";
    if (peinture) couche.paint = (neuve ? peinture : { ...couche.paint, ...peinture }) as never;
  }
  // Lumière douce : sans elle, les murs d'un volume clair virent au gris sale.
  return { ...liberty, sources, layers, light: { anchor: "viewport", color: "#ffffff", intensity: 0.42, position: [1.3, 210, 35] } };
}

function peindre({ id, type, layout }: LayerSpecification, e: Encre): Record<string, unknown> | null {
  switch (type) {
    case "background":
      return { "background-color": e.sol };
    case "fill":
      if (id === "water") return { "fill-color": e.eau };
      if (id === "building") return { "fill-color": e.batiment, "fill-outline-color": e.batimentTrait };
      // Places et zones piétonnes : ce sont des rues, elles en ont la couleur.
      if (id === "road_area_pattern") return { "fill-color": e.rue };
      if (/^(park|landcover_grass|landcover_wood|landuse_cemetery|landuse_pitch)$/.test(id)) return { "fill-color": e.parc, "fill-opacity": 1 };
      return /^(landuse|landcover)/.test(id) ? { "fill-color": e.sol } : null;
    case "fill-extrusion":
      return {
        "fill-extrusion-color": ["interpolate", ["linear"], ["get", "render_height"], 4, e.volumeBas, 32, e.volumeHaut],
        "fill-extrusion-opacity": 0.94,
        "fill-extrusion-vertical-gradient": true,
      };
    case "line":
      if (id === "park_outline") return { "line-color": e.parc };
      if (id.startsWith("waterway")) return { "line-color": e.eauTrame };
      if (id.includes("rail")) return { "line-color": e.rail };
      if (id.includes("path_pedestrian")) {
        const largeur = ["interpolate", ["linear"], ["zoom"], 15, 0.8, 18, 1.8, 20, 4];
        return { "line-color": e.chemin, "line-width": largeur };
      }
      if (!RUES.test(id)) return null;
      const [fond, trait] = GRANDS_AXES.test(id) ? [e.axe, e.axeTrait] : [e.rue, e.rueTrait];
      const largeur = largeurRue(id);
      return { "line-color": id.includes("casing") ? trait : fond, ...(largeur && { "line-width": largeur }) };
    case "symbol":
      return layout && "text-field" in layout
        ? { "text-color": e.nuit, "text-halo-color": e.papier, "text-halo-width": 1.8, "text-halo-blur": 0 }
        : null;
    default:
      return null;
  }
}
