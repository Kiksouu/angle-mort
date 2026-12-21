"""La ville vue par un piéton : réseau de marche, bâtiments et espace public, en Lambert-93."""

import math
from dataclasses import dataclass

import networkx as nx
import osmnx
import requests
import shapely
from shapely import LineString, MultiPolygon, Point, Polygon

from .osm import USER_AGENT, ErreurSource

L93 = "EPSG:2154"
LARGEUR_RUE_M = 4
# On voit dessous ou à travers : ils ne coupent pas la vue.
TOITS_OUVERTS = {"roof", "carport", "canopy", "no"}
AIRES_PUBLIQUES = {"place": "square", "highway": "pedestrian", "leisure": "park"}


@dataclass(frozen=True)
class Noeud:
    id: int
    x: float
    y: float


@dataclass(frozen=True)
class Troncon:
    id: int
    u: int
    v: int
    geom: LineString
    longueur_m: float
    nom: str | None = None


def contour(codes_insee: list[str]) -> Polygon | MultiPolygon:
    """Contour officiel des communes, en Lambert-93 (geo.api.gouv.fr)."""
    communes = []
    for code in codes_insee:
        try:
            reponse = requests.get(
                f"https://geo.api.gouv.fr/communes/{code}",
                params={"format": "geojson", "geometry": "contour"},
                headers={"User-Agent": USER_AGENT}, timeout=60,
            )
            reponse.raise_for_status()
            communes.append(shapely.geometry.shape(reponse.json()["geometry"]))
        except (requests.RequestException, KeyError, ValueError) as exc:
            raise ErreurSource(f"contour de la commune {code} indisponible : {exc}") from exc
    union = shapely.union_all(communes)
    return osmnx.projection.project_geometry(union, to_crs=L93)[0]


def elargir(contour_l93, marge_m: float):
    """Périmètre élargi, en WGS84, pour interroger les sources."""
    elargi = contour_l93.buffer(marge_m).simplify(5)
    return osmnx.projection.project_geometry(elargi, crs=L93, to_latlong=True)[0]


def reseau_pieton(perimetre) -> tuple[list[Noeud], list[Troncon]]:
    graphe = osmnx.graph_from_polygon(perimetre, network_type="walk")
    return troncons_depuis_graphe(osmnx.projection.project_graph(graphe, to_crs=L93))


def troncons_depuis_graphe(graphe: nx.MultiDiGraph) -> tuple[list[Noeud], list[Troncon]]:
    simple = osmnx.convert.to_undirected(graphe)
    noeuds = {id_: Noeud(id_, d["x"], d["y"]) for id_, d in simple.nodes(data=True)}
    troncons = []
    for u, v, donnees in simple.edges(data=True):
        depart, arrivee = (noeuds[u].x, noeuds[u].y), (noeuds[v].x, noeuds[v].y)
        geom = donnees.get("geometry") or LineString([depart, arrivee])
        if math.dist(geom.coords[0], depart) > math.dist(geom.coords[-1], depart):
            geom = geom.reverse()
        troncons.append(Troncon(len(troncons), u, v, geom, geom.length, nom_de_rue(donnees.get("name"))))
    return list(noeuds.values()), troncons


def batiments(perimetre) -> tuple[list[Polygon], list[Polygon]]:
    """Tous les bâtiments, et ceux qui arrêtent la vue."""
    objets = osmnx.features_from_polygon(perimetre, {"building": True}).to_crs(L93)
    opaques = [bloque_la_vue(tags) for tags in objets.drop(columns="geometry").to_dict("records")]
    return _polygones(objets), _polygones(objets[opaques])


def bloque_la_vue(tags: dict) -> bool:
    souterrain = tags.get("location") == "underground" or str(tags.get("layer")).startswith("-")
    return tags.get("building") not in TOITS_OUVERTS and not souterrain


def aires_publiques(perimetre) -> tuple[list[Polygon], list[tuple[str, Point]]]:
    """Places, parcs et zones piétonnes ouverts à tous, et le point de ceux qui ont un nom."""
    objets = osmnx.features_from_polygon(perimetre, AIRES_PUBLIQUES).to_crs(L93)
    fiches = objets.drop(columns="geometry").to_dict("records")
    points = objets.geometry.representative_point()
    places = [
        (f["name"], p) for f, p in zip(fiches, points)
        if isinstance(f.get("name"), str) and est_public(f)
    ]
    return _polygones(objets[[est_public(f) for f in fiches]]), places


def est_public(tags: dict) -> bool:
    return tags.get("access") not in ("private", "no")


def nom_de_rue(valeur: str | list[str] | None) -> str | None:
    """osmnx rend une liste quand il fusionne des tronçons de noms différents."""
    return valeur[0] if isinstance(valeur, list) else valeur


def lieux(troncons: list[Troncon], places: list[tuple[str, Point]]) -> list[tuple[str, float, float]]:
    """Un point par nom : la place, sinon le milieu du plus long tronçon de la rue."""
    points = {}
    for t in sorted(troncons, key=lambda t: t.longueur_m):
        if t.nom:
            points[t.nom] = t.geom.interpolate(0.5, normalized=True)
    points |= dict(places)
    return [(nom, p.x, p.y) for nom, p in sorted(points.items())]


def _polygones(objets) -> list[Polygon]:
    parties = shapely.get_parts(shapely.make_valid(objets.geometry.values))
    parties = shapely.get_parts(parties)  # make_valid peut rendre des collections
    return [g for g in parties if g.geom_type == "Polygon" and g.area > 0]


def espace_public(
    aires: list[Polygon], troncons: list[Troncon], batiments: list[Polygon]
) -> Polygon | MultiPolygon:
    rues = shapely.buffer([t.geom for t in troncons], LARGEUR_RUE_M)
    public = shapely.union_all([*aires, *rues])
    return public.difference(shapely.union_all(batiments))
