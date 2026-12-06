# Audit technique — Application Frigo / Stock

**Date de l’audit :** 6 décembre 2026  
**Dépôt :** `tunbest/odoo` — branche `main`  
**Périmètre :** dossier `stock/`, API Express, interface React, PostgreSQL, déploiement Docker et workflows GitHub Actions  
**Nature :** revue statique du code source et de la configuration versionnée. Ce document n’est pas un test d’intrusion ni une certification de sécurité.

---

## 1. Synthèse exécutive

L’application possède une architecture cohérente pour une application de gestion de chambres froides : interface React, API Express, PostgreSQL dédié, authentification par jeton signé, contrôles d’accès côté serveur, transactions PostgreSQL pour plusieurs opérations de stock et de paiement, et un déploiement séparé de l’environnement Odoo.

Plusieurs mesures sont positives : les mots de passe utilisateurs sont hachés avec bcrypt, les requêtes SQL métier observées utilisent des paramètres, les utilisateurs sont relus en base à chaque requête, la suppression des mouvements et des paiements est bloquée, les paiements sont vérifiés par rapport au solde de la facture, les liens de signature sont aléatoires, hachés en base et expirent.

**Conclusion : l’application n’est pas à considérer comme entièrement auditée ou sécurisée pour un usage sensible sans corrections complémentaires.** La revue identifie des risques concrets pour la confidentialité des échanges, la cohérence du stock et la fiabilité des documents contractuels.

### Niveau global

| Domaine | Évaluation issue du code |
|---|---|
| Architecture et séparation Odoo / Frigo | Bonne |
| Authentification | Correcte, avec limites opérationnelles |
| Autorisations API | Partiellement solides, à renforcer en mode « refus par défaut » |
| Transport réseau | À sécuriser et vérifier en priorité |
| Gestion du stock | Bonne intention transactionnelle, défauts de cohérence identifiés |
| Paiements et facturation | Plusieurs contrôles utiles, règles de calcul à renforcer |
| Contrats et signatures | Jetons bien conçus ; PDF contractuel non fonctionnel |
| Journalisation / traçabilité | Partielle |
| Sauvegardes et reprise | Sauvegarde pré-déploiement prévue ; restauration non démontrée |
| Tests automatisés | Insuffisants pour les risques métier |

### Priorités immédiates

1. Supprimer toute possibilité d’échange API en HTTP non chiffré depuis Internet ou l’application mobile.
2. Corriger le bug bloquant sur la création du mouvement « Caisses vides ».
3. Remplacer le PDF fictif par un véritable PDF contenant le contrat et les signatures.
4. Rendre les autorisations API explicitement « refusées par défaut » pour toute route non déclarée.
5. Corriger la restauration FIFO silencieuse et renforcer les validations des montants et quantités.
6. Ajouter des tests automatisés métier et sécurité dans la CI.
7. Mettre en place des sauvegardes planifiées et tester une restauration réelle.

---

## 2. Périmètre et méthode

### Fichiers examinés

- Serveur et middleware : `stock/server.ts`
- Connexion et initialisation PostgreSQL : `stock/backend/db.js`
- Authentification et gestion des utilisateurs : `stock/backend/routes/auth.js`
- Permissions : `stock/backend/routes/permissions.js`
- Stock et mouvements : `stock/backend/routes/movements.js`
- Clients, produits, chambres et locations : routes correspondantes dans `stock/backend/routes/`
- Factures et règlements : `invoices.js`, `payments.js`
- Contrats et signatures : `contracts.js`
- Paramètres : `settings.js`
- Services frontend : `src/services/apiService.ts`, `authService.ts`, `permissionsService.ts`
- Application React : `src/App.tsx`, composants de connexion et utilisateurs
- Docker : `compose.yaml`, `Dockerfile`, `Dockerfile.prod`
- Automatisation : `.github/workflows/stock-ci.yml`, `deploy-stock-app.yml`
- Test de fumée : `stock/scripts/smoke-test.mjs`

### Limites importantes

L’audit n’a pas :
- consulté la base de production ni les données personnelles des clients ;
- lu les secrets du VPS ou les valeurs réelles du fichier `.env` ;
- effectué de scan réseau externe, test d’intrusion, fuzzing ou test de charge ;
- vérifié la configuration réelle du pare-feu, du proxy Cloudflare, des règles TLS ou des sauvegardes présentes sur le VPS ;
- exécuté un scénario complet de vente, location, retour, paiement et signature sur une copie de la base de production.

Les constats relatifs à l’exposition réseau décrivent donc les ports et destinations définis dans le dépôt. Leur accessibilité réelle depuis Internet dépend aussi du pare-feu et du proxy du VPS.

---

## 3. Architecture et flux de données

### Architecture observée

