# Pipeline de données d'Angle Mort

Construit le paquet que l'app télécharge : caméras extérieures de Grenoble et Saint-Martin-d'Hères,
zones de vision coupées par les bâtiments, réseau piéton avec les mètres filmés de chaque rue,
et espace public hors du champ des caméras connues.

## Lancer

```
pip install -e "pipeline[dev]"
pytest pipeline/tests
python -m anglemort construire --sortie dist/paquet
```

Options :

| Option | Contenu |
|---|---|
| `--recueils` | `sites_geo.csv` produit par `raa-isere` |
| `--statuts` | JSON `{"osm-node-123": "masquee"}` |
| `--communaute` | JSON, liste de caméras aux champs de `anglemort.modele.Camera` |

La commande refuse de publier (code 1) si une source est en panne, ou si le paquet perd plus de
20 % de ses caméras, zones, tronçons ou bâtiments par rapport au précédent. Si la baisse est réelle,
relancer avec `--accepter-baisse` (sur GitHub : lancer le workflow à la main en cochant la case).
Les planchers de `config/planchers.toml` valent toujours, même au premier lancement.

## Publication nocturne

`.github/workflows/paquet-nocturne.yml` tourne chaque nuit depuis la branche par défaut et publie
sur la branche `gh-pages`. Activer GitHub Pages sur cette branche après le premier lancement.
**Tout ce qui est publié là est lisible par n'importe qui** : le workflow ne doit jamais utiliser
`--communaute` ni `--statuts`. Les contributions restent derrière la connexion (conception, 7.1).

## Contenu du paquet

`dernier.json` recopie le manifeste de la version la plus récente. Chaque dossier de version contient :

| Fichier | Contenu |
|---|---|
| `manifest.json` | version, comptes, sommes SHA-256, attribution |
| `cameras.geojson` | caméras affichées, sans les masquées ni les retirées |
| `zones.geojson` | `id`, `confiance`, `angle_deg` (null : tout autour), `portee_m` |
| `reseau.json` | `noeuds` : `[id, lon, lat]` ; `troncons` : `[id, u, v, longueur_m, filme_m, tracé]` |
| `non_couvertes.geojson` | espace public qu'aucune caméra connue ne voit |
| `lieux.json` | noms de rues et de places, pour chercher sans serveur : `[nom, lon, lat]` |
| `contour.geojson` | zone où les caméras ont été relevées ; au-delà, l'app n'affirme rien |

Données © contributeurs OpenStreetMap, sous licence ODbL. Contours des communes : geo.api.gouv.fr.

## Valeurs non calibrées

Les angles, portées et marges de `config/defauts.toml` sont provisoires, et le manifeste le dit
(`defauts_calibres: false`). `config/modeles.toml` accueillera les modèles de caméra, d'après les
fiches techniques des fabricants.

## Windows

Shapely ne se charge pas si l'environnement Python est dans un dossier au chemin très long
(« Nom de fichier ou extension trop long »). Créer l'environnement dans un dossier court.
