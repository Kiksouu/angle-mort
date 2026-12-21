from pathlib import Path

from anglemort.raa import implantations_depuis_csv

FIXTURE = Path(__file__).parent / "fixtures" / "sites_geo.csv"


def test_garde_seulement_exterieur_geocode_dans_les_communes():
    implantations = implantations_depuis_csv(FIXTURE, {"GRENOBLE", "SAINT-MARTIN-D-HERES"})
    assert len(implantations) == 1
    i = implantations[0]
    assert (i.lon, i.lat) == (5.7275, 45.1905)
    assert (i.source, i.confiance_position, i.type) == ("raa", "site", "inconnu")
    assert i.id == "raa-38-2022-03-03-0004-1"
