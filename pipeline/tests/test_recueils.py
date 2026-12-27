from dataclasses import replace
from datetime import date

import pytest

from anglemort import recueils
from anglemort.recueils import _nombre, actes, cle_commune, dernieres, geocoder, lire_acte, lire_recueil

ISERE = """
              Article 1 – Madame Une TELLE est autorisée pour une durée de cinq ans renouvelable, dans les
              conditions fixées au présent arrêté, à mettre en œuvre dans l’établissement « PATINOIRE » situé
              4 avenue d'Innsbruck à GRENOBLE, un système de vidéoprotection conformément au dossier.
              Le dispositif de vidéoprotection est composé de 11 caméras intérieures, {dehors}. Ces caméras
              Article 2 – Le public devra être informé par une affichette représentant une caméra extérieure.
38_Pref_Préfecture de l'Isère - 38-2026-09-30-00028 - 20080232 - PATINOIRE - GRENOBLE                 12
"""
RHONE = """
       Article 1er : Le fonctionnement du système de vidéoprotection, situé 45 boulevard Vivier Merle à Lyon 3ème (69003) –
       Vélostation qui fait l’objet de la demande présentée par le responsable sécurité de la société LPA est autorisé pour 26
       caméras intérieures et 2 caméras extérieures sous réserve des obligations suivantes :
       Article 2 : Cette autorisation est délivrée pour une durée de cinq ans renouvelable.
69_Préf_Préfecture du Rhône - 69-2025-09-30-00037 - AP du 30 septembre 2025 portant autorisation exploitation système
vidéoprotection - LPA SPLM - Lyon 3 - 20250132                                                                    50
"""
RHONE_2024 = """
       VU la demande présentée par M. Un TEL représentant la CAISSE TEST dont le siège est situé 116 cours Lafayette
       69003 LYON en vue d’obtenir l’autorisation de fonctionnement d’un système de videoprotection{ailleurs} ;
       Article 1er : Le fonctionnement du système de vidéoprotection qui fait l’objet de la demande présentée par M. Un TEL est
       autorisé pour 07 caméra(s) intérieure(s) et 02 caméra(s) extérieure(s){liste} sous réserve des obligations suivantes :
       Article 2 : Cette autorisation est délivrée pour une durée de cinq ans renouvelable. Dossier 98-218
69_Préf_Préfecture du Rhône - 69-2024-07-08-00006 - 98-218 CAISSE TEST lyon.odt                                  107
"""
DROME = """
     Article 1 : Madame Une TELLE est autorisée, dans les conditions fixées au présent arrêté et ce, {duree}, à procéder
     à la modification d’un système autorisé de vidéoprotection{soit} au sein de l’établissement LE NOUGAT situé
     {adresse}, conformément au dossier présenté.
     Article 2 : Le public est informé de la présence de neuf caméras intérieures et de trente-deux caméras extérieures.
     Article 3 : Les enregistrements sont détruits dans un délai maximum de 14 jours.
26_Préf_Préfecture de la Drôme - 26-2026-05-11-00003 - Arrêté - N°20260068 - LE NOUGAT à Montélimar            12
"""
CINQ_ANS = "pour une durée de cinq ans renouvelable"
ANNEXE_DROME = """
                    Date                                               Adresse                         Avis
    Numéro de
                     du            Organisme       Déclarant             de                            de la                     Finalité(s) poursuivie(s)
     dossier
                  récépissé                                        l’installation                    Commission
                                                                                            Favorable : 8 caméras
                                                                8 rue du Test – 26200                                            Prévention des atteintes
    20260228     22 juin 2026    LIBRAIRIE       Mme Une TELLE                              intérieures et 2 caméras
                                                                    MONTELIMAR                                                   à la sécurité des biens
                                                                                                extérieures
                                                                                                                                 Prévention des atteintes
                                                                Route de Marseille –        Favorable : 7 caméras
    20260230     22 juin 2026    STATION         M. le Directeur
                                                                 26200 MONTELIMAR               extérieures
                                                                                                                                 à la sécurité des biens

    20260231     22 juin 2026    TABAC           M. Un TEL      1 rue du Test – 26000       Favorable : 3 caméras                Prévention
                                                                      VALENCE                   intérieures

26_Préf_Préfecture de la Drôme - 26-2026-10-14-00025 - 1 Bis - Annexe - Autorisations - RAA   42
"""


def lire(texte):
    [(numero, (titre, acte))] = actes(texte).items()
    return lire_acte(numero, titre, acte, "https://exemple.invalid/r.pdf")


def test_arrete_de_l_isere():
    d = lire(ISERE.format(dehors="7 caméras extérieures et une caméra visionnant la voie publique"))
    assert (d.dossier, d.site, d.adresse, d.commune) == ("20080232", "PATINOIRE", "4 avenue d'Innsbruck", "GRENOBLE")
    assert (d.exterieures, d.voie_publique, d.kind, d.date) == (7, 1, "voie_publique", "2026-09-30")
    assert "TELLE" not in str(d)


