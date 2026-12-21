import hashlib
import json

import pytest
from shapely import LineString, MultiPolygon, Polygon, box

from anglemort.geo import vers_l93
from anglemort.modele import Camera
from anglemort.paquet import ErreurRegression, Manifest, ecrire_paquet, verifier_regression
from anglemort.ville import Noeud, Troncon
from anglemort.vision import Defauts, ParametresVision

X, Y = vers_l93(5.7275, 45.1905)


def petit_jeu(n=1, **remplace):
    cameras = [Camera(id=f"osm-node-{i}", source="osm", lon=5.7275, lat=45.1905) for i in range(n)]
    p = ParametresVision(None, 40, "prudente")
    rue = LineString([(X, Y), (X + 50, Y)])
    return dict(
        cameras=cameras,
        zones={c.id: (box(X, Y, X + 10, Y + 10), p) for c in cameras},
        noeuds=[Noeud(7, X, Y), Noeud(8, X + 50, Y)],
        troncons=[Troncon(0, 7, 8, rue, rue.length)],
        expositions={0: 10.0},
        releve=box(X - 500, Y - 500, X + 500, Y + 500),
        non_couvertes=MultiPolygon([box(X + 20, Y, X + 40, Y + 4)]),
        lieux=[("Rue Vicat", X, Y)],
        batiments=[Polygon([(X, Y + 20), (X + 10, Y + 20), (X + 10, Y + 30)], [[(X + 6, Y + 22), (X + 8, Y + 22), (X + 8, Y + 24)]])] * 3,
        defauts=Defauts(False, {"fixe": 70}, {"fixe": 35, "dome": 30}, 10),
        planchers={},
    ) | remplace


def manifest(**champs):
    base = dict(version="v", construit_le="", cameras=1139, zones=1139, troncons=30000,
                batiments=20000, defauts_calibres=False, attribution="", fichiers={})
    return Manifest(**base | champs)


def lire(chemin):
    return json.loads(chemin.read_text(encoding="utf-8"))


def test_paquet_complet_et_sommes(tmp_path):
    m = ecrire_paquet(tmp_path, "20261221-0300", **petit_jeu())
    assert set(m.fichiers) == {"cameras.geojson", "zones.geojson", "reseau.json", "non_couvertes.geojson", "lieux.json", "contour.geojson"}
    for nom, somme in m.fichiers.items():
        assert hashlib.sha256((tmp_path / m.version / nom).read_bytes()).hexdigest() == somme
    assert m.defauts_calibres is False and "OpenStreetMap" in m.attribution and "ODbL" in m.attribution
    assert lire(tmp_path / "dernier.json") == lire(tmp_path / m.version / "manifest.json")
    assert lire(tmp_path / "dernier.json")["version"] == "20261221-0300"


def test_contour_du_releve_et_taille_du_telechargement(tmp_path):
    deux = MultiPolygon([box(X, Y, X + 100, Y + 100), box(X + 200, Y, X + 300, Y + 100)])
    m = ecrire_paquet(tmp_path, "v", **petit_jeu(releve=deux))
    contour = lire(tmp_path / "v" / "contour.geojson")
    assert [f["geometry"]["type"] for f in contour["features"]] == ["Polygon", "Polygon"]
    assert m.octets == sum((tmp_path / "v" / nom).stat().st_size for nom in m.fichiers)
    assert m.format == 3


def test_batiments_a_la_demande_pour_les_cameras_ajoutees(tmp_path):
    m = ecrire_paquet(tmp_path, "v", **petit_jeu())
    b = lire(tmp_path / "v" / "batiments.json")
    assert b["defauts"] == {"angle_deg": {"fixe": 70}, "portee_m": {"fixe": 35, "dome": 30}, "marge_prudente_m": 10}
    assert m.batiments == 3 and len(b["emprises"]) == 3
    exterieur, trou = b["emprises"][0]
    # Premier point depuis l'origine, puis des écarts, en millionièmes de degré.
    lon, lat = b["origine"][0] + exterieur[0] / 1e6, b["origine"][1] + exterieur[1] / 1e6
    x, y = vers_l93(lon, lat)
    assert abs(x - X) < 0.2 and abs(y - (Y + 20)) < 0.2
    assert sum(exterieur[2::2]) == 0 and sum(exterieur[3::2]) == 0  # l'anneau se referme
    # Ni dans la liste ni dans la taille annoncée : la plupart des gens ne le téléchargent pas.
    assert "batiments.json" not in m.fichiers


