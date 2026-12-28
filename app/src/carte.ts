// La carte : ville en deux encres, zones filmées en surimpression, trajet et repères.
import type { Feature, FeatureCollection, Geometry } from "geojson";
import maplibregl, { type ExpressionSpecification, type FilterSpecification, type GeoJSONSource, type StyleSpecification } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import type { Rue } from "./alentours";
import { opacitesZones, styleRiso, traitZones } from "./carte-style";
import { DENSITE, dessins } from "./dessins";
import { type Encre, encreDe } from "./encres";
import { type Choix, couches, zoneVue } from "./filtres";
import { Fondeur } from "./fondeur";
import { distance, versLonLat, versXY } from "./geo";
import liberty from "./liberty.json";
import { marges } from "./marges";
import { incertaine, type LonLat, type Paquet, type Zone } from "./paquet";
import type { Valeurs } from "./reglages";
import { EXPRESSION_IMAGE, filtreReperes, familleDe, genreDe, nomRepere } from "./reperes";
import type { FicheCamera, Ville } from "./ville";
import { villeProche } from "./villes";

const TOUCHER_PX = 10;
const ZOOM_VILLE = 15.6;
const MENTIONS_MS = 8000;
const FONTE_MS = 800;
const BLEU_MOI = "#1787E0";

const zoom = (...paliers: (number | ExpressionSpecification)[]) =>
  ["interpolate", ["linear"], ["zoom"], ...paliers] as ExpressionSpecification;

/** Ce qui change l'aspect de la carte. */
export type Aspect = Pick<Valeurs, "encre" | "palette" | "zones" | "transports" | "commerces" | "restos" | "services" | "culture" | "densite" | "noms" | "fondues"> & Choix & { sombre: boolean };

export interface Repere {
  nom: string;
  genre: string;
  couleur: string;
  point: LonLat;
}

type Zones = Paquet["zones"]["features"];
type Traces = { principal: LonLat[]; approches: LonLat[][]; filmes: LonLat[][]; autre: LonLat[] | null };

export class Carte {
  /** Ce qui est affiché, pour le remettre quand un nouveau thème efface tout. */
  private donnees = new Map<string, Feature[] | string>();
  private seule: string | null = null;
  private relief = false;
  private estompe = false;
  /** Pour quoi les zones ont été fondues : le calcul ne se refait que si les caméras montrées changent. */
  private fonduPour: { zones: Zones; prudentes: boolean; interieures: boolean } | null = null;
  private fonduPret = false;
  private fonte: Promise<void> = Promise.resolve();
  private fondeur = new Fondeur();
  private habillage: Promise<void> = Promise.resolve();
  private mentions: maplibregl.AttributionControl | null = null;

  private constructor(private map: maplibregl.Map, private ville: Ville, private zones: Zones, private aspect: Aspect) {
    map.on("moveend", () => {
      if (this.situer()) this.remettre();
    });
  }

  /** Ne dessine que les zones de la ville regardée : celles des trois à la fois doubleraient la mémoire prise. */
  private situer(): boolean {
    const zones = zonesAutour(this.ville, this.centre());
    if (zones.length === this.zones.length && zones.every((z, i) => z === this.zones[i])) return false;
    this.zones = zones;
    this.map.getSource<GeoJSONSource>("zones")?.setData(collection(zones));
    return true;
  }

  /** Applique thème, couleur des zones et repères, un changement après l'autre. */
  habiller(aspect: Aspect): Promise<void> {
    this.habillage = this.habillage.catch(() => {}).then(() => this.changer(aspect));
    return this.habillage;
  }

  /** Le fond ne se recharge que si les encres changent. */
  private async changer(aspect: Aspect): Promise<void> {
    const encres = aspect.sombre !== this.aspect.sombre || aspect.encre !== this.aspect.encre || aspect.palette !== this.aspect.palette;
    this.aspect = aspect;
    if (encres) {
      const encre = encreDe(aspect.sombre, aspect.encre, aspect.palette);
      this.map.setStyle(styleRiso(liberty as StyleSpecification, encre), { diff: false });
      await new Promise((prete) => this.map.once("style.load", prete));
      ajouterCouches(this.map, this.ville, this.zones, encre);
      for (const [source, features] of this.donnees) this.donner(source, features);
    }
    this.remettre();
  }

