// La carte : ville en deux encres, zones filmées en surimpression, trajet et repères.
import type { Feature, FeatureCollection, Geometry } from "geojson";
import maplibregl, { type ExpressionSpecification, type FilterSpecification, type GeoJSONSource, type StyleSpecification } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { type Encre, styleRiso } from "./carte-style";
import { distance, versLonLat, versXY } from "./geo";
import liberty from "./liberty.json";
import { marges } from "./marges";
import type { LonLat, Zone } from "./paquet";
import type { FicheCamera, Ville } from "./ville";

const CENTRE: LonLat = [5.7276, 45.1906];
const DENSITE = 2;
const TOUCHER_PX = 10;

const zoom = (...paliers: (number | ExpressionSpecification)[]) =>
  ["interpolate", ["linear"], ["zoom"], ...paliers] as ExpressionSpecification;

// Sous le zoom 16 la trame s'efface au profit d'un aplat : de loin, il reste une masse rose lisible.
const OPACITES: Record<string, { normale: ExpressionSpecification | number; estompee: number }> = {
  "zones-prudent-fond": { normale: zoom(14, 0.35, 16.5, 0.16), estompee: 0.12 },
  "zones-prudent": { normale: zoom(15, 0, 16.5, 0.75), estompee: 0.3 },
  "zones-modele-fond": { normale: zoom(14, 0.4, 16.5, 0.2), estompee: 0.14 },
  "zones-modele": { normale: zoom(15, 0, 16.5, 0.75), estompee: 0.3 },
  "zones-connu": { normale: 0.55, estompee: 0.22 },
};

type Traces = { principal: LonLat[]; approches: LonLat[][]; filmes: LonLat[][]; autre: LonLat[] | null };

export class Carte {
  private constructor(private map: maplibregl.Map, private ville: Ville) {}

  /** Redessine caméras et zones après une fusion avec les ajouts des membres. */
  changerVille(ville: Ville): void {
    this.ville = ville;
    this.map.getSource<GeoJSONSource>("zones")!.setData(ville.paquet.zones);
    this.donner("cameras", pointsCameras(ville));
  }

  /** Seulement quand un doigt ou une souris bouge la carte, pas quand l'app la recadre. */
  surDeplacement(cb: () => void): void {
    this.map.on("move", (e) => {
      if (e.originalEvent) cb();
    });
  }

  /** Quand la carte ne bouge plus. */
  posee(): Promise<void> {
    return new Promise((ok) => (this.map.isMoving() ? this.map.once("moveend", () => ok()) : ok()));
  }

  /** Le lieu sous le viseur, au milieu de ce que la feuille laisse voir. */
  vise(): LonLat {
    const { lng, lat } = this.map.unproject(this.viseur());
    return [lng, lat];
  }

  /** Amène un lieu sous le viseur. */
  viser(lieu: LonLat, duree = 600): void {
    const [x, y] = this.viseur();
    const { clientWidth, clientHeight } = this.map.getContainer();
    this.map.easeTo({ center: lieu, zoom: Math.max(18, this.map.getZoom()), offset: [x - clientWidth / 2, y - clientHeight / 2], duration: duree });
  }

  private viseur(): [number, number] {
    const v = document.querySelector("#viseur")!.getBoundingClientRect();
    return [v.x + v.width / 2, v.y + v.height / 2];
  }

  apercu(zone: Feature | null): void {
    this.donner("apercu", zone ? [zone] : []);
  }

  static async creer(conteneur: HTMLElement, ville: Ville, surPanneDuFond: () => void): Promise<Carte> {
    const encre = lireEncre(conteneur);
    const map = new maplibregl.Map({
      container: conteneur,
      style: styleRiso(liberty as StyleSpecification, encre),
      center: CENTRE,
      zoom: 15.6,
      minZoom: 11,
      attributionControl: false,
    });
    map.addControl(new maplibregl.AttributionControl({ compact: true, customAttribution: ville.paquet.manifest.attribution }));
    map.on("error", (e) => {
      if ("sourceId" in e && e.sourceId === "openmaptiles") surPanneDuFond();
    });
    // « load » attend le fond de carte : s'il est en panne, les caméras doivent s'afficher quand même.
    await new Promise((prete) => map.once("style.load", prete));
    ajouterCouches(map, ville, encre);
    return new Carte(map, ville);
  }

