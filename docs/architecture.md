# Vue d’ensemble technique

## Structure du dépôt

Le dépôt est un workspace pnpm, organisé autour de trois zones :

| Zone | Rôle |
| --- | --- |
| `artifacts/conventions` | Interface React/Vite : pages, formulaires, navigation et appels API. |
| `artifacts/api-server` | Serveur Express : authentification, règles métier, autorisations, exports et stockage documentaire. |
| `lib/*` | Contrats OpenAPI, validateurs Zod, client React Query, accès PostgreSQL/Drizzle et règles d’organisation partagées. |

L’interface appelle l’API à travers le client généré depuis OpenAPI. Le serveur
valide les entrées, applique les droits, lit ou écrit les données via Drizzle,
puis renvoie des réponses JSON ou un fichier généré.

## Chemin d’une requête

1. `artifacts/api-server/src/index.ts` vérifie `PORT`, initialise le compte
   administrateur si la base ne contient encore aucun utilisateur, puis démarre
   le serveur et ses tâches de maintenance.
2. `artifacts/api-server/src/app.ts` applique les en-têtes de sécurité, interdit
   la mise en cache des réponses API, journalise les requêtes, contrôle l’origine
   des requêtes protégées et branche le routeur.
3. Les routes authentifiées s’appuient sur le cookie de session et vérifient le
   rôle et le périmètre avant de lire ou modifier une convention.
4. Les erreurs sont converties en réponses génériques ; les journaux ne doivent
   pas exposer les paramètres SQL, les mots de passe, les adresses e-mail ou le
   contenu des conventions.

`GET /api/healthz` indique que le processus répond. `GET /api/readyz` vérifie
séparément la disponibilité de PostgreSQL. Une panne de base ne transforme donc
pas le contrôle de vie en faux signal d’arrêt du processus.

## Authentification et autorisations

- Il n’existe pas d’inscription publique : les administrateurs créent et gèrent
  les comptes.
- Les mots de passe sont vérifiés avec scrypt ; les sessions sont conservées en
  base et le navigateur reçoit un cookie `httpOnly`, `sameSite=strict`.
- Une session dure 24 heures. À la connexion, le serveur garde au plus trois
  sessions actives par utilisateur et révoque les plus anciennes.
- Les administrateurs ont les fonctions de gestion prévues par l’application.
  Les directeurs et le Directeur Général des Services ont un accès global en
  lecture seule ; les chefs de division et de service sont limités à leur
  périmètre.
- Les contrôles sont côté serveur, y compris pour les détails, les documents et
  les exports. Masquer un bouton dans l’interface n’est jamais une autorisation.
- Coopération et Juridique sont des services rattachés directement à la DGS ;
  ne pas leur inventer une direction ou une division intermédiaire.

## Données et conventions

Le schéma Drizzle est sous `lib/db/src/schema/`. Les routes de conventions sont
réparties sous `artifacts/api-server/src/routes/conventions/`; les règles
réutilisables résident dans `artifacts/api-server/src/lib/`.

Quelques invariants importants :

- Le statut d’alerte est recalculé en SQL par rapport à la date courante ; il
  n’est pas enregistré comme une valeur durable.
- Les dates calendaires sont validées strictement avant les validateurs Zod
  générés, afin de rejeter les dates impossibles et de ne pas les décaler par
  conversion de fuseau.
- Les champs historiques libres ne sont pas remplacés automatiquement par les
  choix du référentiel.
- Le tableau de bord sépare les conventions en cours de visa et de signature
  du portefeuille historique visé. Une date de visa manquante ne disqualifie pas
  une convention historique. Le statut historique « Approuvée par le conseil »
  est compté dans un complément séparé, pas dans les visées.
  Chaque panneau possède son filtre indépendant. Pour les conventions en cours
  de visa ou de signature, la période repose sur la date de session ; pour les
  conventions visées, elle repose sur la date de visa. Les filtres couvrent
  avant le 1er janvier 2021, du 1er janvier 2021 au 31 décembre 2026, ou toutes
  les dates (y compris les dates manquantes et postérieures à 2026).
  Les agrégats généraux de l’API restent sur l’ensemble du périmètre autorisé.
  Les compteurs des trois panneaux ouvrent la liste avec les filtres `etape`
  et `periode` dans l’URL. La classification des étapes est partagée en SQL
  entre les compteurs et la liste, y compris pour les statuts historiques.
  L’export conserve ces filtres et les droits de consultation restent appliqués.
