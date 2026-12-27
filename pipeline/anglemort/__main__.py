"""Commande de construction du paquet : python -m anglemort construire --sortie dist/paquet"""

import argparse
import json
import sys
import tomllib
from dataclasses import replace
from datetime import UTC, date, datetime
from pathlib import Path

import osmnx

from .exposition import cameras_qui_comptent, exposition, union_zones, zones_non_couvertes
from .modele import Camera
from .osm import ErreurSource, cameras_depuis_overpass, overpass_disponible, telecharger_overpass
from .paquet import ErreurRegression, ecrire_paquet
from .raa import implantations_depuis_csv, reperees_depuis_csv, sans_deja_relevees
from .recueils import VALIDITE_ANS, recueillir
from .ville import aires_publiques, batiments, contour, elargir, espace_public, lieux, reseau_pieton
from .vision import CONFIG, charger_catalogue, charger_defauts, portee_max
from .zones import Batiments, zone_camera

DONNEES = Path(__file__).parent.parent / "donnees"
# Rues gardées au-delà du contour officiel, pour les trajets qui longent la limite.
MARGE_RUES_M = 60


def charger_villes() -> dict:
    return tomllib.loads((CONFIG / "villes.toml").read_text(encoding="utf-8"))


def cameras_communaute(chemin: Path) -> list[Camera]:
    return [Camera(**c) for c in json.loads(chemin.read_text(encoding="utf-8"))]


def appliquer_statuts(cameras: list[Camera], statuts: dict[str, str]) -> list[Camera]:
    return [replace(c, statut=statuts.get(c.id, c.statut)) for c in cameras]


def construire(args: argparse.Namespace) -> None:
    ville_config = charger_villes()[args.ville]
    communes = ville_config["communes"]
    codes = list(communes)
    defauts = charger_defauts(CONFIG / "defauts.toml")
    catalogue = charger_catalogue(CONFIG / "modeles.toml")
    planchers = ville_config["planchers"]

    # Chaque périmètre déborde du précédent d'une portée : aucune rue publiée n'échappe à une
    # caméra voisine, et aucune caméra ne voit à travers un bâtiment qu'on n'aurait pas chargé.
    limite = contour(codes)
    portee = portee_max(catalogue, defauts)
    ville = elargir(limite, MARGE_RUES_M)
    cameras = cameras_depuis_overpass(telecharger_overpass(elargir(limite, MARGE_RUES_M + portee)))
    if args.communaute:
        cameras += cameras_communaute(args.communaute)
    reperees = reperees_depuis_csv(args.reperees, set(communes.values()))
    cameras += [c for c in reperees if c.confiance_position == "point"]
    declarees = [i for f in args.recueils for i in implantations_depuis_csv(f, set(communes.values()))]
    nouvelles = sans_deja_relevees(declarees, cameras)
    print(f"{len(cameras)} caméras relevées, {len(nouvelles)} lieux déclarés en plus sur {len(declarees)}", flush=True)
    cameras += nouvelles
    cameras += sans_deja_relevees([c for c in reperees if c.confiance_position == "site"], cameras)
    if args.statuts:
        cameras = appliquer_statuts(cameras, json.loads(args.statuts.read_text(encoding="utf-8")))

    osmnx.settings.overpass_url = overpass_disponible()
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
        batiments=opaques,
        defauts=defauts,
        planchers=planchers,
        accepter_baisse=args.accepter_baisse,
    )
    print(f"paquet {manifest.version} écrit dans {args.sortie}")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="anglemort", description=__doc__)
    commandes = parser.add_subparsers(dest="commande", required=True)
    c = commandes.add_parser("construire", help="construit une nouvelle version du paquet")
    c.add_argument("--sortie", type=Path, required=True)
    c.add_argument("--ville", choices=list(charger_villes()), default="grenoble")
    c.add_argument("--recueils", type=Path, nargs="*", default=[DONNEES / "declarees.csv", DONNEES / "villes.csv"],
                   help="CSV des lieux déclarés (par défaut ceux de pipeline/donnees)")
    c.add_argument("--reperees", type=Path, default=DONNEES / "reperees.csv", help="CSV des caméras vues sur photo ou dans la presse")
    c.add_argument("--statuts", type=Path, help="JSON id → statut")
    c.add_argument("--communaute", type=Path, help="JSON des caméras ajoutées par les utilisateurs")
    c.add_argument("--accepter-baisse", action="store_true", help="publie malgré une baisse de plus de 20 %%")
    r = commandes.add_parser("recueillir", help="relit les recueils des préfectures et met à jour les lieux déclarés")
    r.add_argument("--sortie", type=Path, default=DONNEES / "declarees.csv")
    r.add_argument("--cache", type=Path, required=True, help="dossier où garder le texte des recueils")
    args = parser.parse_args(argv)
    try:
        if args.commande == "recueillir":
            depuis = date.today().replace(day=1)
            communes = {c for v in charger_villes().values() for c in v["communes"].values()}
            recueillir(args.sortie, args.cache, f"{depuis.replace(year=depuis.year - VALIDITE_ANS)}", communes, DONNEES / "villes.csv")
        else:
            construire(args)
    except (ErreurSource, ErreurRegression) as exc:
        print(f"échec : {exc}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
