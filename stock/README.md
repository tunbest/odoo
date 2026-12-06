# Stock — Gestion complète de stock et de chambres froides

Application React 19 + Express 5 + PostgreSQL pour gérer les clients, produits, chambres, emplacements, entrées/sorties, locations, factures, règlements, contrats électroniques, utilisateurs, rapports et paramètres.

## Déploiement

Dans le monorepo `tunbest/odoo`, le code source est conservé dans `stock/`. Les workflows dédiés sont centralisés dans `.github/workflows/` :

- `stock-ci.yml` : installation reproductible et build frontend/backend.
- `deploy-stock-app.yml` : déploiement isolé sur le VPS.
- `verify-stock-app.yml` : contrôle santé, HTTP et réseau Docker.

Le service de production reste dans `/root/stock-app`, accessible sur le port `3500`, connecté au réseau `shared_network`. La base PostgreSQL Stock et son volume `stock-postgres-data` sont dédiés à Stock. Le déploiement ne stoppe ni ne modifie les conteneurs, bases ou volumes Odoo.

## Développement local

```bash
npm ci
npm run dev
```

## Identifiants initiaux

Au premier déploiement, le mot de passe administrateur aléatoire est généré sur le VPS dans :

`/root/stock-app/INITIAL_ADMIN_CREDENTIALS.txt`

Pour le lire en SSH : `sudo cat /root/stock-app/INITIAL_ADMIN_CREDENTIALS.txt`. Change le mot de passe après la première connexion.

## Sécurité et exploitation

- Les comptes et permissions sont revalidés côté serveur à chaque requête API.
- Les mouvements de stock et paiements critiques sont traités dans des transactions PostgreSQL.
- Les opérations critiques sont journalisées.
- Les mots de passe et secrets de production restent sur le VPS et ne doivent jamais être commités.
- La configuration PostgreSQL en production reste gérée par Docker et les variables d'environnement du VPS.


## Application Android

Build automatisé : Android (APK debug).

L'application Android utilise Capacitor et se connecte au service de production
`https://frigo.tfsn.dev`. Elle partage les mêmes comptes, droits et données que
l'application web.

Pour générer l'APK, lancer le workflow GitHub Actions **Build Stock Android APK**
(depuis Actions > Build Stock Android APK > Run workflow). L'APK de test est
publié comme artifact `stock-android-apk` à télécharger depuis l'exécution du workflow.


Android APK build is triggered automatically by changes in `stock/`.
