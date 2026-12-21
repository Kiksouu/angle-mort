"""Lecture des caméras extérieures d'OpenStreetMap via Overpass."""

import math
import re
import time

import requests
import shapely
from shapely import MultiPolygon, Polygon

from .modele import Camera

URL_OVERPASS = "https://overpass-api.de/api/interpreter"
USER_AGENT = "angle-mort-pipeline/1.0"
EXTERIEUR = {"outdoor", "public", "indoor;outdoor"}
TYPES = {"fixed": "fixe", "dome": "dome", "panning": "rotative", "panorama": "panoramique"}
SUPPORTS = {"wall": "mur", "pole": "poteau", "street_lamp": "lampadaire", "traffic_signals": "feu"}

CARDINAUX = "N NNE NE ENE E ESE SE SSE S SSW SW WSW W WNW NW NNW".split()


class ErreurSource(RuntimeError):
    """Une source de données est injoignable ou a répondu de façon incomplète."""


def telecharger_overpass(perimetre: Polygon | MultiPolygon, essais: int = 5) -> dict:
    """Objets man_made=surveillance du périmètre (WGS84)."""
    clauses = "".join(
        'nwr["man_made"="surveillance"](poly:"'
        + " ".join(f"{round(lat, 5)} {round(lon, 5)}" for lon, lat in partie.exterior.coords)
        + '");'
        for partie in shapely.get_parts(perimetre)
    )
    requete = f"[out:json][timeout:180];({clauses});out tags center;"
    erreur = ""
    for essai in range(essais):
        if essai:
            time.sleep(20 * essai)
        try:
            reponse = requests.post(
                URL_OVERPASS, data={"data": requete}, headers={"User-Agent": USER_AGENT}, timeout=240
            )
            if reponse.status_code != 200:
                erreur = f"HTTP {reponse.status_code}"
                continue
            corps = reponse.json()
        except (requests.RequestException, ValueError) as exc:
            erreur = str(exc)
            continue
        # Overpass signale une réponse tronquée par « remark », avec un code 200.
        if "elements" in corps and "remark" not in corps:
            return corps
        erreur = corps.get("remark", "réponse sans « elements »")
    raise ErreurSource(f"Overpass inutilisable après {essais} essai(s) : {erreur}")


def cameras_depuis_overpass(reponse: dict) -> list[Camera]:
    cameras = []
    for element in reponse["elements"]:
        tags = element.get("tags", {})
        # Sans ce tag, on ne sait pas si la caméra est dehors : gardée, et signalée comme telle.
        lieu = tags.get("surveillance")
        if lieu is not None and lieu not in EXTERIEUR:
            continue
        position = element if "lon" in element else element["center"]
        support = tags.get("camera:mount")
        cameras.append(
            Camera(
                id=f"osm-{element['type']}-{element['id']}",
                source="osm",
                lon=position["lon"],
                lat=position["lat"],
                type=TYPES.get(tags.get("camera:type"), "inconnu"),
                direction=lire_direction(tags.get("camera:direction") or tags.get("direction")),
                support=SUPPORTS.get(support, "autre") if support else None,
                operateur=tags.get("operator"),
                exterieur_sur=lieu is not None,
            )
        )
    return cameras


def lire_direction(valeur: str | None) -> float | None:
    """Cap en degrés [0, 360), ou None. Garde la première valeur d'une liste ou d'une plage."""
    premiere = re.match(r"\s*(-?[^;-]+)", valeur or "")
    if not premiere:
        return None
    texte = premiere[1].strip().upper()
    if texte in CARDINAUX:
        return CARDINAUX.index(texte) * 22.5
    try:
        cap = float(texte)
    except ValueError:
        return None
    return cap % 360 if math.isfinite(cap) else None
