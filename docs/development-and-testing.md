# Développement et vérification

## Prérequis

- Node.js 24 et pnpm, installés par l’environnement du projet.
- PostgreSQL pour exécuter l’API.
- `DATABASE_URL` dans l’environnement de l’API.
- Pour les tests d’intégration et E2E : les outils PostgreSQL locaux `initdb`,
  `pg_ctl` et `psql`.
- Pour les tests E2E hors Replit : Chromium installé pour Playwright.

Ne jamais copier de secret dans un fichier Markdown, un commit, un ticket ou une
sortie de terminal. Configurer les secrets via le gestionnaire de secrets de
l’environnement.

## Lancer l’application

L’environnement Replit possède des workflows séparés pour le serveur API et
l’interface web. En terminal, lancer chaque commande dans un terminal distinct :

```sh
pnpm --filter @workspace/api-server run dev
pnpm --filter @workspace/conventions run dev
```

Le serveur exige un `PORT` valide et une `DATABASE_URL`. Si la base ne contient
aucun compte, il crée le compte administrateur initial à partir du secret
`ADMIN_BOOTSTRAP_PASSWORD` ou, à défaut, `INITIAL_ADMIN_PASSWORD`. Ne pas
réinitialiser ces secrets pour une base déjà initialisée.

## Vérifications disponibles

Vérification TypeScript de tout le workspace :

```sh
pnpm run typecheck
```

Vérification complète de compilation :

```sh
pnpm run build
```

Tests unitaires API, sans démarrer le serveur :

```sh
pnpm --filter @workspace/api-server run test:unit
```

Tests d’intégration API :

```sh
pnpm --filter @workspace/api-server run test:integration
```

Ce parcours crée une base PostgreSQL locale temporaire, construit l’API, la
démarre et la détruit à la fin. Il nécessite les outils PostgreSQL locaux, mais
n’utilise pas la base applicative configurée.

Tests de bout en bout :

```sh
pnpm --filter @workspace/conventions run test:e2e
```

Le lanceur E2E crée également une base temporaire, démarre l’API et Vite, exécute
Playwright, puis arrête les processus et supprime le répertoire temporaire. Il
n’utilise pas la base de développement ou de production et n’envoie pas de
courriel. Pour installer Chromium sur une machine locale :

```sh
pnpm --filter @workspace/conventions exec playwright install chromium
```

Les parcours et la configuration de Chromium sont détaillés dans
[`artifacts/conventions/e2e/README.md`](../artifacts/conventions/e2e/README.md).

## Modifier l’API ou le schéma

### Contrat API

`lib/api-spec/openapi.yaml` est la source de vérité du contrat HTTP. Après une
modification, régénérer les clients et validateurs :

```sh
pnpm --filter @workspace/api-spec run codegen
```

Vérifier ensuite le typecheck et le build du workspace. Ne pas corriger
manuellement un fichier généré si la modification doit survivre au prochain
codegen.

### Schéma PostgreSQL

Modifier les définitions Drizzle sous `lib/db/src/schema/`, puis appliquer le
schéma à la base de développement uniquement :

```sh
pnpm --filter @workspace/db run push
```

Cette commande peut modifier la structure de la base ciblée : vérifier
`DATABASE_URL` avant de l’exécuter. Ne pas lancer `push` contre la production
comme étape de diagnostic ; l’application d’un changement de schéma en
production doit suivre une procédure explicitement approuvée et vérifiée.

Ne pas exécuter le script `seed` sur une base métier : il est réservé aux
données fictives de démonstration.

## Données et fichiers générés

- Les données métier, exports d’audit et fichiers téléversés ne doivent pas être
  ajoutés à Git.
- `generated-artifacts/` est exclu de Git et de la publication ; il sert aux
  rapports et résultats générés, pas aux fichiers nécessaires à l’exécution de
  l’application.
- `data/conventions_example.json` ne contient que des données fictives.
- Les fichiers source Excel réels et `data/conventions_seed.json` sont privés.
- Ne pas utiliser des captures d’écran contenant des données métier réelles dans
  la documentation versionnée.

## Diagnostic rapide

### Assistant IA des conventions

Le panneau d’assistance apparaît sur le tableau de bord, Overview et la liste des
conventions. `POST /api/assistant/conventions` exige une session active. La
requête est convertie en filtres strictement validés ; le modèle ne génère ni SQL
ni accès direct à PostgreSQL. Les sommes sont calculées côté serveur en lecture
seule, avec `buildVisibleConventionConditions`, un délai SQL de quatre secondes
et les habilitations du compte courant. Les réponses ne contiennent que des
agrégats, au plus douze groupes ; les conversations ne sont pas persistées.

Par défaut, les questions reconnues sont interprétées localement. Le fournisseur
IA est désactivé : les questions non reconnues demandent une précision et aucun
appel facturé n’est envoyé. Son activation nécessite d’abord l’accord explicite
sur la facturation en crédits, puis la connexion OpenAI gérée par Replit et le
paramètre serveur `CONVENTIONS_ASSISTANT_AI_ENABLED=true`. L’interprétation
utilise alors `gpt-6-luna` et transmet uniquement le texte de la question, sans
historique de conversation ni résultats PostgreSQL. Les erreurs de fournisseur
sont signalées, pas transformées en réponses vides.

Vérifications ciblées : `pnpm --filter @workspace/api-server run test:unit`,
`pnpm --filter @workspace/api-server run test:integration` et
`pnpm --filter @workspace/conventions run test:e2e`.

1. Vérifier que les workflows API et interface sont démarrés.
2. Vérifier les journaux de l’API pour l’événement et le code d’erreur, sans
   copier de contenu sensible dans un rapport.
3. Appeler `/api/healthz` pour confirmer que le processus répond, puis
   `/api/readyz` pour vérifier la base.
4. Pour une erreur de droits, reproduire avec le rôle et le périmètre concernés ;
   ne pas conclure depuis le seul affichage de l’interface.
5. Pour un changement d’API, de droits, de documents ou de schéma, lancer au
   minimum le test ciblé concerné, puis `pnpm run typecheck`.

Les compteurs opérationnels affichés dans l’application sont locaux à
l’instance et temporaires. Ils ne constituent pas un historique centralisé des
incidents entre redémarrages ou instances.
