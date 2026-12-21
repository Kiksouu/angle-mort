import json

from shapely import box

from anglemort.__main__ import appliquer_statuts, cameras_communaute, main
from anglemort.modele import Camera
from anglemort.osm import ErreurSource


def test_statuts_appliques_et_ids_inconnus_ignores():
    cams = [Camera(id="a", source="osm", lon=5.7, lat=45.2), Camera(id="b", source="osm", lon=5.7, lat=45.2)]
    resultat = appliquer_statuts(cams, {"a": "masquee", "disparue": "retiree"})
    assert [c.statut for c in resultat] == ["masquee", "a_confirmer"]


def test_cameras_de_la_communaute(tmp_path):
    fichier = tmp_path / "c.json"
    fichier.write_text(json.dumps(
        [{"id": "com-1", "source": "communaute", "lon": 5.7, "lat": 45.2, "type": "dome"}]), encoding="utf-8")
    assert cameras_communaute(fichier) == [
        Camera(id="com-1", source="communaute", lon=5.7, lat=45.2, type="dome")]


def test_source_en_panne_code_1_et_rien_d_ecrit(tmp_path, monkeypatch, capsys):
    def panne(perimetre):
        raise ErreurSource("Overpass inutilisable")
    monkeypatch.setattr("anglemort.__main__.contour", lambda codes: box(914_000, 6_457_000, 915_000, 6_458_000))
    monkeypatch.setattr("anglemort.__main__.telecharger_overpass", panne)
    assert main(["construire", "--sortie", str(tmp_path / "paquet")]) == 1
    assert "Overpass inutilisable" in capsys.readouterr().err
    assert not (tmp_path / "paquet").exists()
