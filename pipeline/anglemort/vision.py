"""Ce qu'une caméra peut voir : angle, portée et confiance (conception, section 5.3)."""

import tomllib
from dataclasses import dataclass
from pathlib import Path
from typing import Literal

from .modele import Camera, TypeCamera

CONFIG = Path(__file__).resolve().parents[1] / "config"

Confiance = Literal["modele_et_direction", "modele", "type_et_direction", "prudente"]


@dataclass(frozen=True)
class ModeleCamera:
    id: str
    fabricant: str
    reference: str
    type: TypeCamera
    angle_min_deg: float
    angle_max_deg: float
    pivote: bool
    portee_m: float


@dataclass(frozen=True)
class Defauts:
    calibre: bool
    angle_deg: dict[str, float]
    portee_m: dict[str, float]
    marge_prudente_m: float


@dataclass(frozen=True)
class ParametresVision:
    angle_deg: float | None  # None : la caméra peut voir tout autour d'elle
    portee_m: float
    confiance: Confiance


def charger_defauts(chemin: Path) -> Defauts:
    return Defauts(**tomllib.loads(chemin.read_text(encoding="utf-8")))


def charger_catalogue(chemin: Path) -> dict[str, ModeleCamera]:
    donnees = tomllib.loads(chemin.read_text(encoding="utf-8"))
    return {id_: ModeleCamera(id=id_, **champs) for id_, champs in donnees.items()}


def portee_max(catalogue: dict[str, ModeleCamera], defauts: Defauts) -> float:
    """Distance au-delà de laquelle aucune caméra ne peut filmer."""
    par_type = max(defauts.portee_m.values()) + defauts.marge_prudente_m
    return max([par_type, *(m.portee_m for m in catalogue.values())])


def parametres(camera: Camera, catalogue: dict[str, ModeleCamera], defauts: Defauts) -> ParametresVision:
    modele = catalogue.get(camera.modele_id)
    if modele:
        if camera.direction is None or modele.pivote:
            return ParametresVision(None, modele.portee_m, "modele")
        return ParametresVision(modele.angle_max_deg, modele.portee_m, "modele_et_direction")
    portee = defauts.portee_m[camera.type]
    if camera.type == "fixe" and camera.direction is not None:
        return ParametresVision(defauts.angle_deg["fixe"], portee, "type_et_direction")
    return ParametresVision(None, portee + defauts.marge_prudente_m, "prudente")