  /** Prévient de chaque appui, avec la caméra touchée s'il y en a une. */
  surAppui(cb: (point: LonLat, fiche: FicheCamera | null) => void): void {
    this.map.on("click", ({ point: { x, y }, lngLat }) => {
      const lieu: LonLat = [lngLat.lng, lngLat.lat];
      const boite: [[number, number], [number, number]] = [[x - TOUCHER_PX, y - TOUCHER_PX], [x + TOUCHER_PX, y + TOUCHER_PX]];
      const touchees = this.map.queryRenderedFeatures(boite, { layers: ["cameras"] });
      const zones = touchees.length ? touchees : this.map.queryRenderedFeatures([x, y], { layers: ["zones-touche"] });
      const fiches = zones.map((f) => this.ville.fiches.get(f.properties.id)!);
      // Plusieurs caméras se superposent souvent : la plus proche du doigt.
      fiches.sort((a, b) => distance(a.point, lieu) - distance(b.point, lieu));
      cb(lieu, fiches[0] ?? null);
    });
  }

  trajet(traces: Traces | null): void {
    // Les deux bouts du tracé sont les lieux choisis ; entre eux et la rue, le chemin est inconnu, donc en pointillé.
    const rues = traces?.principal.slice(1, -1) ?? [];
    const lignes = traces
      ? [...(rues.length > 1 ? [ligne(rues, "trace")] : []), ...traces.approches.map((m) => ligne(m, "approche")), ...traces.filmes.map((m) => ligne(m, "filme")), ...(traces.autre ? [ligne(traces.autre, "autre")] : [])]
      : [];
    this.donner("trajet", lignes);
    this.donner("reperes", traces ? [point(traces.principal[0], { role: "depart" }), point(traces.principal.at(-1)!, { role: "arrivee" })] : []);
    for (const [couche, { normale, estompee }] of Object.entries(OPACITES)) {
      this.map.setPaintProperty(couche, "fill-opacity", traces ? estompee : normale);
    }
    this.map.setPaintProperty("cameras", "circle-opacity", traces ? 0.4 : 1);
    this.map.setPaintProperty("cameras", "circle-stroke-opacity", traces ? 0.4 : 1);
  }

  horsChamp(lien: { de: LonLat; vers: LonLat } | null): void {
    this.donner("placer", lien ? [ligne([lien.de, lien.vers], "lien"), point(lien.vers, { role: "point" })] : []);
  }

  moi(lieu: LonLat | null): void {
    this.donner("moi", lieu ? [point(lieu)] : []);
  }

  selection(fiche: FicheCamera | null, calcul: boolean): void {
    const zone = fiche && this.ville.paquet.zones.features.find((f) => f.properties.id === fiche.camera.id);
    this.donner("selection", zone ? [zone] : []);
    this.donner("construction", fiche?.zone && calcul ? construction(fiche.point, fiche.camera.direction, fiche.zone) : []);
  }

  regler3d(actif: boolean): void {
    this.map.setLayoutProperty("building-3d", "visibility", actif ? "visible" : "none");
    this.map.easeTo({ pitch: actif ? 55 : 0, bearing: actif ? -20 : 0, duration: 800 });
  }

  centre(): LonLat {
    const { lng, lat } = this.map.getCenter();
    return [lng, lat];
  }

