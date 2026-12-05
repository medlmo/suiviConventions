# Overview : cartographie territoriale

## Fonctionnement

La page `/overview` propose les modes Répartition, Couverture et Géolocalisation.
La répartition s’affiche par commune ou par province/préfecture. En vue province,
les contours communaux sont colorés ensemble avec le compteur distinct de leur
province ; il ne s’agit pas d’une somme des compteurs communaux.

Les points du mode Géolocalisation sont **indicatifs** : ils représentent le
centre géométrique du plus grand polygone de chaque commune, pas la position
réelle d’un projet. Aucune nouvelle coordonnée GPS n’est saisie ou déduite pour
une convention.

Les filtres Province/Préfecture, Commune, Année, Secteur, Statut et Partenaire
s’appliquent à tous les indicateurs et aux listes de dossiers. La liste des communes
est limitée à la province sélectionnée. L’année utilise la session pour les statuts
« En cours de signature » et « En cours de visa », et la date de visa pour les
autres. Une date manquante n’est pas imputée : la convention reste consultable
sans filtre annuel. Le partenaire est recherché dans la liste des partenaires de
la convention.

## Calculs et droits d’accès

- Chaque requête de données applique `buildVisibleConventionConditions`, donc
  exclut la corbeille et respecte le périmètre du compte et l’organisation courante.
- Les options de filtres métier et les listes de dossiers respectent aussi ce
  périmètre. Les contours administratifs ne contiennent aucune donnée métier.
- La base filtrée SQL contient **une seule ligne par convention**. Les sommes
  d’investissement et de contribution régionale sont calculées sur cette base,
  **avant** toute expansion des tableaux de communes.
- Les compteurs territoriaux utilisent `count(DISTINCT id)`. Les doublons d’une
  commune dans la même convention n’ajoutent donc aucun dossier.
- Le nombre de communes bénéficiaires correspond aux communes distinctes
  couvertes dans le territoire filtré. Une convention couvrant plusieurs communes
  ne contribue qu’une fois aux totaux financiers ; ses montants ne sont pas
  répartis artificiellement entre communes.
- Une province renseignée sans commune ne signifie **pas** que toutes ses
  communes sont bénéficiaires. La convention figure dans les totaux et dans le
  compteur de province, avec un avertissement si elle n’a aucune commune.
- La commune sélectionnée doit appartenir à la province sélectionnée ; un code
  inconnu ou une combinaison incohérente reçoit une réponse HTTP 400.
- Les noms sont rapprochés des codes HCP avec une normalisation explicite et
  une petite table de variantes orthographiques, jamais par proximité floue.
  Les communes sans contour restent signalées : aucune géométrie n’est inventée.
- « Non couverte » signifie sans convention **accessible dans la sélection
  filtrée**, et non une absence d’action régionale tous périmètres confondus.

Les indicateurs manquants ou en échec ne sont pas remplacés silencieusement par
des zéros. Les états d’erreur permettent de relancer le chargement.

## Source locale et licence

Le fichier `artifacts/api-server/src/data/souss-massa.geojson.json` contient
175 contours communaux dans les six provinces/préfectures de Souss-Massa.
Il est embarqué avec le serveur, sans requête externe au chargement des contours.
Les géométries proviennent d’**OpenStreetMap**, associées aux codes du HCP par le
projet ouvert [morocco-communes](https://github.com/zkousama/morocco-communes).
Ces contours ne doivent pas être présentés comme des limites administratives
officielles certifiées par le HCP.

Le fichier est dérivé sous **ODbL 1.0**. La source versionnée, son empreinte SHA-256,
la transformation et la licence sont conservées à côté du GeoJSON. La source et la
licence sont également proposées dans la page.

Pour reconstruire le fichier, après revue de la source :

```sh
node scripts/src/import-overview-geography.mjs
```

Le script utilise une révision fixe, convertit les arcs TopoJSON en géométries
GeoJSON, conserve les trous et multipolygones et arrondit les coordonnées à six
décimales. Il refuse un jeu ne contenant pas exactement 175 codes communaux
distincts. Une évolution réelle du découpage impose de revoir ce contrôle, le
référentiel et les variantes de noms ensemble.

## Fond de carte OpenStreetMap

Le navigateur demande directement les tuiles HTTPS de
`https://tile.openstreetmap.org/{z}/{x}/{y}.png`.
L’attribution est visible, le navigateur conserve son cache HTTP normal et
transmet uniquement l’origine comme Referer. Les filtres, noms des conventions
et montants ne sont pas envoyés à OpenStreetMap. Le fournisseur voit néanmoins
l’adresse IP, l’origine du site et les tuiles consultées.
La politique CSP de l’interface autorise ce seul hôte supplémentaire dans
`img-src`, sans élargir les autorisations de scripts.

Aucun téléchargement massif, mode hors ligne, préchargement régional ou proxy
de tuiles n’est ajouté. Respecter la
[politique OSM](https://operations.osmfoundation.org/policies/tiles/).
Le service communautaire n’offre pas de garantie de disponibilité : en cas
d’indisponibilité, un message apparaît et les contours locaux restent disponibles.
Pour un trafic important, choisir un fournisseur adapté, sans retirer
l’attribution.

## API et exploitation

Le contrat OpenAPI définit quatre routes authentifiées :

| Route | Objet |
| --- | --- |
| `GET /api/overview` | Indicateurs et compteurs par territoire |
| `GET /api/overview/geography` | GeoJSON local et métadonnées |
| `GET /api/overview/options` | Options des conventions accessibles |
| `GET /api/overview/conventions` | Dossiers filtrés, vingt par page |

Les lectures s’effectuent via PostgreSQL/Drizzle ; aucune copie des conventions
ni table parallèle d’indicateurs n’est créée. Chaque réponse d’agrégats est
calculée par une seule instruction SQL pour garder un instantané cohérent.
Les entrées utilisent les validateurs Zod générés. Les réponses sont contrôlées
suivant la convention existante du serveur et le GeoJSON est validé au démarrage.
Les requêtes paramètrent toutes les valeurs des filtres.

Il n’y a aucun rafraîchissement automatique périodique. Un changement de filtre,
une nouvelle visite ou une nouvelle tentative déclenche la lecture nécessaire.
La carte et Leaflet sont chargés uniquement dans cette page. Le cache React Query
est vidé selon le mécanisme existant lors d’un changement de session.

Ce module ne nécessite aucune migration SQL, aucun jeton cartographique et aucun
changement du mécanisme d’authentification.
