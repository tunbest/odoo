# Monorepo Odoo + Stock

Ce dépôt regroupe deux applications indépendantes, avec leurs sources et leurs déploiements séparés.

## Structure

```text
.
├── addons/                         # Modules Odoo uniquement
│   ├── frigo_management/
│   └── sbiba_website/
├── docker/                         # Scripts d'entrée Odoo
├── config/                         # Configuration Odoo locale au VPS (non versionnée)
├── stock/                          # Application Stock autonome (React + Express + PostgreSQL)
│   ├── backend/
│   ├── src/
│   ├── scripts/
│   ├── Dockerfile
│   ├── compose.yaml
│   └── package.json
└── .github/workflows/
    ├── deploy-vps.yml              # Déploiement Odoo
    ├── deploy-frigo.yml            # Déploiement Frigo dans Odoo
    ├── deploy-stock-app.yml        # Déploiement Stock isolé
    ├── verify-stock-app.yml        # Vérification Stock sur le VPS
    └── stock-ci.yml                # CI dédiée à Stock
```

## Séparation des applications

| Élément | Odoo | Stock |
|---|---|---|
| Code | `addons/`, `docker/`, `Dockerfile`, `compose.yaml` | `stock/` |
| Workflows | `deploy-vps.yml`, `deploy-frigo.yml` | `stock-ci.yml`, `deploy-stock-app.yml`, `verify-stock-app.yml` |
| Dossier VPS | `/root/odoo19` | `/root/stock-app` |
| Conteneurs | `odoo19`, `odoo19-db` | `stock-app`, `stock-db` |
| Port | `8069` | `3500` |
| Base / volumes | PostgreSQL et volumes Odoo | PostgreSQL et volume `stock-postgres-data` |
| Réseau | `shared_network` | `shared_network` |

Les applications partagent uniquement le réseau Docker pour les communications nécessaires. Elles conservent leurs conteneurs, bases, volumes, fichiers `.env` et procédures de déploiement propres.

## Règles de déploiement

- Une modification dans `stock/**` lance la CI Stock et le workflow de déploiement Stock.
- Le déploiement Stock ne reconstruit, n'arrête et ne modifie aucun conteneur, base ou volume Odoo.
- Une modification dans `addons/**`, `Dockerfile`, `compose.yaml` ou `docker/**` déclenche le workflow Odoo correspondant.
- Le workflow Frigo ne met à jour que le module Odoo `frigo_management`.
- Les workflows sont centralisés dans le dossier racine `.github/workflows/`, car GitHub Actions ne détecte pas les workflows imbriqués dans `stock/`.
- Les secrets de production restent dans GitHub Actions Secrets et sur le VPS. Aucun fichier `.env`, sauvegarde SQL ou mot de passe ne doit être commité.

## Application Stock

Stock est une application autonome React 19 + Express 5 + PostgreSQL, déployée dans `/root/stock-app`, sur le port `3500`, connectée au réseau externe `shared_network`.

Le dépôt historique `tunbest/stock` est conservé comme copie source indépendante. La copie utilisée par les workflows de ce monorepo est désormais `stock/`.
