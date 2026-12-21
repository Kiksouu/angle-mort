// Le style Liberty d'OpenFreeMap, réimprimé en deux encres riso.
import type { LayerSpecification, StyleSpecification } from "maplibre-gl";

export interface Encre {
  papier: string;
  nuit: string;
  bleu: string;
  bleuClair: string;
  rose: string;
  violet: string;
  batiment: string;
  batimentTrait: string;
  batiment3d: string;
}

// Commerces et points d'intérêt retirés : la carte ne parle que de rues et de caméras. Les hachures
// grises des zones piétonnes faisaient une troisième encre.
const RETIREES = /^(natural_earth|road_area_pattern|poi_r.*)$/;
const GRANDES_RUES = /motorway|trunk|primary|secondary|tertiary/;
const RUES = /road|bridge|tunnel/;

export function styleRiso(liberty: StyleSpecification, encre: Encre): StyleSpecification {
  const { ne2_shaded: _, ...sources } = liberty.sources;
  const layers = structuredClone(liberty.layers).filter((l) => !RETIREES.test(l.id));
  for (const couche of layers) {
    // Liberty arrête l'emprise plate au zoom 14 ; la vue 2D en a besoin partout.
    if (couche.id === "building") delete couche.maxzoom;
    const peinture = peindre(couche, encre);
    // Les motifs d'origine ne vont pas avec une couleur unie : l'eau repart de zéro.
    if (peinture) couche.paint = (couche.id === "water" ? peinture : { ...couche.paint, ...peinture }) as never;
  }
  return { ...liberty, sources, layers };
}

function peindre({ id, type, layout }: LayerSpecification, e: Encre): Record<string, unknown> | null {
  switch (type) {
    case "background":
      return { "background-color": e.papier };
    case "fill":
      if (id === "water") return { "fill-pattern": "trame-bleue", "fill-opacity": 0.8 };
      if (id === "building") return { "fill-color": e.batiment, "fill-outline-color": e.batimentTrait };
      if (/^(park|landcover_grass|landcover_wood)$/.test(id)) return { "fill-color": e.papier, "fill-opacity": 1 };
      return id.startsWith("landuse") ? { "fill-color": e.papier } : null;
    case "fill-extrusion":
      return { "fill-extrusion-color": e.batiment3d };
    case "line":
      if (id.startsWith("waterway")) return { "line-color": e.bleu };
      if (id.includes("casing")) return { "line-color": e.papier };
      if (id.includes("path_pedestrian")) {
        const largeur = ["interpolate", ["linear"], ["zoom"], 15, 0.8, 18, 1.5];
        return { "line-color": e.bleuClair, "line-opacity": 0.55, "line-width": largeur };
      }
      if (id.includes("rail")) return { "line-color": e.nuit };
      if (GRANDES_RUES.test(id)) return { "line-color": e.bleu };
      return RUES.test(id) ? { "line-color": e.bleuClair } : null;
    case "symbol":
      return layout && "text-field" in layout
        ? { "text-color": e.nuit, "text-halo-color": e.papier, "text-halo-width": 1.4 }
        : null;
    default:
      return null;
  }
}
