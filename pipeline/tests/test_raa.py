from pathlib import Path

from anglemort.modele import Camera
from anglemort.raa import implantations_depuis_csv, reperees_depuis_csv, sans_deja_relevees

FIXTURE = Path(__file__).parent / "fixtures" / "sites_geo.csv"


def test_garde_seulement_exterieur_geocode_dans_les_communes():
    implantations = implantations_depuis_csv(FIXTURE, {"GRENOBLE", "SAINT-MARTIN-D-HERES"})
    assert len(implantations) == 1
    i = implantations[0]
    assert (i.lon, i.lat) == (5.7275, 45.1905)
    assert (i.source, i.confiance_position, i.type) == ("raa", "site", "inconnu")
    assert i.id == "raa-38-2022-1"


def test_deux_boutiques_a_la_meme_adresse_font_un_point(tmp_path):
    fichier = tmp_path / "d.csv"
    fichier.write_text(
        "act_id,dossier,site,adresse,commune_key,kind,lat,lon,exterieures,voie_publique\n"
        "69-2026-01-01-00001,20250002,Tabac,1 rue X,LYON,exterieure,45.76,4.83,1,0\n"
        "69-2026-01-01-00002,20250001,Banque,1 rue X,LYON,voie_publique,45.76,4.83,1,2\n", encoding="utf-8")
    [camera] = implantations_depuis_csv(fichier, {"LYON"})
    assert (camera.id, camera.operateur, camera.nombre, camera.adresse) == ("raa-69-20250001", "Tabac, Banque", 4, "1 rue X")


def test_camera_reperee(tmp_path):
    chemin = tmp_path / "reperees.csv"
    chemin.write_text(
        "id,commune_key,site,adresse,nombre,type,lat,lon,date,url\n"
        "place-x,LYON,,Place X,,,45.76,4.83,2026-06,https://exemple.fr\n"
        "photo,LYON,,,1,dome,45.77,4.83,2018-04-02,https://exemple.fr\n"
        "place-y,PARIS,,Place Y,2,,48.85,2.35,2026-06,https://exemple.fr\n",
        encoding="utf-8",
    )
    lieu, photo = reperees_depuis_csv(chemin, {"LYON"})
    assert (lieu.id, lieu.source, lieu.nombre, lieu.confiance_position, lieu.presence_sure) == ("reperee-place-x", "reperee", None, "site", True)
    assert (photo.type, photo.nombre, photo.confiance_position, photo.presence_sure) == ("dome", 1, "point", False)


def test_lieu_deja_releve_ecarte_sauf_s_il_y_a_plus_de_cameras():
    def lieu(nombre):
        return Camera(id=f"r{nombre}", source="raa", lon=4.83, lat=45.76, nombre=nombre, confiance_position="site")

    relevees = [Camera(id=f"o{i}", source="osm", lon=4.83, lat=45.7601 + i / 1e5) for i in range(2)]
    loin = Camera(id="loin", source="osm", lon=4.84, lat=45.76)
    lieux = [lieu(1), lieu(2), lieu(3), lieu(None)]
    assert [(i.id, i.deja_relevees) for i in sans_deja_relevees(lieux, [*relevees, loin])] == [("r3", 2)]
    assert sans_deja_relevees(lieux, []) == lieux
