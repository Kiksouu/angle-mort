"""Passage entre WGS84 (lon, lat) et Lambert-93 (mètres), où se fait toute la géométrie."""

from pyproj import Transformer

_VERS_L93 = Transformer.from_crs(4326, 2154, always_xy=True)
_VERS_WGS84 = Transformer.from_crs(2154, 4326, always_xy=True)


def vers_l93(lon: float, lat: float) -> tuple[float, float]:
    return _VERS_L93.transform(lon, lat)


def vers_wgs84(x: float, y: float) -> tuple[float, float]:
    return _VERS_WGS84.transform(x, y)
