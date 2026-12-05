# Documentation technique

Cette documentation complète les décisions courtes conservées dans [`replit.md`](../replit.md).
Elle décrit l’architecture et les procédures courantes de développement et d’exploitation.

## Documents

- [Vue d’ensemble technique](architecture.md) — composants, flux d’authentification,
  accès aux conventions, cycle de vie des fichiers et rappels e-mail.
- [Cartographie Overview](overview-cartography.md) — source des contours, calculs
  sans double comptage, filtres, droits d’accès et politique OpenStreetMap.
- [Développement et vérification](development-and-testing.md) — prérequis, commandes,
  tests et précautions pour les changements de schéma.
- [Rappels de comité par e-mail](../artifacts/api-server/MAIL-REMINDERS.md) — configuration,
  déclenchement, commandes de diagnostic et limites de livraison.
- [Tests de bout en bout](../artifacts/conventions/e2e/README.md) — parcours couverts
  et environnement isolé utilisé par Playwright.

## Sources de vérité

- Le contrat HTTP est [`lib/api-spec/openapi.yaml`](../lib/api-spec/openapi.yaml).
- Le schéma PostgreSQL est défini dans [`lib/db/src/schema/`](../lib/db/src/schema/).
- Les comportements métier restent dans les modules du serveur et leurs tests.
- Les clients API et validateurs générés ne doivent pas être modifiés manuellement :
  régénérer avec `pnpm --filter @workspace/api-spec run codegen`.

Quand le comportement du code et un document divergent, vérifier le code actuel,
puis mettre à jour le document dans le même changement.