  /** Remet opacités, filtres et relief, que MapLibre oublie avec chaque nouveau style. */
  private remettre(): void {
    if (!this.map.getLayer("cameras")) return;
    for (const [couche, opacite] of Object.entries(opacitesZones(this.aspect.zones, this.estompe))) {
      for (const id of [couche, fondue(couche)]) this.map.setPaintProperty(id, "fill-opacity", opacite);
    }
    for (const id of ["zones-trait", fondue("zones-trait")]) this.map.setPaintProperty(id, "line-width", traitZones(this.aspect.zones));
    const camera = this.estompe ? 0.45 : 1;
    this.map.setPaintProperty("cameras", "circle-opacity", camera);
    this.map.setPaintProperty("cameras", "circle-stroke-opacity", camera);
    this.map.setPaintProperty("cameras-oeil", "icon-opacity", camera);
    this.map.setLayoutProperty("building-3d", "visibility", this.relief ? "visible" : "none");
    this.map.setFilter("lieux", filtreReperes(this.aspect, this.aspect.densite));
    const interieures = [...this.ville.fiches.values()].filter((f) => incertaine(f.camera)).map((f) => f.camera.id);
    const { points, champs } = couches(this.aspect, this.seule, interieures);
    const montrer = (couche: string, visible: boolean) => this.map.setLayoutProperty(couche, "visibility", visible ? "visible" : "none");
    for (const couche of ["cameras", "cameras-oeil"]) {
      montrer(couche, points.visible);
      this.map.setFilter(couche, points.filtre);
    }
    // Isolée, une caméra montre sa propre zone, telle quelle.
    const voulu = this.aspect.fondues && this.seule === null && champs.visible;
    if (voulu) this.demanderFonte(interieures);
    // Tant que le calcul n'est pas rendu, les zones restent dessinées une par une : jamais de carte sans zones.
    const fond = voulu && this.fonduPret;
    for (const id of [...ZONES.map(([couche]) => couche), "zones-trait"]) montrer(fondue(id), fond);
    for (const [couche, propre] of [...ZONES, ["zones-trait", null], ["zones-touche", null]] as [string, FilterSpecification | null][]) {
      montrer(couche, champs.visible && (!fond || couche === "zones-touche"));
      this.map.setFilter(couche, propre && champs.filtre ? (["all", propre, champs.filtre] as FilterSpecification) : (propre ?? champs.filtre));
    }
    for (const { id } of this.map.getStyle().layers) if (id.startsWith("highway-name")) montrer(id, this.aspect.noms);
  }

  private demanderFonte(dedans: string[]): void {
    const { zones, aspect: { prudentes, interieures } } = this;
    const deja = this.fonduPour;
    if (deja?.zones === zones && deja.prudentes === prudentes && deja.interieures === interieures) return;
    const demande = (this.fonduPour = { zones, prudentes, interieures });
    this.fonduPret = false;
    const vue = zoneVue(this.aspect, dedans);
    this.fonte = this.fondeur.fondre(zones.filter((z) => vue(z.properties))).then((surfaces) => {
      if (!surfaces || this.fonduPour !== demande) return;
      // L'ancienne adresse ne sert plus : sans ça, chaque changement garderait 10 Mo en mémoire.
      const avant = this.donnees.get("zones-fondues");
      if (typeof avant === "string") URL.revokeObjectURL(avant);
      this.donner("zones-fondues", URL.createObjectURL(surfaces));
      this.fonduPret = true;
      this.remettre();
    });
  }