1. React 19 sert l’interface web.
2. Express 5 expose les routes sous `/api` et sert les fichiers compilés en production.
3. PostgreSQL 16 est dédié au service Stock.
4. Le service applicatif et PostgreSQL communiquent sur le réseau Docker privé `stock-internal`.
5. L’application Stock est également connectée à `shared_network` pour être jointe par le proxy.
6. Le déploiement est réalisé dans `/root/stock-app`, sur le port 3500.
7. Le workflow documente explicitement qu’il ne doit pas arrêter ni modifier les conteneurs, bases ou volumes Odoo.

**Point positif :** la base Stock n’est pas publiée comme port Docker et utilise un volume dédié. La séparation de l’application Frigo et d’Odoo est clairement prévue.

**Point à vérifier :** le service applicatif publie le port 3500 sur l’hôte. Il faut déterminer si ce port est filtré par le pare-feu et s’il est joignable directement sans passer par le proxy HTTPS.

Références :
- [Compose Stock](../compose.yaml)
- [Serveur Express](../server.ts)
- [Déploiement Stock](../../.github/workflows/deploy-stock-app.yml)

---

## 4. Constats de sécurité

Les niveaux ci-dessous sont des niveaux de priorité recommandés, pas des scores CVSS.

### SEC-01 — Port HTTP publié directement sur l’hôte

**Priorité : CRITIQUE — à vérifier et corriger en premier**

Le fichier Compose publie le port applicatif avec une règle de type `3500:3500`. Le serveur Express écoute sur `0.0.0.0`. Le reverse proxy HTTPS peut donc ne pas être le seul chemin d’accès à l’application : un accès direct à l’adresse IP du VPS et au port 3500 peut potentiellement contourner le chiffrement TLS du domaine public.

Le service API accepte des connexions HTTP. Le frontend contient également une URL IP en HTTP comme destination de repli dans son service API pour les contextes natifs Capacitor.

**Impact possible :**
- interception ou modification des requêtes si un utilisateur utilise ce chemin HTTP ;
- exposition du mot de passe pendant la connexion ;
- vol ou réutilisation du jeton Bearer ;
- contournement des protections TLS du domaine public.

**Correction recommandée :**
- utiliser exclusivement `https://frigo.tfsn.dev/api` pour les clients web et mobiles ;
- supprimer le repli HTTP vers l’adresse IP ;
- ne pas publier le port applicatif sur toutes les interfaces si le proxy peut joindre le conteneur via `shared_network` ;
- si un accès hôte est nécessaire pour l’exploitation, le lier à `127.0.0.1` et le filtrer au pare-feu ;
- vérifier depuis un réseau externe que le port 3500 n’est pas accessible en HTTP ;
- ajouter une politique HSTS au niveau du proxy HTTPS après vérification de toute la chaîne de domaines.

**Fichiers :** `stock/compose.yaml`, `stock/server.ts`, `stock/src/services/apiService.ts`, `stock/capacitor.config.ts`.

### SEC-02 — Jeton d’accès conservé dans localStorage

**Priorité : ÉLEVÉE**

Le jeton Bearer est stocké dans `localStorage`. C’est simple à mettre en œuvre et cohérent avec l’API actuelle, mais tout script exécuté dans l’origine de l’application peut potentiellement le lire en cas de faille XSS ou d’injection de dépendance.

Le serveur signe les jetons avec HMAC-SHA256, vérifie la signature en temps constant et fixe une expiration de huit heures. Le serveur relit aussi l’utilisateur et ses droits à chaque requête, ce qui permet de désactiver immédiatement un compte supprimé et d’appliquer les changements de rôle.

**Limites :**
- le jeton déjà émis reste utilisable jusqu’à son expiration après un changement de mot de passe ;
- le logout supprime le jeton du navigateur mais ne révoque pas un jeton déjà copié ;
- aucun mécanisme de révocation par appareil ou de rotation de session n’est visible.

**Correction recommandée :**
- à moyen terme, étudier une session serveur ou un cookie `HttpOnly; Secure; SameSite` si l’architecture web le permet ;
- sinon, conserver une durée de vie plus courte, mettre en place une révocation/rotation de session et renforcer la protection XSS ;
- invalider les sessions après changement de mot de passe ;
- ne jamais journaliser les en-têtes Authorization.

**Fichiers :** `stock/server.ts`, `stock/backend/routes/auth.js`, `stock/src/services/authService.ts`, `stock/src/services/apiService.ts`.

### SEC-03 — Autorisations API non explicitement refusées pour les routes non cartographiées

**Priorité : ÉLEVÉE**

Le middleware central applique des permissions lorsqu’il trouve un préfixe dans les tables `readAccess` et `writeAccess`. Si aucune route ne correspond, `requiredPages` devient indéfini et le middleware poursuit la requête pour tout utilisateur authentifié non administrateur.

Les routes actuellement montées sont majoritairement cartographiées, mais cette logique est fragile : une nouvelle route ajoutée plus tard peut être accessible sans qu’un développeur pense à ajouter sa permission.

