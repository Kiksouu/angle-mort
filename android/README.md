# Édition Play Store

Préparée, **jamais publiée**. Le même code que le site, avec `VITE_EDITION=play` :

- un encart sponsor local dans la liste des caméras et sous un trajet, jamais sur la carte ;
- un achat unique, `pro`, qui l'enlève et ouvre les palettes Kraft et Plan.

Aucune régie, aucun traceur : les encarts sont dans `app/src/annonces.json`, et rien n'est contacté avant
qu'on en touche un. Sans encart en cours, l'app montre son propre message.

Un encart :

```json
{ "id": "cafe-2027", "annonceur": "Nom de celui qui paie", "titre": "…", "texte": "…", "bouton": "Voir", "lien": "https://…", "du": "2027-03-01", "au": "2027-03-31" }
```

## Avant tout envoi sur Google Play

1. Décider si le vrai nom du propriétaire peut être public : Google l'affiche, et l'adresse aussi dès qu'il y a une vente.
2. Choisir l'identifiant définitif dans `capacitor.config.json` et une clé de signature qui ne servent nulle
   part ailleurs : ils relieraient pour toujours cette édition à l'autre.
3. Quitter GitHub Pages et overpass-api.de, dont les règles n'acceptent pas clairement une app qui gagne de l'argent.
4. Ajouter : conditions à accepter avant de publier, signaler et bloquer un membre, page web de suppression de compte.
5. Créer le produit `pro` dans la console Google Play, et faire le test fermé demandé aux nouveaux comptes.

La compilation (`android.yml`) se lance à la main et ne produit qu'un paquet non signé. Elle n'a pas encore tourné.