  /** Cadre les points dans la partie de la carte que la feuille et la barre laissent visible. */
  cadrer(points: LonLat[], zoomMax = 18.2): void {
    const boite = points.reduce((b, p) => b.extend(p), new maplibregl.LngLatBounds(points[0], points[0]));
    const { clientWidth, clientHeight } = this.map.getContainer();
    const cadre = (id: string) => document.querySelector(id)!.getBoundingClientRect();
    const feuille = cadre("#feuille");
    const aCote = feuille.width < clientWidth * 0.7;
    this.map.fitBounds(boite, { maxZoom: zoomMax, padding: marges(clientWidth, clientHeight, {
      top: cadre("#haut").bottom + 20,
      bottom: aCote ? 40 : clientHeight - feuille.top + 30,
      left: aCote ? feuille.right + 40 : 40,
      right: aCote ? 80 : 40,
    }), duration: 800 });
  }

  private donner(source: string, features: Feature[]): void {
    this.map.getSource<GeoJSONSource>(source)!.setData(collection(features));
  }
}

const collection = (features: Feature[]): FeatureCollection => ({ type: "FeatureCollection", features });
const objet = (geometry: Geometry, properties = {}): Feature => ({ type: "Feature", properties, geometry });
const ligne = (coordinates: LonLat[], role = "") => objet({ type: "LineString", coordinates }, { role });
const point = (coordinates: LonLat, properties = {}) => objet({ type: "Point", coordinates }, properties);

function lireEncre(element: HTMLElement): Encre {
  const css = getComputedStyle(element);
  const lire = (nom: string) => css.getPropertyValue(nom).trim();
  return {
    papier: lire("--papier"), nuit: lire("--nuit"), bleu: lire("--bleu-ville"), bleuClair: lire("--bleu-clair"),
    rose: lire("--rose"), violet: lire("--violet"), batiment: lire("--batiment"),
    batimentTrait: lire("--batiment-trait"), batiment3d: lire("--batiment-3d"),
  };
}

/** Un point rond par carreau, en double densité pour rester rond sur un écran de téléphone. */
function trame(couleur: string, taille: number, rayon: number): ImageData {
  const c = document.createElement("canvas");
  c.width = c.height = taille * DENSITE;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = couleur;
  ctx.arc(c.width / 2, c.width / 2, rayon * DENSITE, 0, Math.PI * 2);
  ctx.fill();
  return ctx.getImageData(0, 0, c.width, c.width);
}

