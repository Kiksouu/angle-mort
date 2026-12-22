// Le style Liberty d'OpenFreeMap, réimprimé avec les encres de l'app.
import type { LayerSpecification, StyleSpecification } from "maplibre-gl";
import type { Encre } from "./encres";

// Les lieux d'origine sont redessinés par reperes.ts, avec les icônes de l'app.
const RETIREES = /^(natural_earth|poi_.*)$/;
const GRANDS_AXES = /motorway|trunk|primary|secondary|tertiary/;
const RUES = /^(road|bridge|tunnel)_/;

export function styleRiso(liberty: StyleSpecification, encre: Encre): StyleSpecification {
  const { ne2_shaded: _, ...sources } = liberty.sources;
  const layers = structuredClone(liberty.layers).filter((l) => !RETIREES.test(l.id));
  for (const couche of layers) {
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
        const largeur = ["interpolate", ["linear"], ["zoom"], 15, 0.8, 18, 1.8];
        return { "line-color": e.chemin, "line-width": largeur };
      }
      if (!RUES.test(id)) return null;
      if (GRANDS_AXES.test(id)) return { "line-color": id.includes("casing") ? e.axeTrait : e.axe };
      return { "line-color": id.includes("casing") ? e.rueTrait : e.rue };
    case "symbol":
      return layout && "text-field" in layout
        ? { "text-color": e.nuit, "text-halo-color": e.papier, "text-halo-width": 1.8, "text-halo-blur": 0 }
        : null;
    default:
      return null;
  }
}
