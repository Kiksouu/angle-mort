"""Modèle commun à toutes les sources de caméras."""

from dataclasses import dataclass
from typing import Literal

Source = Literal["osm", "communaute", "raa", "reperee"]
TypeCamera = Literal["fixe", "dome", "rotative", "panoramique", "inconnu"]
Statut = Literal["a_confirmer", "verifiee", "masquee", "retiree"]
ConfiancePosition = Literal["point", "site"]


@dataclass(frozen=True)
class Camera:
    id: str
    source: Source
    lon: float
    lat: float
    type: TypeCamera = "inconnu"
    direction: float | None = None
    support: str | None = None
    operateur: str | None = None
    modele_id: str | None = None
    statut: Statut = "a_confirmer"
    confiance_position: ConfiancePosition = "point"
    exterieur_sur: bool = True
    # Faux : relevée il y a longtemps, et OpenStreetMap demande de vérifier qu'elle est toujours là.
    presence_sure: bool = True
    # Pour un lieu approximatif, déclaré ou repéré : son adresse, et combien de caméras y sont dehors (None : non précisé).
    adresse: str | None = None
    nombre: int | None = 1
    # Parmi elles, celles qui sont sans doute déjà sur la carte : le compteur ne les reprend pas.
    deja_relevees: int = 0