**Correction recommandée :**
- adopter une liste explicite des routes, méthodes et permissions attendues ;
- refuser par défaut toute route API non déclarée, sauf exceptions publiques explicitement nommées ;
- séparer les droits de lecture et d’écriture pour chaque ressource ;
- ajouter un test automatique qui vérifie que chaque route montée possède une règle ;
- tester les accès par rôle et par méthode HTTP, pas uniquement par page frontend.

**Fichier :** `stock/server.ts`, middleware API et tables `readAccess` / `writeAccess`.

### SEC-04 — Permissions de lecture trop larges pour certains profils

**Priorité : ÉLEVÉE**

Une permission de rapport autorise la lecture de plusieurs ressources entières : clients, mouvements, produits, chambres, locations, factures, paiements et contrats. C’est fonctionnel pour calculer des rapports, mais cela expose aussi des données détaillées et potentiellement personnelles à un compte qui ne devrait avoir qu’un accès synthétique.

De même, tous les utilisateurs authentifiés peuvent lire les paramètres généraux via `GET /api/settings`. Cela peut être voulu, mais doit être documenté.

**Correction recommandée :**
- créer des endpoints de synthèse dédiés aux rapports ;
- limiter les champs retournés selon le rôle ;
- définir les données personnelles réellement nécessaires à chaque métier ;
- réserver les journaux d’audit détaillés à un droit spécifique ;
- documenter précisément les données visibles par les profils.

### SEC-05 — Limitation des tentatives de connexion en mémoire et derrière proxy

**Priorité : MOYENNE**

La limite actuelle est de huit tentatives sur quinze minutes, par combinaison IP et adresse e-mail. C’est un bon premier contrôle, mais le compteur est conservé dans une Map locale au processus.

Le serveur ne configure pas explicitement la confiance envers le proxy. Derrière Cloudflare ou un reverse proxy, `req.ip` peut correspondre à l’adresse du proxy plutôt qu’à celle du visiteur. Les tentatives peuvent alors être regroupées et la limitation ne reflète pas correctement l’adresse du client.

**Correction recommandée :**
- configurer la confiance proxy uniquement pour les proxys connus et maîtrisés ;
- ne jamais faire confiance aveuglément à un en-tête X-Forwarded-For envoyé par le client ;
- utiliser un limiteur partagé (Redis ou stockage central) si plusieurs instances sont possibles ;
- ajouter une limite complémentaire par compte, sans permettre un déni de service facile contre un utilisateur ciblé ;
- surveiller les échecs répétés et les pics de tentatives.

### SEC-06 — Base locale JSON dangereuse si elle est exposée

**Priorité : ÉLEVÉE EN DÉVELOPPEMENT / NON UTILISÉE EN PRODUCTION SELON LE CODE**

Le mode de repli local de `backend/db.js` contient des comptes de démonstration dont le mot de passe haché correspond au mot de passe simple « password ». Il émule les requêtes SQL, et ses commandes BEGIN / COMMIT / ROLLBACK ne fournissent pas de vraies transactions.

Le serveur bloque normalement ce mode en production si `DB_HOST` manque. C’est une protection importante.

**Risque :** si un environnement de test est exposé publiquement ou si la configuration de production est modifiée par erreur, les comptes de démonstration et l’absence de transactions réelles deviennent dangereux.

**Correction recommandée :**
- supprimer les comptes de démonstration faibles ;
- ne jamais exposer le mode JSON sur un réseau public ;
- afficher clairement un avertissement au démarrage en mode local ;
- ajouter un contrôle de démarrage qui refuse ce mode si l’instance écoute sur une interface publique ;
- tester les règles métier uniquement avec PostgreSQL, pas avec l’émulateur JSON.

### SEC-07 — Protection HTTP et CORS : bonnes bases, durcissement nécessaire

**Priorité : MOYENNE**

