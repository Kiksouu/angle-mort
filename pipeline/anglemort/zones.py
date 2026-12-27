"""Zone de vision d'une caméra, coupée par les bâtiments (visibilité en 2D)."""

from dataclasses import replace

import numpy as np
import shapely
from shapely import LineString, MultiPolygon, Point, Polygon, STRtree

from .geo import vers_l93
from .modele import Camera
from .vision import Defauts, ModeleCamera, ParametresVision, parametres

# Un bâtiment à moins de cette distance du point porte la caméra.
PORTEUR_M = 1.5
# Le point OSM tombe souvent un peu dans le mur : le porteur ne bloque qu'au-delà de cette profondeur.
PROFONDEUR_PORTEUR_M = 3.0
# Pour voir la rue depuis un point dans le mur, on repart juste devant la façade.
DEVANT_FACADE_M = 0.2
# En dessous de cette part visible, la direction et les murs se contredisent.
PART_VISIBLE_MIN = 0.1


class Batiments:
    def __init__(self, emprises: list[Polygon]):
        self._emprises = np.array(emprises, dtype=object)
        self._index = STRtree(emprises)

    def proches(self, origine: Point, portee_m: float) -> np.ndarray:
        return self._emprises[self._index.query(origine, predicate="dwithin", distance=portee_m)]


def zone(
    origine: tuple[float, float],
    direction: float | None,
    p: ParametresVision,
    batiments: Batiments,
    pas_deg: float = 1.0,
) -> Polygon:
    """Ce que la caméra peut voir. Dans le doute sur le point OSM, la plus grande zone."""
    disque = p.angle_deg is None or p.angle_deg >= 360
    if disque:
        caps = np.arange(0, 360, pas_deg)
    else:
        demi = p.angle_deg / 2
        caps = np.linspace(direction - demi, direction + demi, int(np.ceil(p.angle_deg / pas_deg)) + 1)

    point = Point(origine)
    proches = batiments.proches(point, p.portee_m)
    # Une caméra orientée ne vise pas son propre mur : s'il est devant elle, c'est le point OSM
    # qui est mal placé. Sans orientation, le porteur cache la rue de derrière.
    vue = _balayer(point, caps, p.portee_m, _sans_porteur(proches, point, transparent=not disque), disque)
    facade = _devant_facade(point, None if disque else direction, proches)
    if facade is None:
        return vue
    return shapely.union(vue, _balayer(facade, caps, p.portee_m, shapely.union_all(proches), disque))


def zone_camera(
    camera: Camera, catalogue: dict[str, ModeleCamera], defauts: Defauts, batiments: Batiments
) -> tuple[Polygon, ParametresVision]:
    """Zone et paramètres retenus. Une direction face à un mur est tenue pour fausse."""
    origine = vers_l93(camera.lon, camera.lat)
    p = parametres(camera, catalogue, defauts)
    vue = zone(origine, camera.direction, p, batiments)
    if p.angle_deg is not None:
        entiere = np.pi * p.portee_m**2 * p.angle_deg / 360
        if vue.area < PART_VISIBLE_MIN * entiere:
            p = parametres(replace(camera, direction=None), catalogue, defauts)
            vue = zone(origine, None, p, batiments)
    return vue, p


def _sans_porteur(proches: np.ndarray, point: Point, transparent: bool):
    """Union de ce qui arrête la vue, en tenant compte du bâtiment qui porte la caméra."""
    porteurs = shapely.distance(proches, point) < PORTEUR_M
    if transparent:
        return shapely.union_all(proches[~porteurs])
    coeurs = shapely.buffer(proches[porteurs], -PROFONDEUR_PORTEUR_M)
    coeurs = coeurs[~shapely.intersects(coeurs, point)]
    return shapely.union_all(np.concatenate([proches[~porteurs], coeurs]))


def _devant_facade(point: Point, direction: float | None, proches: np.ndarray) -> Point | None:
    """Si le point est dans un pâté de maisons, le point juste devant sa façade."""
    pates = shapely.get_parts(shapely.union_all(proches))
    pates = pates[shapely.contains_properly(pates, point)]
    if len(pates) == 0:
        return None
    murs = pates[0].boundary
    if direction is not None:
        vers = np.array([np.sin(np.radians(direction)), np.cos(np.radians(direction))])
        bout = np.array(point.coords[0]) + vers * PROFONDEUR_PORTEUR_M
        sortie = shapely.intersection(LineString([point, bout]), murs)
        if not sortie.is_empty:
            return Point(np.array(point.coords[0]) + vers * (point.distance(sortie) + DEVANT_FACADE_M))
    trajet = shapely.shortest_line(point, murs)
    depart, mur = np.array(trajet.coords)
    return Point(mur + (mur - depart) / trajet.length * DEVANT_FACADE_M)


def _balayer(centre: Point, caps: np.ndarray, portee_m: float, obstacles, disque: bool) -> Polygon:
    """Un rayon par cap, arrêté au premier obstacle."""
    c = np.array(centre.coords[0])
    unites = np.column_stack([np.sin(np.radians(caps)), np.cos(np.radians(caps))])
    bouts = c + unites * portee_m
    rayons = shapely.linestrings(np.stack([np.broadcast_to(c, bouts.shape), bouts], axis=1))
    # La distance à une intersection vide est NaN : le rayon va alors jusqu'à la portée.
    longueurs = np.fmin(shapely.distance(centre, shapely.intersection(rayons, obstacles)), portee_m)
    contour = c + unites * longueurs[:, None]
    if not disque:
        contour = np.vstack([c, contour])
    return _surface(Polygon(contour))


def _surface(contour: Polygon) -> Polygon | MultiPolygon:
    """Le contour réparé. Deux rayons confondus laissent un trait sans surface, que l'app ne sait pas lire."""
    morceaux = shapely.get_parts(shapely.make_valid(contour))
    return shapely.union_all(morceaux[shapely.area(morceaux) > 0])
