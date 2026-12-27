import json
from pathlib import Path

import pytest
from shapely import box

from anglemort import osm
from anglemort.osm import ErreurSource, cameras_depuis_overpass, telecharger_overpass

ECHANTILLON = json.loads(
    (Path(__file__).parent / "fixtures" / "overpass_echantillon.json").read_text(encoding="utf-8")
)

PERIMETRE = box(5.70, 45.15, 5.71, 45.16)


def par_id(id_):
    return next(c for c in cameras_depuis_overpass(ECHANTILLON) if c.id == id_)


def test_garde_seulement_exterieur():
    ids = {c.id for c in cameras_depuis_overpass(ECHANTILLON)}
    assert ids == {"osm-node-1", "osm-node-2", "osm-way-555", "osm-node-5"}


def test_way_prend_son_centre():
    cam = par_id("osm-way-555")
    assert (cam.lon, cam.lat) == (5.7281, 45.1911)


def test_correspondance_des_types():
    assert par_id("osm-node-1").type == "fixe"
    assert par_id("osm-node-2").type == "dome"
    assert par_id("osm-way-555").type == "rotative"
    assert par_id("osm-node-5").type == "inconnu"


def test_champs_lus_et_valeurs_par_defaut():
    cam = par_id("osm-node-1")
    assert (cam.direction, cam.support, cam.operateur, cam.modele_id) == (120.0, "mur", None, None)
    assert (cam.source, cam.statut, cam.confiance_position) == ("osm", "a_confirmer", "point")


class Reponse:
    def __init__(self, status_code, corps):
        self.status_code, self._corps = status_code, corps

    def json(self):
        if self._corps is None:
            raise ValueError("pas du JSON")
        return self._corps


@pytest.mark.parametrize("reponse", [
    Reponse(504, None),
    Reponse(200, None),
    Reponse(200, {"message": "occupé"}),
    Reponse(200, {"elements": [], "remark": "runtime error: Query timed out"}),
])
def test_reponse_inutilisable_leve_une_erreur(monkeypatch, reponse):
    monkeypatch.setattr(osm.requests, "post", lambda *a, **k: reponse)
    with pytest.raises(ErreurSource):
        telecharger_overpass(PERIMETRE, essais=1)


def test_requete_porte_sur_le_perimetre_demande(monkeypatch):
    envoyees = []

    def post(url, data, **k):
        envoyees.append(data["data"])
        return Reponse(200, {"elements": []})

    monkeypatch.setattr(osm.requests, "post", post)
    telecharger_overpass(PERIMETRE)
    assert 'poly:"' in envoyees[0] and "45.15 5.7" in envoyees[0]


def test_camera_sans_tag_surveillance_gardee_en_doute():
    noeud = {"type": "node", "id": 9, "lon": 5.7, "lat": 45.2, "tags": {"man_made": "surveillance"}}
    assert cameras_depuis_overpass({"elements": [noeud]})[0].exterieur_sur is False
    assert par_id("osm-node-1").exterieur_sur is True


def noeud(id_, **tags):
    return {"type": "node", "id": id_, "lon": 5.7, "lat": 45.2, "tags": {"man_made": "surveillance"} | tags}


def test_camera_de_circulation_gardee_vigile_et_interieur_ecartes():
    cameras = cameras_depuis_overpass({"elements": [
        noeud(1, surveillance="traffic"), noeud(2, surveillance="private"),
        noeud(3, surveillance="indoor"), noeud(4, **{"surveillance:type": "guard"}),
    ]})
    assert [(c.id, c.exterieur_sur) for c in cameras] == [("osm-node-1", True), ("osm-node-2", False)]


def test_camera_hors_service_ecartee():
    hors_service = {"disused:man_made": "surveillance", "surveillance:type": "camera"}
    assert cameras_depuis_overpass({"elements": [{"type": "node", "id": 1, "lon": 5.7, "lat": 45.2, "tags": hors_service}]}) == []


def test_camera_peut_etre_disparue_signalee():
    [c] = cameras_depuis_overpass({"elements": [noeud(1, fixme="Cette caméra n'est peut-être plus présente")]})
    assert c.presence_sure is False


def test_second_serveur_quand_le_premier_ne_repond_pas(monkeypatch):
    def get(url, **k):
        if "overpass-api.de" in url:
            raise osm.requests.ConnectionError
        return type("R", (), {"ok": True})

    monkeypatch.setattr(osm.requests, "get", get)
    assert osm.overpass_disponible() == "https://overpass.private.coffee/api"