  /** Les sources à citer changent avec les villes. */
  private mentionner(): void {
    const { attribution } = this.ville.paquet.manifest;
    if (this.mentions?.options.customAttribution === attribution) return;
    if (this.mentions) this.map.removeControl(this.mentions);
    this.mentions = new maplibregl.AttributionControl({ compact: true, customAttribution: attribution });
    this.map.addControl(this.mentions);
    // Lisibles à leur arrivée, puis repliées derrière le « i ».
    setTimeout(() => this.map.getContainer().querySelector(".maplibregl-ctrl-attrib")?.classList.remove("maplibregl-compact-show"), MENTIONS_MS);
  }

  /** N'affiche qu'une caméra et sa zone. null : toutes. */
  isoler(id: string | null): void {
    this.seule = id;
    this.remettre();
  }

  /** Rues nommées des tuiles chargées, pour dire ce que voit une caméra. */
  async rues(): Promise<Rue[]> {
    if (!this.map.areTilesLoaded()) await new Promise((ok) => this.map.once("idle", ok));
    return this.map.querySourceFeatures("openmaptiles", { sourceLayer: "transportation_name" }).flatMap(({ geometry, properties }) => {
      const nom = String(properties.name ?? "");
      if (geometry.type === "LineString") return [{ nom, trace: geometry.coordinates as LonLat[] }];
      return geometry.type === "MultiLineString" ? geometry.coordinates.map((trace) => ({ nom, trace: trace as LonLat[] })) : [];
    });
  }

  /** Redessine caméras et zones après une fusion avec les ajouts des membres, ou un changement de villes. */
  changerVille(ville: Ville): void {
    this.ville = ville;
    this.situer();
    this.map.getSource<GeoJSONSource>("hors-releve")?.setData(horsReleve(ville));
    this.mentionner();
    this.donner("cameras", pointsCameras(ville));
    this.remettre();
  }

  /** Seulement quand un doigt ou une souris bouge la carte, pas quand l'app la recadre. */
  surDeplacement(cb: () => void): void {
    this.map.on("move", (e) => {
      if (e.originalEvent) cb();
    });
  }