Le serveur désactive `X-Powered-By` et définit plusieurs en-têtes : `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, `Cross-Origin-Opener-Policy` et une Content Security Policy. Le middleware CORS contrôle les origines et ne renvoie pas de joker global.

**Améliorations :**
- supprimer les origines HTTP de développement de la configuration de production ;
- retirer l’adresse IP HTTP de la CSP dès que le repli mobile est supprimé ;
- limiter les origines à celles réellement utilisées ;
- ajouter HSTS au niveau du proxy HTTPS ;
- examiner la nécessité de `style-src 'unsafe-inline'` et la réduire si le frontend le permet ;
- vérifier que les logs du proxy ne conservent pas les jetons de signature placés dans les URL.

CORS n’est pas un mécanisme d’authentification : chaque endpoint doit conserver son contrôle d’accès serveur.

---

## 5. Audit de la logique métier

### LOG-01 — Création d’un mouvement « Caisses vides » bloquée par une variable non définie

**Priorité : CRITIQUE — bug fonctionnel confirmé par lecture du code**

Dans la branche de création du type `Caisses vides`, le montant de caution est calculé dans la variable `caution`. Le code calcule ensuite le statut de paiement en lisant `montantTotal`, qui n’est pas déclaré dans cette branche.

Cette lecture provoque une erreur JavaScript de type ReferenceError et fait échouer la transaction. La création du mouvement, de la facture associée et de l’audit ne peut donc pas aboutir dans ce scénario.

**Correction recommandée :**
- utiliser la valeur métier calculée `caution` comme montant de référence ;
- valider la caution et la quantité avant toute écriture ;
- ajouter un test d’intégration qui crée une sortie de caisses vides, vérifie le mouvement, la facture, le statut de paiement et l’écriture d’audit ;
- vérifier le stock global après l’opération.

**Fichier :** `stock/backend/routes/movements.js`, branche `Caisses vides`, autour du calcul de statut après la caution.

### LOG-02 — Restauration FIFO peut laisser une quantité non restaurée sans annuler l’opération

**Priorité : ÉLEVÉE**

La fonction `fifoRestore` parcourt les enregistrements de location pour restaurer les quantités. Si elle ne trouve pas assez de capacité historique pour restaurer toute la quantité demandée, elle écrit un avertissement dans les logs mais ne lève pas d’erreur.

L’appelant peut alors poursuivre la modification et valider la transaction, même si le stock restauré est incomplet.

**Impact possible :**
- quantité de stock perdue ou incohérente ;
- écarts entre mouvements et emplacements ;
- rapports et inventaires qui ne correspondent plus à la réalité.

**Correction recommandée :**
- si `remaining > 0`, lever une erreur et annuler toute la transaction ;
- tracer les quantités demandées, restaurées et restantes ;
- ajouter des tests de modification de vente / fin de location avec plusieurs lots FIFO ;
- créer une procédure de rapprochement entre mouvements et emplacements.

### LOG-03 — Validations numériques incomplètes sur les mouvements

**Priorité : ÉLEVÉE**

La création de plusieurs mouvements utilise `parseInt` et `parseFloat` puis des valeurs de repli. Cela ne garantit pas une validation stricte de l’entrée. Par exemple, `parseInt` peut accepter un préfixe numérique suivi de caractères. Les montants, poids, loyers, taxes et cautions doivent être validés explicitement.

La route de modification autorise plusieurs champs financiers à être fournis par le client, sans validation complète de leur domaine, de leur cohérence ni de leur relation avec les quantités.

**Correction recommandée :**
- exiger des nombres finis ;
- refuser les valeurs négatives lorsque la règle métier ne les autorise pas ;
- définir des bornes maximales ;
- utiliser une précision monétaire cohérente (NUMERIC en base et calculs en centimes ou decimal.js côté serveur) ;
- recalculer le montant serveur à partir des quantités, tarifs et paramètres, au lieu de faire confiance au total transmis par le navigateur ;
- valider les dates et empêcher les dates métier incohérentes ;
- ne jamais convertir silencieusement une entrée invalide en zéro.

### LOG-04 — Règles de stock global à formaliser

**Priorité : MOYENNE À ÉLEVÉE — validation métier nécessaire**

Le code calcule le stock de caisses détenu par client à partir des sorties et retours, puis déduit les caisses déjà présentes en location. Le stock global disponible utilise une formule distincte basée sur les mouvements « Caisses vides » et « Retour caisses vides ».

Les mouvements de vente et de fin de location sont pris en compte dans le calcul du solde individuel de caisses, mais pas de la même façon dans le calcul global.

Il faut confirmer la règle métier : une caisse utilisée pour une vente ou une fin de location est-elle considérée comme revenue au dépôt, encore détenue par le client, ou affectée à une autre opération ?

**Correction recommandée :**
- formaliser un livre de stock unique avec événements entrants et sortants ;
- définir une règle unique de calcul du stock global et du stock par client ;
- ajouter des tests de conservation : stock initial = stock disponible + stock détenu + stock en chambre + écarts justifiés ;
- éviter les formules dupliquées dans plusieurs routes.

### LOG-05 — Les mouvements sont difficilement supprimables, mais la correction comptable reste à compléter

**Priorité : MOYENNE**

La suppression directe des mouvements est bloquée. La modification d’un mouvement est interdite si des règlements sont associés, ce qui protège l’historique financier. Les modifications autorisées sont journalisées.

C’est une bonne base de traçabilité. Toutefois, il n’existe pas de mécanisme général visible d’annulation compensatoire pour corriger une opération déjà réglée ou une erreur comptable.

**Correction recommandée :**
- conserver l’opération d’origine ;
- créer une opération d’annulation / avoir / correction liée à l’originale ;
- ne jamais supprimer ou réécrire silencieusement un mouvement financier ;
- imposer un motif et l’identité de l’utilisateur ;
- conserver la piste d’audit des deux côtés.

### LOG-06 — Les paiements ont de bons contrôles, mais les opérations de correction manquent

**Priorité : MOYENNE**

Les routes de règlement :
- vérifient l’existence du client ;
- vérifient que la facture correspond au client ;
- calculent le reste dû à partir des règlements existants ;
- refusent un paiement supérieur au solde ;
- utilisent une transaction et des verrous pour limiter les doubles dépenses ;
- interdisent la suppression directe des règlements et avances.

Ces protections sont positives.

**Points à compléter :**
- procédure d’avoir ou de remboursement traçable ;
- rapprochement périodique facture / règlements / avances ;
- référence externe unique pour éviter la saisie répétée d’un même paiement ;
- validation stricte du mode de paiement et des références ;
- journal d’audit des créations, transferts et corrections de paiements ;
- tests de concurrence avec deux règlements simultanés sur une même facture.

### LOG-07 — Les avances et les contrats doivent être rapprochés

**Priorité : MOYENNE**

Une avance liée à un contrat incrémente le champ `avance` du contrat et crée une ligne dans `avances`. Il faut garantir qu’une avance ne puisse pas être comptabilisée deux fois lors d’une reprise ou d’une correction, et que le solde du contrat soit toujours rapprochable avec les lignes d’avances.

**Correction recommandée :**
- calculer le total des avances depuis le journal plutôt que de dépendre uniquement d’un compteur mutable ;
- ajouter des références uniques et des règles d’idempotence ;
- définir comment une avance est affectée à une facture ou restituée ;
- journaliser toute correction.

### LOG-08 — La suppression des données dépend d’un interrupteur de production

**Priorité : ÉLEVÉE EN EXPLOITATION**

La route de réinitialisation supprime les clients, produits, chambres, mouvements, emplacements, factures, règlements, avances, contrats et audits. En production, elle est normalement bloquée sauf si `ENABLE_DESTRUCTIVE_RESET=true`.

Le middleware réserve cette route à l’administrateur, ce qui est une bonne protection. Mais l’activation temporaire de cette variable reste une opération extrêmement sensible.

**Correction recommandée :**
- ne jamais activer cette variable durablement ;
- exiger une sauvegarde récente vérifiée et une confirmation hors bande ;
- idéalement retirer cette route de la production et utiliser un script d’administration distinct ;
- journaliser l’identité, la date et le motif de toute réinitialisation ;
- vérifier que le processus de restauration est testé avant toute opération destructive.

---

## 6. Contrats et signatures électroniques

### Points positifs

- le jeton de signature est généré avec un générateur cryptographique ;
- seul son hash SHA-256 est stocké en base ;
- le jeton expire après sept jours ;
- la signature publique vérifie le jeton et sa date d’expiration ;
- la transaction verrouille le contrat ;
- un contrat déjà signé ne peut pas être signé une deuxième fois ;
- une limitation de fréquence est appliquée aux routes publiques de signature.

### CONTRAT-01 — Le PDF généré est un PDF fictif

**Priorité : CRITIQUE POUR LA VALEUR DU DOCUMENT**

Le fichier `backend/utils/pdfGenerator.js` retourne un flux PDF minimal avec le texte « Contract Signing Document Mock PDF ». Il ne construit pas le contrat réel, n’intègre pas les informations du client, les clauses, les montants ni la signature.

La route de signature peut ensuite envoyer ce PDF en pièce jointe. Le document reçu par le client n’est donc pas un exemplaire contractuel fidèle aux données enregistrées.

**Correction recommandée :**
- générer un vrai PDF à partir des données contractuelles en base ;
- inclure les parties, l’entreprise, le type de contrat, les quantités, montants, durée, clauses et dates ;
- intégrer la signature réellement enregistrée ;
- ajouter un identifiant unique du document et un hash de son contenu ;
- conserver une version immuable du PDF signé ;
- tester le PDF généré en vérifiant son contenu, ses pages et l’ouverture avec un lecteur PDF.

**Fichier :** `stock/backend/utils/pdfGenerator.js`.

### CONTRAT-02 — Renforcer la preuve et la traçabilité de signature

**Priorité : MOYENNE À ÉLEVÉE**

Le code conserve la signature et l’heure de signature, mais les éléments de preuve visibles dans le modèle sont limités.

**À envisager :**
- version du contrat présentée au signataire ;
- hash du document avant signature ;
- horodatage serveur ;
- journal de l’envoi et de la validation ;
- preuve du consentement explicite ;
- informations techniques strictement nécessaires (sans collecte excessive) ;
- conservation et accès restreint au document final.

Un dessin de signature seul ne garantit pas à lui seul la conformité juridique d’une signature électronique. La qualification juridique dépend du processus, du niveau de preuve et du cadre réglementaire applicable.

### CONTRAT-03 — Le jeton figure dans l’URL

**Priorité : MOYENNE**

Le lien de signature place le jeton dans la query string. Le code le protège par expiration et stockage haché, mais les URL peuvent se retrouver dans l’historique du navigateur, les journaux du proxy ou les outils de diagnostic.

**Correction recommandée :**
- ne jamais enregistrer les query strings de signature dans les logs ;
- éviter tout outil tiers sur la page de signature ;
- échanger le jeton contre une session courte et le retirer ensuite de l’URL ;
- utiliser une politique de référent stricte sur la page publique ;
- invalider le jeton dès la signature ou l’annulation du contrat.

---

## 7. Données, base et intégrité

### Points positifs

- PostgreSQL est utilisé en production et le serveur refuse normalement de démarrer en production sans DB_HOST ;
- les requêtes SQL observées dans les routes utilisent majoritairement des paramètres ;
- des index sont créés pour plusieurs parcours fréquents ;
- plusieurs opérations critiques utilisent BEGIN / COMMIT / ROLLBACK et des verrous FOR UPDATE ;
- la base de données n’est pas publiée directement dans le Compose examiné.

### DB-01 — Contraintes relationnelles insuffisantes dans le schéma initial

**Priorité : ÉLEVÉE**

Les tables métier sont créées avec des identifiants, mais le schéma initial visible ne définit pas de clés étrangères entre clients, mouvements, emplacements, contrats, factures, règlements et avances. La cohérence est donc largement dépendante du code applicatif.

**Impact possible :**
- références orphelines après une migration ou une écriture inattendue ;
- données incohérentes si une route future oublie un contrôle ;
- difficulté à garantir l’intégrité lors d’opérations concurrentes.

**Correction recommandée :**
- analyser d’abord les données existantes et détecter les orphelins ;
- ajouter progressivement les contraintes FK adaptées ;
- définir les règles ON DELETE / ON UPDATE de manière explicite ;
- ajouter CHECK constraints sur quantités et montants ;
- utiliser des migrations versionnées et réversibles.

### DB-02 — Initialisation et migrations au démarrage

**Priorité : MOYENNE**

Le module de base crée les tables, ajoute des colonnes et des index au démarrage. C’est pratique pour une petite application, mais ce mécanisme n’offre pas la traçabilité d’un système de migrations versionnées.

**Correction recommandée :**
- introduire un outil de migration ;
- enregistrer la version du schéma ;
- exécuter les migrations dans une étape contrôlée du déploiement ;
- sauvegarder avant toute migration destructive ;
- séparer le compte PostgreSQL applicatif du compte de migration si possible.

### DB-03 — Précision et cohérence des calculs financiers

**Priorité : ÉLEVÉE**

Les montants sont stockés en NUMERIC, ce qui est adapté, mais les calculs applicatifs utilisent souvent Number, parseFloat et des comparaisons avec une tolérance. Il faut garantir une règle uniforme pour les arrondis, les taxes, les loyers journaliers, les cautions, les avances et les soldes.

**Correction recommandée :**
- centraliser les calculs financiers côté serveur ;
- définir la devise et le nombre de décimales ;
- utiliser des calculs décimaux fiables ou des centimes entiers ;
- figer les tarifs appliqués au moment de la transaction ;
- conserver les détails de calcul d’une facture afin de pouvoir la reconstituer.

---

## 8. Utilisateurs et gestion des droits

### Points positifs

- bcrypt avec un coût de hachage de 12 pour les nouveaux mots de passe ;
- validation du format email et de la longueur minimale du mot de passe ;
- rôle limité aux valeurs admin / user ;
- protection contre la suppression de son propre compte ;
- protection contre la suppression ou rétrogradation du dernier administrateur ;
- les mots de passe ne sont pas inclus dans les réponses de liste des utilisateurs ;
- l’utilisateur est relu en base à chaque requête API.

### Améliorations recommandées

1. Ajouter un flux de changement de mot de passe personnel, avec vérification de l’ancien mot de passe.
2. Révoquer les sessions actives lors d’un changement de mot de passe.
3. Ajouter un mécanisme de réinitialisation sécurisé avec jeton à usage unique et expiration.
4. Ajouter un journal d’audit pour création, modification, suppression et changement de rôle.
5. Valider les clés de permissions par une liste blanche côté serveur.
6. Séparer les permissions de lecture, création, modification, annulation et export.
7. Ajouter des profils métiers prédéfinis uniquement comme modèles de droits, sans remplacer le contrôle serveur.
8. Ne pas considérer le masquage d’un menu dans React comme une mesure de sécurité : le serveur doit toujours appliquer la permission.

---

## 9. Frontend et exposition des données

Le frontend récupère les données en fonction des permissions de l’utilisateur, ce qui réduit les appels inutiles. Le backend reste toutefois la frontière de sécurité principale.

Le jeton est joint aux appels API via l’en-tête Authorization. La session affichée dans React est rafraîchie par `/auth/me` au démarrage et le frontend réagit à une réponse 401.

**Recommandations :**
- ne pas conserver de données personnelles sensibles inutilement dans le stockage local ;
- purger les données métier en mémoire à la déconnexion et lors d’une révocation ;
- vérifier tous les composants qui affichent HTML ou données provenant de clients ;
- limiter la taille et le type des images de logo/signature ;
- ajouter des limites de pagination sur les listes volumineuses ;
- ajouter des filtres côté serveur pour éviter de charger toute la base à chaque requête.

---

## 10. Exploitation, Docker et déploiement

### Points positifs

- image multi-stage Node 22 Alpine ;
- conteneur applicatif exécuté avec l’utilisateur non privilégié `node` ;
- PostgreSQL 16 Alpine séparé ;
- réseau Docker interne dédié à la base ;
- volume PostgreSQL nommé et persistant ;
- secrets non inclus dans l’archive de déploiement ;
- le workflow conserve le fichier .env et le volume de données ;
- sauvegarde PostgreSQL au format custom avant le déploiement lorsque le conteneur DB existe ;
- image précédente conservée pour permettre un rollback applicatif ;
- contrôle de santé après déploiement ;
- déploiement explicitement isolé d’Odoo.

### OPS-01 — Sauvegarde pré-déploiement uniquement

**Priorité : ÉLEVÉE**

Le workflow réalise un dump avant un déploiement et conserve les dumps récents pendant une durée limitée. Cela protège contre certaines régressions de déploiement, mais ne remplace pas une sauvegarde planifiée quotidienne ou horaire.

Aucun test automatisé de restauration n’a été identifié dans les workflows examinés.

**Correction recommandée :**
- sauvegardes planifiées hors du cycle de déploiement ;
- copie chiffrée hors du VPS ;
- politique de rétention quotidienne / hebdomadaire / mensuelle ;
- contrôle automatique de la taille et de l’intégrité du dump ;
- restauration périodique dans une base de test isolée ;
- document de reprise après incident avec RPO et RTO définis.

### OPS-02 — Secrets d’initialisation

**Priorité : MOYENNE**

Au premier déploiement, le workflow génère un mot de passe administrateur et l’enregistre dans un fichier de credentials sur le VPS avec des permissions restrictives. C’est préférable à un mot de passe fixe dans le dépôt.

**À faire :**
- récupérer le secret initial via un canal sécurisé ;
- changer le mot de passe à la première connexion ;
- supprimer le fichier initial après confirmation ;
- vérifier que les sauvegardes et archives ne contiennent jamais le fichier .env ou le fichier d’identifiants ;
- renouveler les secrets en cas de suspicion de fuite.

### OPS-03 — Vérification de santé trop limitée

**Priorité : MOYENNE**

La CI compile le frontend et le backend et vérifie la présence des artefacts. Le déploiement contrôle le endpoint /health et la page d’accueil. Le script de smoke test contient des tests d’authentification et de permissions, mais le workflow CI examiné ne l’exécute pas.

**Correction recommandée :**
- exécuter le smoke test contre une base PostgreSQL éphémère dans la CI ;
- tester les permissions admin / utilisateur ;
- tester les mouvements, les locations FIFO, les paiements et les signatures ;
- exécuter des tests de non-régression avant déploiement ;
- ajouter un test post-déploiement sans données réelles ou avec des données de test isolées.

---

## 11. Plan de correction priorisé

### Phase 0 — Sécurisation urgente

| ID | Action | Criticité | Critère de validation |
|---|---|---|---|
| SEC-01 | Fermer l’accès HTTP direct non nécessaire au port 3500 et supprimer les URL API HTTP | Critique | Depuis Internet, seul HTTPS via le domaine public répond ; aucun login sur HTTP |
| LOG-01 | Corriger le montant de référence du mouvement « Caisses vides » | Critique | Test PostgreSQL crée mouvement, facture et audit sans erreur |
| CONTRAT-01 | Générer un vrai PDF de contrat signé | Critique métier | PDF vérifié : identité, clauses, montants, dates et signature réels |
| SEC-03 | Refus par défaut des routes API non cartographiées | Élevée | Route inconnue et route nouvellement ajoutée refusées sans règle explicite |
| LOG-02 | Faire échouer la transaction si FIFO ne restaure pas toute la quantité | Élevée | Toute restauration incomplète provoque rollback et aucune donnée partielle |

### Phase 1 — Fiabilisation des opérations

| ID | Action | Priorité | Critère de validation |
|---|---|---|---|
| LOG-03 | Validation stricte des quantités, dates, poids et montants | Élevée | Tests des valeurs négatives, NaN, Infinity, chaînes partielles et dépassements |
| LOG-04 | Formaliser le livre de stock et les règles de conservation | Élevée | Tests de conservation pour chaque type de mouvement |
| DB-01 | Ajouter clés étrangères et contraintes après contrôle des données | Élevée | Aucune référence orpheline ; contraintes actives |
| DB-03 | Centraliser les calculs financiers et les arrondis | Élevée | Factures reproductibles et rapprochement exact des paiements |
| OPS-01 | Sauvegardes planifiées hors VPS et test de restauration | Élevée | Restauration complète documentée sur base isolée |

### Phase 2 — Durcissement et qualité

| ID | Action | Priorité | Critère de validation |
|---|---|---|---|
| SEC-02 | Gestion de session et révocation après changement de mot de passe | Moyenne | Ancien jeton rejeté après révocation |
| SEC-04 | Permissions de lecture par ressource et champs | Moyenne | Profil rapport ne lit que les données nécessaires |
| SEC-05 | Limitation distribuée des tentatives et IP proxy fiable | Moyenne | Limite stable après redémarrage et derrière proxy |
| CONTRAT-02 | Renforcer la preuve de signature et le versionnement du document | Moyenne | Document signé immuable et traçable |
| DB-02 | Migrations SQL versionnées | Moyenne | Migration testée et procédure de rollback documentée |
| OPS-03 | Tests automatisés métier et sécurité dans la CI | Moyenne | CI échoue si un scénario critique régresse |

---

## 12. Matrice de tests à mettre en place

### Authentification et autorisations

- connexion valide et invalide ;
- expiration du jeton ;
- jeton altéré ;
- utilisateur supprimé ;
- rôle rétrogradé ;
- mot de passe modifié avec ancien jeton ;
- utilisateur sans droit tentant GET, POST, PUT et DELETE ;
- route API non cartographiée ;
- tentative d’accès aux utilisateurs, permissions, configuration DB et réinitialisation ;
- limite de tentatives depuis plusieurs adresses IP.

### Stock

- sortie de caisses vides dans la limite du stock ;
- sortie dépassant le stock global ;
- sortie dépassant le quota client ;
- entrée en chambre sans caisses disponibles ;
- entrée dépassant la capacité de la chambre ;
- vente sur plusieurs lots FIFO ;
- fin de location partielle et totale ;
- modification d’un mouvement avec restauration FIFO ;
- restauration impossible et vérification du rollback ;
- opérations simultanées sur la même chambre ;
- rapprochement entre stock calculé et stock réel.

### Facturation et paiements

- facture sans règlement ;
- règlement partiel ;
- règlement exact ;
- refus du trop-perçu ;
- double soumission simultanée ;
- paiement associé à un autre client ;
- avance associée à un contrat ;
- transfert de caution ;
- recalcul du statut ;
- annulation ou remboursement avec piste d’audit.

### Contrats

- création sans email ;
- envoi avec SMTP ;
- lien invalide ;
- lien expiré ;
- signature valide ;
- double signature ;
- signature avec payload trop grand ou format incorrect ;
- PDF réel généré et contenu vérifié ;
- annulation d’un contrat signé ;
- absence de fuite du jeton dans les logs.

### Sauvegarde et déploiement

- dump avant déploiement ;
- restauration dans une base isolée ;
- rollback de l’image applicative ;
- redémarrage du conteneur ;
- persistance après redémarrage ;
- vérification que le déploiement Stock n’affecte pas les conteneurs Odoo.

---

## 13. Décision de mise en production

### Avis

**Avis conditionnel : poursuivre l’exploitation avec vigilance, mais traiter les points critiques avant de considérer le système comme durci pour un usage financier et contractuel sensible.**

Les protections existantes sont une bonne fondation, notamment pour l’authentification, les transactions de paiement, les liens de signature et l’isolation Docker. Les faiblesses identifiées ne signifient pas que les données de production ont été compromises ; elles indiquent des scénarios de risque à corriger et à tester.

### Conditions minimales recommandées avant validation sécurité

- [ ] Port HTTP direct inaccessible depuis Internet.
- [ ] Frontend web et mobile utilisent exclusivement HTTPS.
- [ ] Mouvement « Caisses vides » corrigé et testé.
- [ ] Restauration FIFO atomique.
- [ ] PDF de contrat réel et vérifié.
- [ ] Autorisations API en refus par défaut.
- [ ] Tests d’intégration PostgreSQL exécutés automatiquement.
- [ ] Sauvegarde hors VPS et restauration testée.
- [ ] Revue des permissions par profil métier.
- [ ] Contrôle des logs pour exclure secrets et jetons.

---

## 14. Références techniques

- [Serveur et contrôle d’accès](../server.ts)
- [Configuration Docker](../compose.yaml)
- [Image de production](../Dockerfile)
- [Authentification](../backend/routes/auth.js)
- [Permissions](../backend/routes/permissions.js)
- [Mouvements et FIFO](../backend/routes/movements.js)
- [Paiements](../backend/routes/payments.js)
- [Contrats et signature](../backend/routes/contracts.js)
- [Générateur PDF](../backend/utils/pdfGenerator.js)
- [Initialisation PostgreSQL](../backend/db.js)
- [Service API frontend](../src/services/apiService.ts)
- [Service d’authentification frontend](../src/services/authService.ts)
- [CI Stock](../../.github/workflows/stock-ci.yml)
- [Déploiement Stock](../../.github/workflows/deploy-stock-app.yml)
- [Smoke test](../scripts/smoke-test.mjs)

**Fin du rapport — audit statique du code source au 6 décembre 2026.**
