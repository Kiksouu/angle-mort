# Angle Mort

Les caméras de surveillance de Grenoble et Saint-Martin-d'Hères, de Lyon et Villeurbanne, et de
Montélimar, ce que chacune peut voir, et comment aller d'un point à un autre en étant filmé le moins possible.

- **Les trajets, ta position et tes recherches ne quittent pas ton téléphone.** Sans compte, l'app ne
  contacte que son propre site et le fond de carte d'[OpenFreeMap](https://openfreemap.org), qui voit
  la zone affichée mais pas ton trajet. Seule exception, pour un membre : voter ou confirmer sur place
  envoie sa position, qui sert à vérifier la distance et n'est pas gardée.
- **Les zones sont estimées.** Une caméra peut voir plus loin, et toutes ne sont pas relevées. L'app
  donne le trajet le moins exposé, jamais une garantie.

## Lancer

```
cd app
npm ci
npm test
npm run dev
```

L'app lit les données dans `dist/paquet`, que construit le [pipeline](pipeline/README.md).

| Dossier | Contenu |
|---|---|
| `app/` | l'app web |
| `serveur/` | la base des membres : comptes, ajouts, votes, modération (Supabase) |
| `android/` | l'édition Play Store, préparée et jamais publiée |
| `iphone/` | l'emballage iPhone, compilé par `iphone.yml` et publié dans les versions |
| `pipeline/` | la construction nocturne des données |

Essais sur les vraies données, après `npm run build` :

```
PAQUET=../dist/paquet/<version> npx vitest run --config outils/vitest.config.ts
PAQUET=../dist/paquet/lyon/<version> npx vitest run --config outils/vitest.config.ts
node outils/essai.mjs <adresse de l'app> captures <partie>
```

## Publication

Deux workflows publient sur la branche `gh-pages` : `app.yml` à chaque changement de l'app,
`paquet-nocturne.yml` chaque nuit. Chacun garde ce que l'autre a publié. Lancer d'abord le paquet
nocturne : sans données, l'app affiche un écran de panne.

La carte réunit toutes les villes ; les filtres en masquent. La dernière regardée se charge en premier.

Grenoble est dans `paquet/`, les autres villes dans `paquet/lyon/` et `paquet/montelimar/`. Une ville dont
la construction échoue garde son dernier bon paquet, et le lancement est marqué en échec.

Ajouter une ville : `pipeline/config/villes.toml`, `app/src/villes.ts`, la matrice et la purge de
`paquet-nocturne.yml`, et une migration du serveur (limites et import).

Données © contributeurs OpenStreetMap, sous licence ODbL. Lieux déclarés : arrêtés de vidéoprotection
des préfectures de l'Isère, du Rhône et de la Drôme. Caméras repérées sur photo : Mapillary (CC BY-SA) et Panoramax.

## Membres

Sans compte, l'app ne contacte jamais le serveur des membres. Avec un compte, sur invitation, on ajoute
et corrige des caméras, on vote à moins de 20 m, on commente. La position envoyée pour voter sert à
vérifier la distance et n'est pas gardée. Rien de tout cela n'entre dans ce dépôt ni dans les données
publiques.

```
cd serveur
npm ci
npx supabase start
npm test
```

Pour ouvrir les comptes sur un projet Supabase :

1. Appliquer dans l'ordre `serveur/supabase/migrations`, puis lancer une fois `select prive.importer_osm();`.
2. Authentification : confirmation par e-mail désactivée, changement d'e-mail sécurisé activé, mot de passe
   de 10 signes au moins, connexions anonymes et par service tiers désactivées. Ne pas envoyer
   `config.jsonc`, réglé pour les essais.
3. API : n'exposer que le schéma `public`.
4. Créer la première invitation en SQL, rôle `admin`, un seul usage, avec une date d'expiration.
5. Mettre l'adresse du projet et sa clé publique dans `app/.env.production`.