function ajouterCouches(map: maplibregl.Map, ville: Ville, encre: Encre): void {
  map.addImage("trame-bleue", trame(encre.bleu, 8, 2.2), { pixelRatio: DENSITE });
  map.addImage("trame-fine", trame(encre.rose, 5, 1.9), { pixelRatio: DENSITE });
  map.addImage("trame-grosse", trame(encre.rose, 9, 2.6), { pixelRatio: DENSITE });

  map.addSource("hors-releve", { type: "geojson", data: horsReleve(ville) });
  map.addSource("zones", { type: "geojson", data: ville.paquet.zones });
  map.addSource("cameras", { type: "geojson", data: collection(pointsCameras(ville)) });
  for (const id of ["trajet", "reperes", "placer", "selection", "construction", "moi", "apercu"]) {
    map.addSource(id, { type: "geojson", data: collection([]) });
  }

  // Au-dessus des bâtiments, sous les noms de rue. Les flèches de sens unique, elles, viennent avant.
  const noms = map.getStyle().layers.find((l) => l.type === "symbol" && l.layout && "text-field" in l.layout)?.id;
  const confiance = (...valeurs: Zone["confiance"][]) =>
    ["in", ["get", "confiance"], ["literal", valeurs]] as FilterSpecification;
  const role = (valeur: string) => ["==", ["get", "role"], valeur] as FilterSpecification;
  const rond = { "line-cap": "round", "line-join": "round" } as const;

  // Sans ce voile, une rue jamais relevée ressemblerait à une rue sans caméra.
  map.addLayer({ id: "hors-releve", type: "fill", source: "hors-releve", paint: { "fill-color": encre.nuit, "fill-opacity": 0.32 } }, noms);
  map.addLayer({ id: "hors-releve-texte", type: "symbol", source: "hors-releve",
    layout: { "symbol-placement": "line", "symbol-spacing": 260, "text-field": "caméras non relevées au-delà", "text-font": ["Noto Sans Bold"], "text-size": 12 },
    paint: { "text-color": encre.nuit, "text-halo-color": encre.papier, "text-halo-width": 2 } });

  // Chaque zone tramée porte un fond translucide : deux zones superposées foncent, comme en riso.
  const zones: [string, FilterSpecification, Record<string, string>][] = [
    ["zones-prudent-fond", confiance("prudente"), { "fill-color": encre.rose }],
    ["zones-prudent", confiance("prudente"), { "fill-pattern": "trame-grosse" }],
    ["zones-modele-fond", confiance("modele"), { "fill-color": encre.rose }],
    ["zones-modele", confiance("modele"), { "fill-pattern": "trame-fine" }],
    ["zones-connu", confiance("type_et_direction", "modele_et_direction"), { "fill-color": encre.rose }],
  ];
  for (const [id, filter, peinture] of zones) {
    map.addLayer({ id, type: "fill", source: "zones", filter, paint: { ...peinture, "fill-opacity": OPACITES[id].normale } }, noms);
  }
  map.addLayer({ id: "zones-trait", type: "line", source: "zones",
    paint: { "line-color": encre.rose, "line-opacity": 0.85, "line-width": zoom(14, 0.6, 16, 0.9, 18, 1.4) } }, noms);
  // Transparente : toucher une zone ouvre la caméra qui la produit, quelle que soit sa trame.
  map.addLayer({ id: "zones-touche", type: "fill", source: "zones", paint: { "fill-opacity": 0 } }, noms);

  map.addLayer({ id: "apercu", type: "fill", source: "apercu", paint: { "fill-color": encre.violet, "fill-opacity": 0.35 } });
  map.addLayer({ id: "apercu-trait", type: "line", source: "apercu", paint: { "line-color": encre.nuit, "line-width": 2 } });

  map.addLayer({ id: "trajet-autre", type: "line", source: "trajet", filter: role("autre"), layout: rond,
    paint: { "line-color": encre.nuit, "line-width": 3, "line-dasharray": [2, 1.5] } });
  map.addLayer({ id: "trajet-fond", type: "line", source: "trajet", filter: role("trace"), layout: rond,
    paint: { "line-color": encre.papier, "line-width": 13 } });
  map.addLayer({ id: "trajet", type: "line", source: "trajet", filter: role("trace"), layout: rond,
    paint: { "line-color": encre.bleu, "line-width": 8 } });
  map.addLayer({ id: "trajet-approche", type: "line", source: "trajet", filter: role("approche"), layout: rond,
    paint: { "line-color": encre.bleu, "line-width": 5, "line-dasharray": [0.1, 1.8] } });
  map.addLayer({ id: "trajet-filme", type: "line", source: "trajet", filter: role("filme"), layout: rond,
    paint: { "line-color": encre.violet, "line-width": 8 } });

  map.addLayer({ id: "selection-trait", type: "line", source: "selection", paint: { "line-color": encre.nuit, "line-width": 3 } });
  map.addLayer({ id: "construction", type: "line", source: "construction", filter: ["==", ["geometry-type"], "LineString"],
    paint: { "line-color": encre.nuit, "line-width": 1.6, "line-dasharray": [2, 2] } });
  map.addLayer({ id: "construction-texte", type: "symbol", source: "construction", filter: ["==", ["geometry-type"], "Point"],
    layout: { "text-field": ["get", "texte"], "text-font": ["Noto Sans Bold"], "text-size": 13, "text-offset": [0, -1.1], "text-allow-overlap": true },
    paint: { "text-color": encre.nuit, "text-halo-color": encre.papier, "text-halo-width": 3, "text-halo-blur": 0.5 } });

  // La portée se lit à la taille du point. Un point creux : présence dehors ou emplacement incertains.
  const portee: ExpressionSpecification = ["get", "portee"];
  map.addLayer({ id: "cameras", type: "circle", source: "cameras",
    paint: {
      "circle-radius": zoom(13, 1.5, 16, ["*", 0.13, portee], 19, ["*", 0.3, portee]),
      "circle-color": ["case", ["get", "sure"], encre.nuit, encre.papier],
      "circle-stroke-color": ["case", ["get", "sure"], encre.papier, encre.nuit],
      "circle-stroke-width": zoom(13, 0.5, 16, 1.5),
    } });

  map.addLayer({ id: "placer-lien", type: "line", source: "placer", filter: role("lien"),
    paint: { "line-color": encre.nuit, "line-width": 2.5, "line-dasharray": [1.5, 1.5] } });
  map.addLayer({ id: "placer-halo", type: "circle", source: "placer", filter: role("point"),
    paint: { "circle-radius": 20, "circle-color": encre.papier, "circle-opacity": 0.9, "circle-stroke-color": encre.bleu, "circle-stroke-width": 4 } });
  map.addLayer({ id: "placer-point", type: "circle", source: "placer", filter: role("point"),
    paint: { "circle-radius": 6, "circle-color": encre.bleu } });

  map.addLayer({ id: "reperes", type: "circle", source: "reperes",
    paint: {
      "circle-radius": 8, "circle-stroke-width": 3, "circle-stroke-color": encre.nuit,
      "circle-color": ["case", role("arrivee") as ExpressionSpecification, encre.nuit, encre.papier],
    } });
  map.addLayer({ id: "moi-halo", type: "circle", source: "moi",
    paint: { "circle-radius": 16, "circle-color": encre.bleu, "circle-opacity": 0.18 } });
  map.addLayer({ id: "moi", type: "circle", source: "moi",
    paint: { "circle-radius": 8, "circle-color": encre.bleu, "circle-stroke-color": encre.papier, "circle-stroke-width": 3 } });

  map.setLayoutProperty("building-3d", "visibility", "none");
}

