import pytest
from shapely import LineString, Point, Polygon, box

from anglemort.exposition import cameras_qui_comptent, exposition, union_zones, zones_non_couvertes
from anglemort.modele import Camera
from anglemort.ville import Troncon


def cam(id_="c", **champs):
    return Camera(id=id_, source="osm", lon=5.7, lat=45.2, **champs)


def troncon(*points, id_=1):
    geom = LineString(points)
    return Troncon(id_, 1, 2, geom, geom.length)


def test_masquees_retirees_et_sites_ne_comptent_pas():
    cams = [cam("a", statut="masquee"), cam("b", statut="retiree"),
            cam("c", confiance_position="site"), cam("d"), cam("e", statut="verifiee")]
    assert [c.id for c in cameras_qui_comptent(cams)] == ["d", "e"]


def test_chevauchement_compte_une_fois():
    u = union_zones([box(0, -5, 10, 5), box(5, -5, 15, 5)])
    assert exposition([troncon((-10, 0), (30, 0))], u) == {1: pytest.approx(15.0)}


def test_exposition_jamais_superieure_a_la_longueur():
    u = union_zones([box(-100, -100, 100, 100)])
    t = troncon((0, 0), (10.04, 0))
    assert exposition([t], u)[1] <= t.longueur_m


def test_troncon_hors_zone_et_ville_sans_camera():
    t = troncon((50, 0), (60, 0))
    assert exposition([t], union_zones([box(0, 0, 10, 10)])) == {1: 0.0}
    assert exposition([t], union_zones([])) == {1: 0.0}


def test_zone_invalide_reparee():
    noeud_papillon = Polygon([(0, 0), (10, 10), (10, 0), (0, 10)])
    assert union_zones([noeud_papillon]).area == pytest.approx(50.0)


def test_zone_non_couverte():
    reste = zones_non_couvertes(box(0, 0, 20, 10), union_zones([box(0, 0, 10, 10)]))
    assert reste.area == pytest.approx(100.0)
    assert reste.geom_type == "MultiPolygon"


def test_miettes_retirees():
    espace = box(0, 0, 21, 1).union(box(100, 0, 110, 10))
    reste = zones_non_couvertes(espace, union_zones([box(0, 0, 20, 1)]))
    assert reste.area == pytest.approx(100.0) and not reste.contains(Point(20.5, 0.5))
