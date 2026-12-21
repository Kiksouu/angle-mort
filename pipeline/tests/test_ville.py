import networkx as nx
import pytest
from shapely import LineString, Point, box

from anglemort.ville import (
    Troncon, bloque_la_vue, espace_public, est_public, lieux, nom_de_rue, troncons_depuis_graphe,
)


def graphe():
    """Trois carrefours : 1-2 droite, 2-3 courbe, 1-2 par une rue parallèle, chacune en aller et retour."""
    g = nx.MultiDiGraph(crs="EPSG:2154")
    for id_, x, y in [(1, 0, 0), (2, 100, 0), (3, 100, 100)]:
        g.add_node(id_, x=x, y=y)
    courbe = LineString([(100, 0), (120, 50), (100, 100)])
    parallele = LineString([(0, 0), (50, 30), (100, 0)])
    g.add_edge(1, 2, osmid=10, length=100.0)
    g.add_edge(2, 1, osmid=10, length=100.0)
    g.add_edge(2, 3, osmid=20, length=courbe.length, geometry=courbe)
    g.add_edge(3, 2, osmid=20, length=courbe.length, geometry=courbe.reverse())
    g.add_edge(1, 2, osmid=30, length=parallele.length, geometry=parallele)
    g.add_edge(2, 1, osmid=30, length=parallele.length, geometry=parallele.reverse())
    return g


def test_aller_et_retour_ne_font_qu_un_troncon_et_les_paralleles_restent():
    noeuds, troncons = troncons_depuis_graphe(graphe())
    assert {n.id for n in noeuds} == {1, 2, 3}
    assert len(troncons) == 3
    assert len({t.id for t in troncons}) == 3


def test_arete_sans_geometrie_prend_la_droite_entre_ses_noeuds():
    noeuds, troncons = troncons_depuis_graphe(graphe())
    positions = {n.id: (n.x, n.y) for n in noeuds}
    droite = next(t for t in troncons if len(t.geom.coords) == 2)
    assert list(droite.geom.coords) == [positions[droite.u], positions[droite.v]]


def test_geometrie_va_de_u_vers_v_et_donne_la_longueur():
    noeuds, troncons = troncons_depuis_graphe(graphe())
    positions = {n.id: (n.x, n.y) for n in noeuds}
    for t in troncons:
        assert (t.geom.coords[0], t.geom.coords[-1]) == (positions[t.u], positions[t.v])
        assert t.longueur_m == pytest.approx(t.geom.length)


def test_espace_public_places_et_rues_sans_les_batiments():
    _, troncons = troncons_depuis_graphe(graphe())
    espace = espace_public([box(200, 0, 250, 50)], troncons, [box(200, 0, 210, 50)])
    assert espace.contains(Point(230, 25))      # la place
    assert not espace.contains(Point(205, 25))  # le bâtiment posé dessus
    assert espace.contains(Point(50, 3))        # la rue, élargie de 4 m
    assert not espace.contains(Point(50, -6))


@pytest.mark.parametrize("tags,attendu", [
    ({"building": "yes"}, True),
    ({"building": "house", "layer": "1"}, True),
    ({"building": "yes", "layer": float("nan")}, True),
    ({"building": "roof"}, False),
    ({"building": "carport"}, False),
    ({"building": "canopy"}, False),
    ({"building": "no"}, False),
    ({"building": "yes", "location": "underground"}, False),
    ({"building": "garage", "layer": "-1"}, False),
])
def test_on_voit_sous_un_toit_ouvert(tags, attendu):
    assert bloque_la_vue(tags) is attendu


@pytest.mark.parametrize("tags,attendu", [
    ({"leisure": "park"}, True), ({"leisure": "park", "access": "private"}, False),
    ({"leisure": "park", "access": "no"}, False), ({"leisure": "park", "access": float("nan")}, True),
])
def test_parc_prive_ecarte(tags, attendu):
    assert est_public(tags) is attendu


@pytest.mark.parametrize("valeur,attendu", [
    ("Rue Vicat", "Rue Vicat"), (["Rue Vicat", "Rue Expilly"], "Rue Vicat"), (None, None),
])
def test_nom_de_rue(valeur, attendu):
    assert nom_de_rue(valeur) == attendu


def test_une_rue_coupee_en_troncons_donne_un_seul_lieu_pose_sur_elle():
    a = Troncon(0, 1, 2, LineString([(0, 0), (10, 0)]), 10.0, "Rue Vicat")
    b = Troncon(1, 2, 3, LineString([(10, 0), (90, 0)]), 80.0, "Rue Vicat")
    sans_nom = Troncon(2, 3, 4, LineString([(90, 0), (99, 0)]), 9.0)
    [(nom, x, y)] = lieux([a, b, sans_nom], [])
    assert (nom, x, y) == ("Rue Vicat", 50, 0)


def test_les_places_nommees_passent_avant_les_rues_du_meme_nom():
    rue = Troncon(0, 1, 2, LineString([(0, 0), (10, 0)]), 10.0, "Place Grenette")
    assert lieux([rue], [("Place Grenette", Point(3, 7)), ("Jardin de Ville", Point(1, 1))]) == [
        ("Jardin de Ville", 1, 1), ("Place Grenette", 3, 7)]
