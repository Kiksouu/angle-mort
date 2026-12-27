"""Écriture du paquet versionné que l'app télécharge (conception, section 6.4)."""

import hashlib
import json
from dataclasses import asdict, dataclass, fields
from datetime import UTC, datetime
from pathlib import Path

import numpy as np
import shapely
from shapely import MultiPolygon, Polygon

from .geo import vers_wgs84
from .modele import Camera
from .ville import Noeud, Troncon
from .vision import Defauts, ParametresVision

ATTRIBUTION = "© contributeurs OpenStreetMap, ODbL · photos Mapillary, CC BY-SA"
# À augmenter quand l'app doit changer pour lire le paquet.
FORMAT = 3
ORIGINE_BATIMENTS = (5.6, 45.1)
COMPTES = ("cameras", "zones", "troncons", "batiments")


class ErreurRegression(RuntimeError):
    """Le nouveau paquet a perdu trop de données pour être publié."""


@dataclass(frozen=True)
class Manifest:
    version: str
    construit_le: str
    cameras: int
    zones: int
    troncons: int
    batiments: int
    defauts_calibres: bool
    attribution: str
    fichiers: dict[str, str]
    format: int = FORMAT
    # Taille des fichiers à télécharger, pour afficher une progression.
    octets: int = 0


def verifier_planchers(manifest: Manifest, planchers: dict[str, int]) -> None:
    """Même sans paquet précédent, une ville à moitié vide ne se publie pas."""
    for compte, minimum in planchers.items():
        if getattr(manifest, compte) < minimum:
            raise ErreurRegression(f"paquet refusé, {compte} : {getattr(manifest, compte)}, plancher {minimum}")


def verifier_regression(nouveau: Manifest, precedent: Manifest | None, seuil: float = 0.8) -> None:
    for compte in COMPTES:
        valeur = getattr(nouveau, compte)
        avant = getattr(precedent, compte) if precedent else 0
        if valeur == 0 or valeur < seuil * avant:
            raise ErreurRegression(f"paquet refusé, {compte} : {valeur} contre {avant} avant")


def ecrire_paquet(
    dossier: Path,
    version: str,
    cameras: list[Camera],
    zones: dict[str, tuple[Polygon, ParametresVision]],
    noeuds: list[Noeud],
    troncons: list[Troncon],
    expositions: dict[int, float],
    non_couvertes: MultiPolygon,
    releve: Polygon | MultiPolygon,
    lieux: list[tuple[str, float, float]],
    batiments: list[Polygon],
    defauts: Defauts,
    planchers: dict[str, int],
    accepter_baisse: bool = False,
) -> Manifest:
    """Écrit la version puis, en tout dernier, dernier.json. Refuse un paquet amputé."""
    visibles = [c for c in cameras if c.statut not in ("masquee", "retiree")]
    contenus = {
        "cameras.geojson": _collection(
            (shapely.Point(c.lon, c.lat), {k: v for k, v in asdict(c).items() if k not in ("lon", "lat")})
            for c in visibles
        ),
        "zones.geojson": _collection(
            (_wgs84(zone), {"id": id_, "confiance": p.confiance, "angle_deg": p.angle_deg, "portee_m": p.portee_m})
            for id_, (zone, p) in zones.items()
        ),
        "reseau.json": {
            "noeuds": [[n.id, *_arrondi(vers_wgs84(n.x, n.y))] for n in noeuds],
            "troncons": [
                [t.id, t.u, t.v, round(t.longueur_m, 1), expositions[t.id],
                 [_arrondi(p) for p in _wgs84(t.geom).coords]]
                for t in troncons
            ],
        },
        "non_couvertes.geojson": _collection((_wgs84(p), {}) for p in non_couvertes.geoms),
        # Au-delà, les caméras ne sont pas toutes connues : l'app ne doit rien y affirmer.
        "contour.geojson": _collection((_wgs84(p), {}) for p in shapely.get_parts(releve)),
        "lieux.json": [[nom, *_arrondi(vers_wgs84(x, y))] for nom, x, y in lieux],
    }
    octets = {
        nom: json.dumps(c, ensure_ascii=False, separators=(",", ":")).encode() for nom, c in contenus.items()
    }
    manifest = Manifest(
        version=version,
        construit_le=datetime.now(UTC).isoformat(timespec="seconds"),
        cameras=len(visibles),
        zones=len(zones),
        troncons=len(troncons),
        batiments=len(batiments),
        defauts_calibres=defauts.calibre,
        attribution=ATTRIBUTION,
        fichiers={nom: hashlib.sha256(o).hexdigest() for nom, o in octets.items()},
        octets=sum(map(len, octets.values())),
    )

    dernier = dossier / "dernier.json"
    precedent = _relire(dernier) if dernier.exists() else None
    verifier_planchers(manifest, planchers)
    verifier_regression(manifest, None if accepter_baisse else precedent)

    cible = dossier / version
    cible.mkdir(parents=True)
    for nom, contenu in octets.items():
        (cible / nom).write_bytes(contenu)
    # À part : seul un membre connecté en a besoin, pour couper la vue des caméras ajoutées.
    (cible / "batiments.json").write_text(json.dumps(_batiments(batiments, defauts), separators=(",", ":")), encoding="utf-8")
    texte = json.dumps(asdict(manifest), ensure_ascii=False, indent=2)
    (cible / "manifest.json").write_text(texte, encoding="utf-8")
    dernier.write_text(texte, encoding="utf-8")
    return manifest


def _relire(chemin: Path) -> Manifest:
    """Tolère un manifeste d'un autre format : un compte absent vaut 0 et ne bloque rien."""
    lu = json.loads(chemin.read_text(encoding="utf-8"))
    connus = {f.name for f in fields(Manifest)}
    return Manifest(**dict.fromkeys(COMPTES, 0) | {k: v for k, v in lu.items() if k in connus})


def _batiments(emprises: list[Polygon], defauts: Defauts) -> dict:
    return {
        "defauts": {"angle_deg": defauts.angle_deg, "portee_m": defauts.portee_m, "marge_prudente_m": defauts.marge_prudente_m},
        "origine": ORIGINE_BATIMENTS,
        "emprises": [[_ecarts(a) for a in (e.exterior, *e.interiors)] for e in map(_wgs84, emprises)],
    }


def _ecarts(anneau) -> list[int]:
    """Le premier point depuis l'origine, puis l'écart d'un point au suivant : trois fois plus court."""
    points = np.rint((np.array(anneau.coords) - ORIGINE_BATIMENTS) * 1e6).astype(int)
    return np.diff(points, axis=0, prepend=[[0, 0]]).ravel().tolist()


def _wgs84(geom):
    """Reprojette et arrondit à 6 décimales, soit une dizaine de centimètres."""
    return shapely.transform(geom, lambda xy: np.round(np.column_stack(vers_wgs84(xy[:, 0], xy[:, 1])), 6))


def _arrondi(point) -> list[float]:
    return [round(float(c), 6) for c in point]


def _collection(objets) -> dict:
    return {
        "type": "FeatureCollection",
        "features": [
            {"type": "Feature", "geometry": shapely.geometry.mapping(g), "properties": p} for g, p in objets
        ],
    }