def test_reseau_en_wgs84_avec_les_metres_filmes(tmp_path):
    ecrire_paquet(tmp_path, "v", **petit_jeu())
    reseau = lire(tmp_path / "v" / "reseau.json")
    assert reseau["noeuds"][0] == [7, 5.7275, 45.1905]
    id_, u, v, longueur, filme, coords = reseau["troncons"][0]
    assert (id_, u, v, longueur, filme) == (0, 7, 8, 50.0, 10.0)
    assert coords[0] == [5.7275, 45.1905]


def test_zone_porte_sa_confiance_et_masquee_absente(tmp_path):
    jeu = petit_jeu(2)
    masquee = Camera(id="osm-node-9", source="osm", lon=5.72, lat=45.19, statut="masquee")
    ecrire_paquet(tmp_path, "v", **jeu | {"cameras": jeu["cameras"] + [masquee]})
    props = lire(tmp_path / "v" / "zones.geojson")["features"][0]["properties"]
    assert props == {"id": "osm-node-0", "confiance": "prudente", "angle_deg": None, "portee_m": 40}
    ids = [f["properties"]["id"] for f in lire(tmp_path / "v" / "cameras.geojson")["features"]]
    assert ids == ["osm-node-0", "osm-node-1"]


@pytest.mark.parametrize("champ", ["cameras", "zones", "troncons", "batiments"])
def test_regression_refusee(champ):
    with pytest.raises(ErreurRegression, match=champ):
        verifier_regression(manifest(**{champ: 500}), manifest())


def test_lieux_en_wgs84_et_format(tmp_path):
    m = ecrire_paquet(tmp_path, "v", **petit_jeu())
    assert lire(tmp_path / "v" / "lieux.json") == [["Rue Vicat", 5.7275, 45.1905]]
    assert m.format == 3


def test_un_manifeste_d_un_autre_format_ne_bloque_pas(tmp_path):
    ecrire_paquet(tmp_path, "v1", **petit_jeu(10))
    ancien = lire(tmp_path / "dernier.json")
    del ancien["batiments"], ancien["format"]
    (tmp_path / "dernier.json").write_text(json.dumps(ancien | {"champ_futur": 1}), encoding="utf-8")
    with pytest.raises(ErreurRegression, match="cameras"):
        ecrire_paquet(tmp_path, "v2", **petit_jeu(2))
    ecrire_paquet(tmp_path, "v3", **petit_jeu(10))


def test_petite_baisse_acceptee():
    verifier_regression(manifest(cameras=1000), manifest())


def test_paquet_vide_refuse():
    with pytest.raises(ErreurRegression):
        verifier_regression(manifest(cameras=0), None)


def test_un_refus_laisse_le_paquet_precedent_en_place(tmp_path):
    ecrire_paquet(tmp_path, "v1", **petit_jeu(10))
    with pytest.raises(ErreurRegression):
        ecrire_paquet(tmp_path, "v2", **petit_jeu(2))
    assert lire(tmp_path / "dernier.json")["version"] == "v1"
    assert not (tmp_path / "v2").exists()


def test_premier_paquet_ampute_refuse(tmp_path):
    with pytest.raises(ErreurRegression, match="cameras"):
        ecrire_paquet(tmp_path, "v1", **petit_jeu(701, planchers={"cameras": 800}))
    assert not (tmp_path / "dernier.json").exists()


def test_vraie_baisse_acceptee_sur_demande_mais_pas_sous_le_plancher(tmp_path):
    ecrire_paquet(tmp_path, "v1", **petit_jeu(10))
    ecrire_paquet(tmp_path, "v2", **petit_jeu(5), accepter_baisse=True)
    assert lire(tmp_path / "dernier.json")["version"] == "v2"
    with pytest.raises(ErreurRegression):
        ecrire_paquet(tmp_path, "v3", **petit_jeu(2, planchers={"cameras": 3}), accepter_baisse=True)
