# Tests de bout en bout

Lancer les parcours avec :

```sh
pnpm --filter @workspace/conventions run test:e2e
```

La commande crée une base PostgreSQL temporaire, démarre l’API et l’interface en local, puis détruit la base et arrête les processus. Elle n’utilise pas la base de développement ou de production et n’envoie pas de courriel.

Les parcours couvrent la connexion, la création et la modification d’une convention, la consultation mobile, les limites d’un chef de service et les droits de lecture seule d’un directeur. Ils vérifient également que les exports Excel respectent le périmètre du compte connecté et contiennent des classeurs lisibles.

`dashboard-status.spec.ts` vérifie la synthèse globale des trois statuts du tableau
de bord : sommes financières et effectifs, exclusion des statuts historiques,
synchronisation du filtre global de période, destination des liens, budget nul et absence
de débordement à 360, 768, 1024 et 1440 pixels. Les conventions sont fictives et
créées uniquement dans la base temporaire du lanceur.

Sur une machine locale ou en CI, installer une fois Chromium pour Playwright :

```sh
pnpm --filter @workspace/conventions exec playwright install chromium
```

Dans l’environnement Replit, la commande utilise automatiquement le Chromium fourni par l’environnement. Pour sélectionner un autre exécutable, définir `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH`.