def test_guillemet_colle_a_l_adresse():
    d = lire(ISERE.format(dehors="7 caméras extérieures").replace("» situé", "»situé"))
    assert (d.site, d.adresse) == ("PATINOIRE", "4 avenue d'Innsbruck")


def test_le_numero_en_tete_l_emporte_sur_celui_du_titre():
    texte = "Dossier 20080233\n" + ISERE.format(dehors="7 caméras extérieures")
    assert lire(texte).dossier == "20080233"


@pytest.mark.parametrize("site, garde", [("SOLIDARITÉ FEMMES TEST", 0), ("SOS Femmes", 0), ("FEMMES ET MODE", 1)])
def test_l_adresse_d_un_refuge_n_est_pas_gardee(site, garde):
    texte = ISERE.format(dehors="7 caméras extérieures").replace("PATINOIRE", site)
    assert len(lire_recueil(texte, "https://exemple.invalid/r.pdf")) == garde


def test_arrete_du_rhone():
    d = lire(RHONE)
    assert (d.dossier, d.site, d.adresse, d.commune) == ("20250132", "LPA SPLM", "45 boulevard Vivier Merle", "69003 Lyon")
    assert (d.exterieures, d.voie_publique) == (2, 0)


@pytest.mark.parametrize("ailleurs, adresse, commune", [
    ("", "116 cours Lafayette", "69003 LYON"),
    (" pour l’établissement situé 1 rue du Test 69100 VILLEURBANNE", "1 rue du Test", "69100 VILLEURBANNE"),
])
def test_arrete_du_rhone_avant_2025(ailleurs, adresse, commune):
    d = lire(RHONE_2024.format(ailleurs=ailleurs, liste=""))
    assert (d.dossier, d.site, d.adresse, d.commune, d.exterieures) == ("98218", "CAISSE TEST", adresse, commune, 2)
    assert "TEL" not in str(d)


@pytest.mark.parametrize("ailleurs, liste", [(" pour les BUS et TROLLEY BUS", ""), ("", " listées dans l’annexe 1")])
def test_des_cameras_ailleurs_que_chez_le_demandeur(ailleurs, liste):
    assert lire(RHONE_2024.format(ailleurs=ailleurs, liste=liste)) is None


@pytest.mark.parametrize("adresse", ["7 avenue du Test – 26200 MONTELIMAR", "7 avenue du Test à MONTELIMAR (26200)"])
@pytest.mark.parametrize("duree, soit, dehors", [
    (CINQ_ANS, "", 32),
    ("jusqu’au 17 septembre 2099 inclus", " (soit 7 caméras intérieures & 1 caméra extérieure)", 1),
])
def test_arrete_de_la_drome(adresse, duree, soit, dehors):
    [d] = lire_recueil(DROME.format(adresse=adresse, duree=duree, soit=soit), "https://exemple.invalid/r.pdf")
    assert (d.dossier, d.site, d.adresse, d.commune) == ("20260068", "LE NOUGAT", "7 avenue du Test", "26200 MONTELIMAR")
    assert (d.exterieures, d.voie_publique, d.date) == (dehors, 0, "2026-05-11")
    assert "TELLE" not in str(d)


def test_autorisation_expiree_de_la_drome():
    texte = DROME.format(adresse="7 rue du Test – 26200 MONTELIMAR", duree="jusqu’au 1er mars 2020 inclus", soit="")
    assert lire_recueil(texte, "") == []


def test_annexe_de_la_drome():
    lues = lire_recueil(ANNEXE_DROME, "https://exemple.invalid/r.pdf")
    assert [(d.dossier, d.site, d.adresse, d.commune, d.exterieures) for d in lues] == [
        ("20260228", "LIBRAIRIE", "8 rue du Test", "26200 MONTELIMAR", 2),
        ("20260230", "STATION", "Route de Marseille", "26200 MONTELIMAR", 7),
    ]
    assert "TELLE" not in str(lues)


def test_dans_la_drome_l_adresse_relie_les_dossiers():
    [ancien] = lire_recueil(DROME.format(adresse="7 rue du Test – 26200 MONTELIMAR", duree=CINQ_ANS, soit=""), "")
    neuf = replace(ancien, dossier="20260309", act_id="26-2026-10-14-00005", date="2026-10-14", adresse="7, rue du Test")
    assert dernieres([neuf, ancien]) == [neuf]


@pytest.mark.parametrize("mot, n", [
    ("12", 12), ("douze", 12), ("trente-deux", 32), ("quatre-vingt-quinze", 95), ("quatre-vingts", 80), ("aucune", 0), ("des", 0),
])
def test_nombre_en_lettres(mot, n):
    assert _nombre(mot) == n


