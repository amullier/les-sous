# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Un seul foyer : l'auteur et son/sa conjoint(e). Outil personnel, même s'il est déployé publiquement (Netlify). Pas d'autres publics visés.

## Product Purpose

« les sous » gère le budget commun du foyer : on saisit chaque mois les recettes de chacun, le budget prévisionnel, ce que chacun a réellement versé au pot commun et les dépenses par catégorie, puis on suit l'épargne et l'évolution des dépenses. Succès : le point mensuel est rapide, et la contribution de chacun est juste et lisible.

## Positioning

- **Répartition équitable** : calcule la contribution de chacun au pot commun, à la proportionnelle des revenus ou au même reste à vivre, avec des dépenses « parts égales » (½) réparties 50/50 avant le reste.
- **Zéro serveur, zéro compte** : toutes les données restent dans le navigateur (localStorage), sauvegarde exportée en fichier, chiffrée avec le code de masquage s'il est défini.
- **Saisie rapide type tableur** : grille mensuelle navigable au clavier, sommes « 12+5 », saisie en liste, suggestions (dépenses fixes, recettes, budget prévisionnel) validées en un clic.
- **Gratuit et simple** : pas d'abonnement, pas de connexion bancaire.

## Operating Context

Utilisé sur ordinateur, lors d'une session mensuelle (début/fin de mois) où l'on saisit et fait le point. Quatre écrans : Suivi (grille mensuelle), Analyse (répartition et évolution des dépenses), Épargne (versements, projection), Paramétrage.

## Capabilities and Constraints

- Svelte 5 + Vite, application 100 % client, interface en français (vouvoiement).
- Données : `settings` (personnes, lignes de recettes, catégories/dépenses, mode de répartition, début du suivi…) et `months['YYYY-MM']` (recettes, budget prévisionnel, budget réel par personne, dépenses, épargne).
- Budget prévisionnel saisi mois par mois ; la moyenne du budget réel des 3 mois précédents est proposée.
- Pourcentages de recettes calculés sur le total des recettes, recettes non réparties (exceptionnelles) comprises.
- Dépenses fixes (cadenas) : montant du mois précédent proposé. Dépenses rattachées à une recette (lien) : alimentent automatiquement la recette (ex. tickets resto).
- Thèmes clair et sombre. Code de masquage d'écran (confidentialité, pas une vraie sécurité).
- Migrations légères des anciennes données au chargement / à l'import : ne jamais casser une sauvegarde existante.

## Brand Commitments

Nom : « les sous » (en minuscules).

## Evidence on Hand

Jeux de données de test : `tests/test-data-3-mois.ls` (JSON en clair, Alice & Bob, juillet–septembre 2026), `tests/test-data-3-mois-sous1.ls`. Aucun témoignage ni utilisateur externe.

## Product Principles

1. Le point mensuel doit rester rapide : clavier d'abord, suggestions à valider plutôt qu'à ressaisir.
2. L'équité doit être lisible : chaque part et chaque pourcentage doit s'expliquer.
3. Les données ne quittent jamais le navigateur sans action explicite.
4. Simplicité avant exhaustivité : outil pour un foyer, pas une app bancaire.