const pointsCameras = (ville: Ville): Feature[] =>
  [...ville.fiches.values()].map(({ camera, point: p, zone }) =>
    point(p, { id: camera.id, portee: zone?.portee_m ?? 20, sure: camera.exterieur_sur && zone !== null }));

/** Le monde entier, percé de la zone où les caméras ont été relevées. */
function horsReleve(ville: Ville): Feature {
  const monde: LonLat[] = [[-180, -85], [180, -85], [180, 85], [-180, 85], [-180, -85]];
  const trous = ville.paquet.contour.features.map((f) => f.geometry.coordinates[0]);
  return objet({ type: "Polygon", coordinates: [monde, ...trous] });
}

/** Mode Calcul : la portée et l'angle théoriques, avant que les murs ne coupent la vue. */
function construction(centre: LonLat, direction: number | null, zone: Zone): Feature[] {
  const [x, y] = versXY(centre);
  const { angle_deg: angle, portee_m: portee } = zone;
  const a = (cap: number, m: number): LonLat => {
    const r = (cap * Math.PI) / 180;
    return versLonLat([x + m * Math.sin(r), y + m * Math.cos(r)]);
  };
  const oriente = angle !== null && direction !== null;
  const [de, ouverture] = oriente ? [direction - angle / 2, angle] : [0, 360];
  const arc = Array.from({ length: 97 }, (_, i) => a(de + (ouverture * i) / 96, portee));
  const contour = oriente ? [centre, ...arc, centre] : arc;
  const cap = oriente ? direction : 90;
  const texte = oriente ? `${angle}° · ${portee} m` : `${portee} m tout autour`;
  return [ligne(contour), ligne([centre, a(cap, portee)]), point(a(cap, portee / 2), { texte })];
}
