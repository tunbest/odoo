# Frigo - Module Odoo 19

Module métier pour Odoo 19, adapté de l'application source Frigo.

## Fonctionnalités incluses
- Clients : extension de res.partner avec CIN, solde des caisses et caisses en chambre froide.
- Produits : catégorie Frigo, code-barres natif Odoo et quantité de caisses stockées.
- Chambres froides : capacité, occupation et disponibilité calculées.
- Stock client : lots d'entrée par client / produit / chambre, quantités restantes et historique.
- Mouvements : entrée en stockage, retour de caisses vides, vente, fin de location et remise de caisses vides.
- FIFO : sorties sur les entrées les plus anciennes du client, produit et chambre choisis.
- Contrats : location ou prêt, nombre de caisses, caution, avance, durée, signature et impression PDF.
- Factures Frigo et règlements : documents internes, paiements partiels et soldes.
- Paramètres, chatter Odoo, journal d'audit et groupes d'accès.

## Installation
Copier le dossier dans addons personnalisés, vérifier que /mnt/extra-addons est dans addons_path, mettre à jour la liste des applications, puis installer « Frigo - Gestion frigorifique ».

## Limites
Les factures sont internes au module et non des account.move. La signature mobile publique, le bilinguisme FR/AR, le QR de vérification, l'envoi automatique d'e-mails, le tableau de bord analytique avancé et les exports PDF personnalisés restent à développer. Tester sur une base de préproduction avant production.

## Déploiement
Les changements de ce dossier sur la branche main déclenchent le workflow GitHub Actions « Deploy Odoo 19 addon ». La base ciblée est la base de production frigo.

Le workflow de déploiement sauvegarde d'abord la base `frigo`. À la demande du propriétaire, il désinstalle puis réinstalle proprement `frigo_management` (ce qui supprime les enregistrements propres au module), après vérification qu'aucun autre module installé n'en dépend. PostgreSQL, les volumes et les autres bases ne sont pas supprimés.
