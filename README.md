# Angle Mort

Les caméras de surveillance de Grenoble et Saint-Martin-d'Hères, ce que chacune peut voir, et
comment aller d'un point à un autre en étant filmé le moins possible.

- **Les trajets, ta position et tes recherches ne quittent pas ton téléphone.** L'app ne contacte que
  son propre site et le fond de carte d'[OpenFreeMap](https://openfreemap.org), qui voit la zone
  affichée mais pas ton trajet.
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
| `iphone/` | l'emballage iPhone, compilé par `iphone.yml` et publié dans les versions |
| `pipeline/` | la construction nocturne des données |

Essais sur les vraies données, après `npm run build` :

```
PAQUET=../dist/paquet/<version> npx vitest run --config outils/vitest.config.ts
node outils/essai.mjs <adresse de l'app> captures
```

## Publication

Deux workflows publient sur la branche `gh-pages` : `app.yml` à chaque changement de l'app,
`paquet-nocturne.yml` chaque nuit. Chacun garde ce que l'autre a publié. Lancer d'abord le paquet
nocturne : sans données, l'app affiche un écran de panne.

Données © contributeurs OpenStreetMap, sous licence ODbL.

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

Pour ouvrir les comptes : créer un projet Supabase, y appliquer `serveur/supabase/migrations`, puis
mettre son adresse et sa clé publique dans `app/.env.production`.