- L’export Excel à la carte utilise un POST JSON pour éviter les URL trop
  longues des sélections. L’agent choisit les résultats filtrés ou les lignes
  cochées puis les colonnes disponibles via `/api/conventions/export/columns`.
  Les cases sont conservées entre pages et vidées au changement de filtre ou
  de compte. Le serveur applique toujours les droits courants ; si une ligne
  sélectionnée est devenue inaccessible, il refuse tout le fichier avec un
  conflit, sans indiquer si le dossier existe hors périmètre. Les clés de colonnes
  sont validées contre une liste autorisée, jamais interprétées comme du SQL.
  L’ancien GET reste compatible et conserve toutes les colonnes.
- Les montants sont validés avant l’écriture et les contraintes SQL protègent
  également les invariants financiers.
- Les écritures de conventions et les opérations qui vérifient leurs références
  documentaires utilisent un verrou PostgreSQL commun pour éviter les courses
  entre modification, rattachement et nettoyage.

## Documents et stockage objet

Les documents restent dans le stockage privé ; la base conserve leurs références.
Avant stockage, l’API contrôle le nom, la taille, le type, la signature et la
structure PDF/Word. Aucun moteur antivirus n’est lancé ni requis.

Le flux d’un nouveau dépôt est suivi en base :

1. une entrée temporaire est créée avant l’écriture de l’objet ;
2. l’API vérifie le propriétaire et l’état du dépôt lors du rattachement ;
3. la suppression de cette entrée et l’enregistrement de la convention sont
   validés dans la même transaction ;
4. les dépôts expirés sont réconciliés périodiquement. Un fichier déjà référencé,
   y compris dans une convention supprimée logiquement, est conservé.

Les conventions supprimées sont purgées après la période de rétention. La
suppression SQL et l’ajout des fichiers à la file de purge sont atomiques ; les
objets ne sont retirés du stockage qu’ensuite. Les chemins partagés sont gardés.
Les anciens objets sans entrée de dépôt suivie ne sont pas supprimés par le
nettoyage des dépôts abandonnés.

## Notifications et rappels e-mail

Les notifications internes et les rappels SMTP sont deux mécanismes distincts.
La consultation du flux de notifications peut déclencher la vérification des
rappels de comité ; le destinataire n’a pas besoin d’être connecté. Sans
activité qui déclenche ce contrôle, il n’y a pas de vérification automatique.

Les rappels visent les fenêtres J−30 et J−14. Ils utilisent les adresses et
l’organigramme actuels, avec une nouvelle vérification du rôle et du périmètre
avant l’envoi. Le statut « envoyé » signifie accepté par le serveur SMTP, pas
livré dans la boîte ni lu. Voir le [guide détaillé des rappels](../artifacts/api-server/MAIL-REMINDERS.md)
avant toute modification de configuration ou diagnostic d’envoi.

## Tâches de maintenance au démarrage

Le serveur lance des traitements périodiques pour :

- supprimer les sessions expirées (au démarrage, puis chaque heure) ;
- nettoyer les dépôts documentaires abandonnés (au démarrage, puis chaque heure) ;
- purger les conventions supprimées et traiter la file de suppression des objets
  (au démarrage, puis chaque 24 heures).

Ces tâches s’exécutent dans chaque instance de l’API. Les traitements qui
modifient des données partagées s’appuient sur PostgreSQL pour coordonner leurs
opérations ; ne pas supposer qu’une mémoire locale est partagée entre instances.