  /** Début et fin d'un geste sur la carte, pour dégager l'écran pendant ce temps. */
  surGeste(cb: (enCours: boolean) => void): void {
    this.map.on("dragstart", () => cb(true));
    this.map.on("moveend", () => cb(false));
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

  static async creer(conteneur: HTMLElement, ville: Ville, centre: LonLat, aspect: Aspect, surPanneDuFond: () => void): Promise<Carte> {
    const encre = encreDe(aspect.sombre, aspect.encre, aspect.palette);
    const map = new maplibregl.Map({
      container: conteneur,
      style: styleRiso(liberty as StyleSpecification, encre),
      center: centre,
      zoom: ZOOM_VILLE,
      minZoom: 11,
      attributionControl: false,
    });
    map.on("error", (e) => {
      if (import.meta.env.DEV) console.warn("carte :", e.error?.message);
      if ("sourceId" in e && e.sourceId === "openmaptiles") surPanneDuFond();
    });
    // « load » attend le fond de carte : s'il est en panne, les caméras doivent s'afficher quand même.
    await new Promise((prete) => map.once("style.load", prete));
    const zones = zonesAutour(ville, centre);
    ajouterCouches(map, ville, zones, encre);
    const carte = new Carte(map, ville, zones, aspect);
    carte.mentionner();
    if (import.meta.env.DEV) Object.assign(window, { __carte: carte });
    carte.remettre();
    // Au lancement on attend un peu, pour ne pas montrer l'empilement puis le remplacer.
    await Promise.race([carte.fonte, new Promise((ok) => setTimeout(ok, FONTE_MS))]);
    return carte;
  }

  /** Prévient de chaque appui, avec la caméra ou le lieu touché s'il y en a un. */
  surAppui(cb: (point: LonLat, fiche: FicheCamera | null, repere: Repere | null) => void): void {
    this.map.on("click", ({ point: { x, y }, lngLat }) => {
      const lieu: LonLat = [lngLat.lng, lngLat.lat];
      const boite: [[number, number], [number, number]] = [[x - TOUCHER_PX, y - TOUCHER_PX], [x + TOUCHER_PX, y + TOUCHER_PX]];
      const cameras = this.map.queryRenderedFeatures(boite, { layers: ["cameras", "cameras-oeil"] });
      const lieux = cameras.length ? [] : this.map.queryRenderedFeatures([[x - 4, y - 4], [x + 4, y + 4]], { layers: ["lieux"] });
      if (lieux.length && lieux[0].geometry.type === "Point") {
        const { geometry, properties } = lieux[0];
        return cb(lieu, null, { nom: nomRepere(properties), genre: genreDe(properties), couleur: familleDe(properties)!.couleur, point: geometry.coordinates as LonLat });
      }
      const zones = cameras.length ? cameras : this.map.queryRenderedFeatures([x, y], { layers: ["zones-touche"] });
      const fiches = zones.map((f) => this.ville.fiches.get(f.properties.id)!);
      // Plusieurs caméras se superposent souvent : la plus proche du doigt.
      fiches.sort((a, b) => distance(a.point, lieu) - distance(b.point, lieu));
      cb(lieu, fiches[0] ?? null, null);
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
    if (this.estompe === (traces !== null)) return;
    this.estompe = traces !== null;
    this.remettre();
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
    this.relief = actif;
    this.remettre();
    this.map.easeTo({ pitch: actif ? 50 : 0, bearing: actif ? -20 : 0, duration: 800 });
  }

  /** Marque un lieu touché ou choisi. */
  marquer(lieu: LonLat | null): void {
    this.donner("marque", lieu ? [point(lieu)] : []);
  }

  /** Sans vol : entre deux villes, la carte chargerait des centaines de kilomètres pour rien. */
  sauter(lieu: LonLat): void {
    this.map.jumpTo({ center: lieu, zoom: ZOOM_VILLE });
  }

  centre(): LonLat {
    const { lng, lat } = this.map.getCenter();
    return [lng, lat];
  }

  /** Cadre les points dans la partie de la carte que l'interface laisse visible. */
  cadrer(points: LonLat[], zoomMax = 18.2): void {
    const boite = points.reduce((b, p) => b.extend(p), new maplibregl.LngLatBounds(points[0], points[0]));
    const { clientWidth, clientHeight } = this.map.getContainer();
    const cadre = (id: string) => document.querySelector(id)!.getBoundingClientRect();
    const [feuille, menu, haut] = [cadre("#feuille"), cadre("#menu"), cadre("#haut")];
    const ouverte = feuille.height > 0;
    const aCote = ouverte && feuille.width < clientWidth * 0.7;
    const menuEnBas = menu.width > menu.height;
    const bas = ouverte && !aCote ? feuille.top : menuEnBas ? menu.top : clientHeight;
    this.map.fitBounds(boite, {
      // Le relief et l'orientation choisis restent : sans ça, un cadrage remettrait la carte à plat.
      pitch: this.map.getPitch(), bearing: this.map.getBearing(),
      maxZoom: zoomMax,
      padding: marges(clientWidth, clientHeight, {
        top: haut.bottom + 20,
        bottom: clientHeight - bas + 30,
        left: aCote ? feuille.right + 40 : menuEnBas ? 40 : menu.right + 40,
        right: aCote ? 80 : 40,
      }),
      duration: 800,
    });
  }

  /** Des objets, ou l'adresse d'un fichier GeoJSON. */
  private donner(source: string, features: Feature[] | string): void {
    this.donnees.set(source, features);
    // Entre deux thèmes la carte n'a plus de sources : la donnée attend, habiller() la remettra.
    this.map.getSource<GeoJSONSource>(source)?.setData(typeof features === "string" ? features : collection(features));
  }
}

const collection = (features: Feature[]): FeatureCollection => ({ type: "FeatureCollection", features });
const objet = (geometry: Geometry, properties = {}): Feature => ({ type: "Feature", properties, geometry });
const ligne = (coordinates: LonLat[], role = "") => objet({ type: "LineString", coordinates }, { role });
const point = (coordinates: LonLat, properties = {}) => objet({ type: "Point", coordinates }, properties);

const confiance = (...valeurs: (Zone["confiance"] | "contour")[]) => ["in", ["get", "confiance"], ["literal", valeurs]] as FilterSpecification;

/** Couches de zones et leur filtre : l'aplat, puis la trame, selon ce qu'on sait de la caméra. */
const ZONES: [string, FilterSpecification][] = [
  ["zones-prudent-fond", confiance("prudente")],
  ["zones-prudent", confiance("prudente")],
  ["zones-modele-fond", confiance("modele")],
  ["zones-modele", confiance("modele")],
  ["zones-connu", confiance("type_et_direction", "modele_et_direction")],
];

const fondue = (couche: string) => `${couche}-fondue`;

function ajouterCouches(map: maplibregl.Map, ville: Ville, zones: Zones, encre: Encre): void {
  for (const [nom, image] of dessins(encre)) map.addImage(nom, image, { pixelRatio: DENSITE });

  map.addSource("hors-releve", { type: "geojson", data: horsReleve(ville) });
  map.addSource("zones", { type: "geojson", data: collection(zones) });
  map.addSource("cameras", { type: "geojson", data: collection(pointsCameras(ville)) });
  for (const id of ["trajet", "reperes", "placer", "selection", "construction", "moi", "apercu", "marque", "zones-fondues"]) {
    map.addSource(id, { type: "geojson", data: collection([]) });
  }

  // Au-dessus des bâtiments, sous les noms de rue. Les flèches de sens unique, elles, viennent avant.
  const noms = map.getStyle().layers.find((l) => l.type === "symbol" && l.layout && "text-field" in l.layout)?.id;
  const role = (valeur: string) => ["==", ["get", "role"], valeur] as FilterSpecification;
  const rond = { "line-cap": "round", "line-join": "round" } as const;

  map.addLayer({ id: "eau-trame", type: "fill", source: "openmaptiles", "source-layer": "water", paint: { "fill-pattern": "trame-eau" } }, noms);
  // Sans ce voile, une rue jamais relevée ressemblerait à une rue sans caméra.
  map.addLayer({ id: "hors-releve", type: "fill", source: "hors-releve", paint: { "fill-color": encre.voile, "fill-opacity": 0.38 } }, noms);
  map.addLayer({ id: "hors-releve-texte", type: "symbol", source: "hors-releve",
    layout: { "symbol-placement": "line", "symbol-spacing": 260, "text-field": "caméras non relevées au-delà", "text-font": ["Noto Sans Bold"], "text-size": 12 },
    paint: { "text-color": encre.nuit, "text-halo-color": encre.papier, "text-halo-width": 2 } });

  // Chaque zone tramée porte un fond translucide : deux zones superposées foncent, comme en riso.
  const peintures: Record<string, Record<string, string>> = {
    "zones-prudent": { "fill-pattern": "trame-grosse" },
    "zones-modele": { "fill-pattern": "trame-fine" },
  };
  for (const [source, nommer] of [["zones", (id: string) => id], ["zones-fondues", fondue]] as const) {
    for (const [id, filter] of ZONES) {
      map.addLayer({ id: nommer(id), type: "fill", source, filter, paint: peintures[id] ?? { "fill-color": encre.zone } }, noms);
    }
    map.addLayer({ id: nommer("zones-trait"), type: "line", source, ...(source === "zones" ? {} : { filter: confiance("contour") }),
      layout: { "line-join": "round" }, paint: { "line-color": encre.zone } }, noms);
  }
  // Transparente : toucher une zone ouvre la caméra qui la produit, quelle que soit sa trame.
  map.addLayer({ id: "zones-touche", type: "fill", source: "zones", paint: { "fill-opacity": 0 } }, noms);

  // Le relief passe devant les zones : un immeuble cache ce qui est derrière lui, comme en vrai.
  map.moveLayer("building-3d", noms);

  // Sous les noms de rue en cas de conflit : on lit d'abord où l'on est.
  map.addLayer({ id: "lieux", type: "symbol", source: "openmaptiles", "source-layer": "poi", minzoom: 14.5,
    layout: {
      "icon-image": EXPRESSION_IMAGE,
      "icon-size": zoom(14.5, 0.62, 17, 0.88, 19, 1.1),
      "text-field": ["step", ["zoom"], "", 16.4, ["coalesce", ["get", "name"], ""]],
      "text-font": ["Noto Sans Bold"], "text-size": 11.5, "text-anchor": "top", "text-offset": [0, 1], "text-max-width": 8,
      "text-optional": true, "icon-padding": 4, "symbol-sort-key": ["coalesce", ["get", "rank"], 99],
    },
    paint: { "text-color": encre.nuit, "text-halo-color": encre.papier, "text-halo-width": 1.6, "icon-opacity": zoom(14.5, 0, 15, 1) } }, noms);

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

  // De loin un point, de près un œil tourné du côté où elle regarde. Blanc : on n'est pas sûr qu'elle filme ici.
  map.addLayer({ id: "cameras", type: "circle", source: "cameras", maxzoom: 16,
    paint: {
      "circle-radius": zoom(13, 1.8, 16, 5.2),
      "circle-color": ["case", ["get", "sure"], encre.zone, encre.papier],
      "circle-stroke-color": encre.nuit,
      "circle-stroke-width": zoom(13, 0.6, 16, 1.8),
    } });
  map.addLayer({ id: "cameras-oeil", type: "symbol", source: "cameras", minzoom: 16,
    layout: {
      "icon-image": ["case", ["!", ["get", "sure"]], "camera-doute", ["has", "cap"], "camera-oriente", "camera-tout"],
      "icon-rotate": ["coalesce", ["get", "cap"], 0], "icon-rotation-alignment": "map", "icon-pitch-alignment": "viewport",
      "icon-size": zoom(16, 0.52, 17.5, 0.8, 19, 1.1), "icon-allow-overlap": true, "icon-ignore-placement": true,
    } });

  map.addLayer({ id: "marque", type: "circle", source: "marque",
    paint: { "circle-radius": 20, "circle-color": "transparent", "circle-stroke-color": encre.bleu, "circle-stroke-width": 4 } });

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
  // Blanc puis sombre autour du bleu : le point se détache du rose, des rues et des toits, de jour comme de nuit.
  map.addLayer({ id: "moi-halo", type: "circle", source: "moi",
    paint: { "circle-radius": 26, "circle-color": encre.bleu, "circle-opacity": 0.2, "circle-stroke-color": encre.bleu, "circle-stroke-width": 2, "circle-stroke-opacity": 0.9 } });
  map.addLayer({ id: "moi-bord", type: "circle", source: "moi",
    paint: { "circle-radius": 15.5, "circle-color": "#1C1B33" } });
  map.addLayer({ id: "moi", type: "circle", source: "moi",
    paint: { "circle-radius": 9.5, "circle-color": BLEU_MOI, "circle-stroke-color": "#FFFFFF", "circle-stroke-width": 4 } });

}

/** Zones de la ville la plus proche d'un lieu. */
export function zonesAutour({ paquet }: Pick<Ville, "paquet">, lieu: LonLat): Zones {
  const ici = villeProche(lieu);
  return paquet.zones.features.filter(({ geometry: g }) => villeProche((g.type === "Polygon" ? g.coordinates[0][0] : g.coordinates[0][0][0]) as LonLat) === ici);
}

const pointsCameras = (ville: Ville): Feature[] =>
  [...ville.fiches.values()].map(({ camera, point: p, zone }) =>
    point(p, {
      id: camera.id,
      sure: !incertaine(camera) && zone !== null,
      // Un cap seulement si la zone en tient compte : une direction jugée fausse ne doit pas se voir.
      ...(zone?.angle_deg != null && camera.direction !== null && { cap: camera.direction }),
    }));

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
