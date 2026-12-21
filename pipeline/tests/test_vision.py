from anglemort.modele import Camera
from anglemort.vision import (
    CONFIG, Defauts, ModeleCamera, charger_catalogue, charger_defauts, parametres, portee_max,
)

D = Defauts(
    calibre=False,
    angle_deg={"fixe": 70},
    portee_m={"fixe": 35, "dome": 30, "rotative": 40, "panoramique": 20, "inconnu": 30},
    marge_prudente_m=10,
)


def cam(**champs):
    return Camera(id="c", source="osm", lon=5.7, lat=45.2, **champs)


def modele(**champs):
    base = dict(id="m1", fabricant="F", reference="R", type="fixe", angle_min_deg=30,
                angle_max_deg=95, pivote=False, portee_m=50)
    return ModeleCamera(**base | champs)


def resume(camera, *modeles):
    p = parametres(camera, {m.id: m for m in modeles}, D)
    return p.angle_deg, p.portee_m, p.confiance


def test_modele_et_direction():
    assert resume(cam(type="fixe", direction=90, modele_id="m1"), modele()) == (95, 50, "modele_et_direction")


def test_modele_sans_direction_donne_un_disque():
    assert resume(cam(type="fixe", modele_id="m1"), modele()) == (None, 50, "modele")


def test_modele_qui_pivote_donne_un_disque_meme_avec_direction():
    assert resume(cam(direction=90, modele_id="m1"), modele(pivote=True)) == (None, 50, "modele")


def test_type_et_direction():
    assert resume(cam(type="fixe", direction=90)) == (70, 35, "type_et_direction")


def test_fixe_sans_direction_est_prudente():
    assert resume(cam(type="fixe")) == (None, 45, "prudente")


def test_dome_avec_direction_reste_prudent():
    assert resume(cam(type="dome", direction=90)) == (None, 40, "prudente")


def test_type_inconnu():
    assert resume(cam()) == (None, 40, "prudente")


def test_modele_absent_du_catalogue_retombe_sur_le_type():
    assert resume(cam(type="fixe", direction=90, modele_id="disparu")) == (70, 35, "type_et_direction")


def test_configuration_livree():
    assert charger_defauts(CONFIG / "defauts.toml") == D
    assert charger_catalogue(CONFIG / "modeles.toml") == {}


def test_catalogue_rempli(tmp_path):
    fichier = tmp_path / "modeles.toml"
    fichier.write_text(
        '[m1]\nfabricant="F"\nreference="R"\ntype="fixe"\nangle_min_deg=30\n'
        "angle_max_deg=95\npivote=false\nportee_m=50\n", encoding="utf-8")
    assert charger_catalogue(fichier) == {"m1": modele()}


def test_portee_max_compte_la_marge_et_les_modeles():
    assert portee_max({}, D) == 50
    assert portee_max({"m1": modele(portee_m=80)}, D) == 80
