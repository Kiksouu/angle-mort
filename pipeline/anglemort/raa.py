"""Lieux approximatifs : déclarés en préfecture (arrêtés lus par `recueillir`, listes des villes) ou repérés ailleurs."""

import csv
from collections import defaultdict
from dataclasses import replace
from pathlib import Path

import shapely

from .geo import vers_l93
from .modele import Camera

# Une adresse géocodée tombe sur la porte, la caméra est souvent au coin ou en façade.
RAYON_DEJA_RELEVEE_M = 40
# Une photo plus ancienne ne dit pas que la caméra est toujours là.
VUE_RECEMMENT = "2022"


def implantations_depuis_csv(chemin: Path, communes: set[str]) -> list[Camera]:
    with open(chemin, encoding="utf-8", newline="") as fichier:
        lignes = [
            ligne for ligne in csv.DictReader(fichier)
            if ligne["commune_key"] in communes and ligne["kind"] != "interieure" and ligne["lat"]
        ]
    # Deux boutiques à la même adresse : un seul point, sinon l'une cacherait l'autre sur la carte.
    adresses = defaultdict(list)
    for ligne in lignes:
        adresses[ligne["lat"], ligne["lon"]].append(ligne)
    return [_implantation(groupe) for groupe in adresses.values()]


def reperees_depuis_csv(chemin: Path, communes: set[str]) -> list[Camera]:
    """Caméras vues sur une photo de rue ou citées par la presse ou une mairie.

    Un type est noté quand la photo place la caméra à quelques mètres : elle compte alors comme un point relevé.
    """
    with open(chemin, encoding="utf-8", newline="") as fichier:
        return [
            Camera(
                id=f"reperee-{ligne['id']}",
                source="reperee",
                lon=float(ligne["lon"]),
                lat=float(ligne["lat"]),
                operateur=ligne["site"] or None,
                adresse=ligne["adresse"] or None,
                nombre=int(ligne["nombre"]) if ligne["nombre"] else None,
                type=ligne["type"] or "inconnu",
                confiance_position="point" if ligne["type"] else "site",
                presence_sure=ligne["date"] >= VUE_RECEMMENT,
            )
            for ligne in csv.DictReader(fichier) if ligne["commune_key"] in communes
        ]


def _implantation(lignes: list[dict]) -> Camera:
    premiere = min(lignes, key=_cle)
    sites = list(dict.fromkeys(ligne["site"] for ligne in lignes if ligne["site"]))
    noms = ", ".join(sites[:3]) + (f" et {len(sites) - 3} autres" if len(sites) > 3 else "")
    nombres = [int(ligne.get("exterieures") or 0) + int(ligne.get("voie_publique") or 0) for ligne in lignes]
    return Camera(
        # Le dossier ne change pas quand l'autorisation est renouvelée : votes et commentaires suivent.
        id=f"raa-{_cle(premiere)}",
        source="raa",
        lon=float(premiere["lon"]),
        lat=float(premiere["lat"]),
        operateur=noms or None,
        adresse=premiere.get("adresse") or None,
        nombre=sum(nombres) if all(nombres) else None,
        confiance_position="site",
    )


def _cle(ligne: dict) -> str:
    return f"{ligne['act_id'][:2]}-{ligne['dossier'].replace('/', '-')}"


def sans_deja_relevees(implantations: list[Camera], relevees: list[Camera]) -> list[Camera]:
    """Écarte un lieu déclaré dès qu'on y a déjà relevé autant de caméras, et note sinon combien : rien n'est compté deux fois."""
    if not relevees:
        return implantations
    index = shapely.STRtree([shapely.Point(vers_l93(c.lon, c.lat)) for c in relevees])
    notees = [
        replace(i, deja_relevees=len(index.query(shapely.Point(vers_l93(i.lon, i.lat)), "dwithin", RAYON_DEJA_RELEVEE_M)))
        for i in implantations
    ]
    return [i for i in notees if i.deja_relevees < (i.nombre or 1)]
