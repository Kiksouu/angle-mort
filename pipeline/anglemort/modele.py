"""Modèle commun à toutes les sources de caméras."""

from dataclasses import dataclass
from typing import Literal

Source = Literal["osm", "communaute", "raa"]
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
