"""Implantations déclarées dans les recueils de la préfecture (sortie de raa-isere)."""

import csv
from pathlib import Path

from .modele import Camera


def implantations_depuis_csv(chemin: Path, communes: set[str]) -> list[Camera]:
    with open(chemin, encoding="utf-8", newline="") as fichier:
        lignes = list(csv.DictReader(fichier))
    return [
        Camera(
            id=f"raa-{ligne['act_id']}-{numero}",
            source="raa",
            lon=float(ligne["lon"]),
            lat=float(ligne["lat"]),
            confiance_position="site",
        )
        for numero, ligne in enumerate(lignes, start=1)
        if ligne["commune_key"] in communes and ligne["kind"] != "interieure" and ligne["lat"]
    ]
