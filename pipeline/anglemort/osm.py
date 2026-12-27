"""Lecture des caméras extérieures d'OpenStreetMap via Overpass."""

import math
import re
import time

import requests
import shapely
from shapely import MultiPolygon, Polygon

from .modele import Camera

# Le second prend le relais quand le premier est saturé.
URLS_OVERPASS = ("https://overpass-api.de/api/interpreter", "https://overpass.private.coffee/api/interpreter")
USER_AGENT = "angle-mort-pipeline/1.0"
EXTERIEUR = {"outdoor", "public", "traffic", "indoor;outdoor", "indoor/outdoor"}
TYPES = {"fixed": "fixe", "dome": "dome", "panning": "rotative", "panorama": "panoramique"}
# Caméra démontée ou en panne, dont la fiche garde parfois surveillance:type=camera.
HORS_SERVICE = {f"{etat}:man_made" for etat in ("disused", "abandoned", "removed", "demolished")}
SUPPORTS = {"wall": "mur", "pole": "poteau", "street_lamp": "lampadaire", "traffic_signals": "feu"}

CARDINAUX = "N NNE NE ENE E ESE SE SSE S SSW SW WSW W WNW NW NNW".split()


class ErreurSource(RuntimeError):
    """Une source de données est injoignable ou a répondu de façon incomplète."""


def telecharger_overpass(perimetre: Polygon | MultiPolygon, essais: int = 6) -> dict:
    """Caméras du périmètre (WGS84), y compris celles qui n'ont pas reçu le tag man_made."""
    clauses = "".join(
        f'nwr["man_made"="surveillance"](poly:"{bord}");node["surveillance:type"="camera"](poly:"{bord}");'
        for partie in shapely.get_parts(perimetre)
        for bord in [" ".join(f"{round(lat, 5)} {round(lon, 5)}" for lon, lat in partie.exterior.coords)]
    )
    requete = f"[out:json][timeout:180];({clauses});out tags center;"
    erreur = ""
    for essai in range(essais):
        if essai:
            time.sleep(20 * essai)
        try:
            reponse = requests.post(
                URLS_OVERPASS[essai % len(URLS_OVERPASS)], data={"data": requete}, headers={"User-Agent": USER_AGENT}, timeout=240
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


def overpass_disponible() -> str:
    """Le premier serveur qui répond, pour osmnx, qui n'en connaît qu'un à la fois."""
    for url in URLS_OVERPASS:
        racine = url.removesuffix("/interpreter")
        try:
            if requests.get(f"{racine}/status", headers={"User-Agent": USER_AGENT}, timeout=30).ok:
                return racine
        except requests.RequestException:
            continue
    raise ErreurSource("aucun serveur Overpass ne répond")


def cameras_depuis_overpass(reponse: dict) -> list[Camera]:
    cameras = []
    for element in reponse["elements"]:
        tags = element.get("tags", {})
        # Tag absent ou inconnu (« private », « yes ») : on ne sait pas si la caméra est dehors, donc signalée comme telle.
        lieu = tags.get("surveillance")
        if lieu == "indoor" or tags.get("surveillance:type") == "guard" or HORS_SERVICE & tags.keys():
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
                exterieur_sur=lieu in EXTERIEUR,
                presence_sure="plus présente" not in tags.get("fixme", ""),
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
