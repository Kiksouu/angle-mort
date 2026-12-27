import math

import pytest
from shapely import Point, Polygon, box

from anglemort.geo import vers_l93, vers_wgs84
from anglemort.modele import Camera
from anglemort.vision import Defauts, ParametresVision
from anglemort.zones import Batiments, _surface, zone, zone_camera


def disque(portee=30):
    return ParametresVision(None, portee, "prudente")


def secteur(angle=70, portee=35):
    return ParametresVision(angle, portee, "type_et_direction")


def test_projection_aller_retour():
    x, y = vers_l93(5.7275, 45.1905)
    assert 910_000 < x < 918_000 and 6_455_000 < y < 6_462_000
    assert vers_wgs84(x, y) == pytest.approx((5.7275, 45.1905), abs=1e-7)


def test_disque_sans_batiment_a_la_bonne_aire():
    z = zone((0, 0), None, disque(30), Batiments([]))
    assert z.area == pytest.approx(math.pi * 30**2, rel=0.01)


@pytest.mark.parametrize("cap,devant", [(0, (0, 20)), (90, (20, 0)), (180, (0, -20)), (270, (-20, 0))])
def test_secteur_suit_la_boussole(cap, devant):
    z = zone((0, 0), cap, secteur(), Batiments([]))
    assert z.contains(Point(devant))
    assert not z.contains(Point(-devant[0], -devant[1]))
    assert z.area == pytest.approx(math.pi * 35**2 * 70 / 360, rel=0.01)


def test_batiment_coupe_la_vue():
    z = zone((0, 0), 90, secteur(), Batiments([box(10, -50, 20, 50)]))
    assert z.contains(Point(5, 0)) and not z.contains(Point(30, 0))


def test_batiment_etroit_ne_cache_que_son_ombre():
    z = zone((0, 0), None, disque(30), Batiments([box(10, -2, 12, 2)]))
    assert not z.contains(Point(20, 0)) and z.contains(Point(0, 20))


def test_batiment_porteur_ne_bloque_pas_vers_l_exterieur():
    porteur = box(-10, -10, 0, 10)  # la caméra est sur sa façade est
    z = zone((0, 0), 90, secteur(), Batiments([porteur]))
    assert z.contains(Point(20, 0))


def test_point_cartographie_un_peu_dans_le_mur():
    z = zone((-1, 0), 90, secteur(), Batiments([box(-20, -10, 0, 10)]))
    assert z.contains(Point(20, 0))


def test_porteur_cache_la_rue_de_derriere():
    porteur = box(-15, -40, 0, 40)
    z = zone((0, 0), None, disque(30), Batiments([porteur]))
    assert z.contains(Point(20, 0)) and not z.contains(Point(-20, 0))


def test_point_au_coeur_d_un_batiment_garde_une_zone_entiere():
    z = zone((0, 0), None, disque(30), Batiments([box(-10, -10, 10, 10)]))
    assert z.contains(Point(25, 0))


def test_direction_connue_traverse_le_porteur():
    # Point OSM posé du mauvais côté du mur : la caméra ne filme pas son propre bâtiment.
    porteur = box(0, -10, 15, 10)
    z = zone((1, 0), 90, secteur(), Batiments([porteur]))
    assert z.contains(Point(30, 0))


def rangee_de_maisons():
    """Trois maisons mitoyennes, façades au sud sur y = 0."""
    return Batiments([box(x, 0, x + 10, 12) for x in (-15, -5, 5)])


@pytest.mark.parametrize("p,direction", [(disque(40), None), (secteur(176, 40), 180)])
def test_camera_un_peu_dans_le_mur_voit_le_trottoir_de_sa_rangee(p, direction):
    z = zone((0, 1), direction, p, rangee_de_maisons())
    assert z.contains(Point(15, -1.5)) and z.contains(Point(-15, -1.5))


def camera(**champs):
    lon, lat = vers_wgs84(*ICI)
    return Camera(id="c", source="osm", lon=lon, lat=lat, **champs)


ICI = (914_000.0, 6_457_000.0)
D = Defauts(False, {"fixe": 70}, {"fixe": 35, "dome": 30}, 10)


def test_direction_contredite_par_un_mur_donne_un_disque_prudent():
    x, y = ICI
    mur = box(x + 2.75, y - 40, x + 12, y + 40)
    z, p = zone_camera(camera(type="fixe", direction=90), {}, D, Batiments([mur]))
    assert (p.confiance, p.angle_deg, p.portee_m) == ("prudente", None, 45)
    assert z.contains(Point(x - 30, y))


def test_direction_plausible_gardee():
    z, p = zone_camera(camera(type="fixe", direction=90), {}, D, Batiments([]))
    assert p.confiance == "type_et_direction" and z.contains(Point(ICI[0] + 20, ICI[1]))


def test_un_trait_sans_surface_est_retire():
    vue = _surface(Polygon([(0, 0), (0, 30), (0, 0), (30, 0), (30, 10)]))
    assert vue.geom_type == "Polygon" and vue.area == pytest.approx(150)
