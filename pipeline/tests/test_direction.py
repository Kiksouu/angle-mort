import pytest

from anglemort.osm import cameras_depuis_overpass, lire_direction


@pytest.mark.parametrize("entree,attendu", [
    ("120", 120.0), ("NE", 45.0), ("nne", 22.5), ("45;90", 45.0), ("45-90", 45.0),
    ("370", 10.0), ("-30", 330.0), ("  ", None), ("abc", None), (None, None),
    ("360", 0.0), ("nan", None), ("inf", None), ("N-E", 0.0), (" 90 ; 180", 90.0),
])
def test_lire_direction(entree, attendu):
    assert lire_direction(entree) == attendu


def test_direction_cardinale_dans_une_camera():
    noeud = {"type": "node", "id": 9, "lon": 5.7, "lat": 45.2,
             "tags": {"surveillance": "outdoor", "direction": "SW"}}
    assert cameras_depuis_overpass({"elements": [noeud]})[0].direction == 225.0
