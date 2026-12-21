"""Commande de construction du paquet : python -m anglemort construire --sortie dist/paquet"""

import argparse
import json
import sys
import tomllib
from dataclasses import replace
from datetime import UTC, datetime
from pathlib import Path

from .exposition import cameras_qui_comptent, exposition, union_zones, zones_non_couvertes
from .modele import Camera
from .osm import ErreurSource, cameras_depuis_overpass, telecharger_overpass
from .paquet import ErreurRegression, ecrire_paquet
from .raa import implantations_depuis_csv
from .ville import aires_publiques, batiments, contour, elargir, espace_public, lieux, reseau_pieton
from .vision import CONFIG, charger_catalogue, charger_defauts, portee_max
from .zones import Batiments, zone_camera

COMMUNES = {"38185": "GRENOBLE", "38421": "SAINT-MARTIN-D-HERES"}
# Rues gardées au-delà du contour officiel, pour les trajets qui longent la limite.
MARGE_RUES_M = 60


def cameras_communaute(chemin: Path) -> list[Camera]:
    return [Camera(**c) for c in json.loads(chemin.read_text(encoding="utf-8"))]


def appliquer_statuts(cameras: list[Camera], statuts: dict[str, str]) -> list[Camera]:
    return [replace(c, statut=statuts.get(c.id, c.statut)) for c in cameras]


def construire(args: argparse.Namespace) -> None:
    codes = list(COMMUNES)
    defauts = charger_defauts(CONFIG / "defauts.toml")
    catalogue = charger_catalogue(CONFIG / "modeles.toml")
    planchers = tomllib.loads((CONFIG / "planchers.toml").read_text(encoding="utf-8"))

    # Chaque périmètre déborde du précédent d'une portée : aucune rue publiée n'échappe à une
    # caméra voisine, et aucune caméra ne voit à travers un bâtiment qu'on n'aurait pas chargé.
    limite = contour(codes)
    portee = portee_max(catalogue, defauts)
    ville = elargir(limite, MARGE_RUES_M)
    cameras = cameras_depuis_overpass(telecharger_overpass(elargir(limite, MARGE_RUES_M + portee)))
    if args.communaute:
        cameras += cameras_communaute(args.communaute)
    if args.recueils:
        cameras += implantations_depuis_csv(args.recueils, set(COMMUNES.values()))
    if args.statuts:
        cameras = appliquer_statuts(cameras, json.loads(args.statuts.read_text(encoding="utf-8")))
    print(f"{len(cameras)} caméras", flush=True)

    emprises, opaques = batiments(elargir(limite, MARGE_RUES_M + 2 * portee))
    print(f"{len(emprises)} bâtiments, dont {len(opaques)} qui coupent la vue", flush=True)

    index = Batiments(opaques)
    zones = {c.id: zone_camera(c, catalogue, defauts, index) for c in cameras_qui_comptent(cameras)}
    union = union_zones([z for z, _ in zones.values()])
    print(f"{len(zones)} zones", flush=True)

    noeuds, troncons = reseau_pieton(ville)
    print(f"{len(troncons)} tronçons", flush=True)
    aires, places = aires_publiques(ville)
    espace = espace_public(aires, troncons, emprises)
    # Une place ou un parc peut dépasser la zone où les caméras sont connues.
    releve = limite.buffer(MARGE_RUES_M)
    espace = espace.intersection(releve)

    manifest = ecrire_paquet(
        args.sortie,
        datetime.now(UTC).strftime("%Y%m%d-%H%M"),
        cameras=cameras,
        zones=zones,
        noeuds=noeuds,
        troncons=troncons,
        expositions=exposition(troncons, union),
        non_couvertes=zones_non_couvertes(espace, union),
        releve=releve.simplify(1),
        lieux=lieux(troncons, places),
        nb_batiments=len(emprises),
        defauts_calibres=defauts.calibre,
        planchers=planchers,
        accepter_baisse=args.accepter_baisse,
    )
    print(f"paquet {manifest.version} écrit dans {args.sortie}")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="anglemort", description=__doc__)
    commandes = parser.add_subparsers(dest="commande", required=True)
    c = commandes.add_parser("construire", help="construit une nouvelle version du paquet")
    c.add_argument("--sortie", type=Path, required=True)
    c.add_argument("--recueils", type=Path, help="sites_geo.csv produit par raa-isere")
    c.add_argument("--statuts", type=Path, help="JSON id → statut")
    c.add_argument("--communaute", type=Path, help="JSON des caméras ajoutées par les utilisateurs")
    c.add_argument("--accepter-baisse", action="store_true", help="publie malgré une baisse de plus de 20 %%")
    args = parser.parse_args(argv)
    try:
        construire(args)
    except (ErreurSource, ErreurRegression) as exc:
        print(f"échec : {exc}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