def test_aucune_camera_exterieure_ne_compte_pas_pour_une():
    assert lire(ISERE.format(dehors="et aucune caméra extérieure")) is None


def test_fete_foraine_ecartee():
    assert lire(RHONE.replace("cinq ans renouvelable", "dix jours")) is None


@pytest.mark.parametrize("titre, site", [
    ("LYON PARC AUTO (LPA SLM) - Lyon 2 - 20250132", "LYON PARC AUTO (LPA SLM)"),
    ("Lyon 3 - 20250132", ""), ("EI UNTEL JEAN - Lyon 9", ""),
])
def test_nom_du_site_dans_le_titre(titre, site):
    assert lire(RHONE.replace("LPA SPLM - Lyon 3 - 20250132", titre)).site == site


def test_un_renouvellement_remplace_l_ancien_arrete():
    ancien = lire(RHONE)
    neuf = replace(ancien, act_id="69-2026-01-05-00001", date="2026-01-05", exterieures=3)
    autre = replace(ancien, dossier="20259999")
    assert set(dernieres([neuf, autre, ancien])) == {neuf, autre}


@pytest.mark.parametrize("nom, cle", [
    ("Saint-Martin-d'Hères", "SAINT-MARTIN-D-HERES"), ("Lyon", "LYON"), ("Lyon 3e Arrondissement", "LYON"),
])
def test_cle_commune(nom, cle):
    assert cle_commune(nom) == cle


@pytest.mark.parametrize("type_, nom, garde", [
    ("housenumber", "45 Boulevard Vivier Merle", True), ("street", "Place Bellecour", True),
    ("street", "Cours Lafayette", False), ("municipality", "Lyon", False),
])
def test_une_avenue_sans_numero_n_est_pas_placee(monkeypatch, type_, nom, garde):
    lieu = {"properties": {"score": 0.9, "type": type_, "name": nom, "city": "Lyon"}, "geometry": {"coordinates": [4.85, 45.76]}}
    monkeypatch.setattr(recueils, "_lire", lambda *a: {"features": [lieu]})
    place = geocoder(lire(RHONE))
    assert (place is not None) == garde
    if garde:
        assert (place.commune_key, place.lon, place.lat) == ("LYON", 4.85, 45.76)


RAA = "https://www.rhone.gouv.fr/Publications/RAA"
SITE = {
    RAA: """<a href="/Publications/RAA/Archives">Archives</a> <a href="/Publications/RAA/Recueils-de-2020">2020</a>
        <a href="/Publications/RAA/Recueils-de-2021" target="_self">2021</a> <a href="/Publications/Autre">Autre</a>""",
    f"{RAA}/Archives": """<select><option value=Publications/RAA/Archives/Recueil-special-n-3-du-6-janvier-2022 title="n°3">n°3</option>
        <option value=Publications/RAA/Archives/Recueil-n-9-du-2-fevrier-2021 title="n°9">n°9</option></select>""",
    f"{RAA}/Archives/Recueil-special-n-3-du-6-janvier-2022":
        '<a class="fr-link" href="/contenu/telechargement/62131/411281/file/recueil-38-2022-003.pdf" target="_blank">Télécharger</a>',
    f"{RAA}/Recueils-de-2021": """<a href="/Publications/RAA/Recueils-de-2021/(offset)/10">2</a>
        <a href="/Publications/RAA/Recueils-de-2021/Recueils-d-aout">Août</a>""",
    f"{RAA}/Recueils-de-2021/(offset)/10": '<a href="/Publications/RAA/Recueils-de-2021/Recueils-de-decembre">Décembre</a>',
    f"{RAA}/Recueils-de-2021/Recueils-de-decembre": '<a href="/contenu/telechargement/49/27/file/RAA_69-2021-190.pdf">Télécharger</a>',
}


def test_recueils_du_site_d_une_prefecture(monkeypatch):
    monkeypatch.setattr(recueils, "_page", SITE.__getitem__)
    assert sorted(recueils.recueils_du_site(RAA, "2021-12-01"), key=lambda r: r["id"]) == [
        {"id": "49-27", "url": "https://www.rhone.gouv.fr/contenu/telechargement/49/27/file/RAA_69-2021-190.pdf"},
        {"id": "62131-411281", "url": "https://www.rhone.gouv.fr/contenu/telechargement/62131/411281/file/recueil-38-2022-003.pdf"},
    ]


@pytest.mark.parametrize("jour, valable", [("2021-12-26", False), ("2021-12-27", True)])
def test_une_autorisation_vaut_cinq_ans(jour, valable):
    assert replace(lire(RHONE), date=jour).valable(date(2026, 12, 27)) == valable
