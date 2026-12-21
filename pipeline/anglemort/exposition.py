"""Ce que les caméras filment de la ville (conception, sections 5.4, 6.2 et 6.3)."""

import math

import shapely
from shapely import MultiPolygon, Polygon

from .modele import Camera
from .ville import Troncon

SURFACE_MIN_M2 = 4


def cameras_qui_comptent(cameras: list[Camera]) -> list[Camera]:
    return [
        c for c in cameras
        if c.statut not in ("masquee", "retiree") and c.confiance_position == "point"
    ]


def union_zones(zones: list[Polygon]) -> Polygon | MultiPolygon:
    return shapely.union_all(shapely.make_valid(zones))


def exposition(troncons: list[Troncon], union: Polygon | MultiPolygon) -> dict[int, float]:
    """Mètres filmés de chaque tronçon, au décimètre, jamais plus que sa longueur."""
    # Découper l'union en morceaux indexés : bien plus rapide que chaque rue contre toute la ville.
    morceaux = shapely.get_parts(union)
    index = shapely.STRtree(morceaux)
    filmes = {}
    for t in troncons:
        proches = morceaux[index.query(t.geom, predicate="intersects")]
        metres = sum(shapely.length(shapely.intersection(t.geom, proches)))
        filmes[t.id] = min(round(metres, 1), math.floor(t.longueur_m * 10) / 10)
    return filmes


def zones_non_couvertes(espace, union) -> MultiPolygon:
    parties = shapely.get_parts(espace.difference(union))
    return MultiPolygon([p for p in parties if p.geom_type == "Polygon" and p.area >= SURFACE_MIN_M2])
