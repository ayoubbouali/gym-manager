# Gym Manager

Application web de gestion interne du club : adhérents, abonnements (packs, remises, durées) et **renouvellements**, **paiements avec reçus PDF numérotés**, sports et créneaux, coachs et personnel, **paie du personnel avec reçus de salaire**, activités et inscriptions, alertes de paiement WhatsApp, statistiques et paramètres. Interface entièrement en français, utilisable sur PC et sur tablette (≥ 768 px), thème clair ou sombre.

---

## 1. Choix techniques (et pourquoi)

| Couche | Choix | Raison |
| --- | --- | --- |
| Front | **Angular 21** (composants standalone, signals) + **Angular Material** + **Chart.js** + icônes **Lucide** | Demandé. Material fournit des composants accessibles (modales, sélections, onglets, notifications) ; Chart.js pour les graphiques. Angular 21 est la dernière version compatible avec Node 20. |
| Back | **Java 21 + Spring Boot 4.1** (Web MVC, Security, Data JPA, Validation) | Demandé. Stack standard, robuste, et l'API REST servira telle quelle à la future application mobile. |
| Base SQL | **PostgreSQL 17** | Une seule base, en développement comme en production (`docker compose` fournit l'instance locale). Les tests tournent sur PostgreSQL via Testcontainers (Docker requis). |
| Migrations | **Liquibase** (`gym-manager-backend/src/main/resources/db/changelog`) | Schéma versionné, historique des changesets dans la table `databasechangelog`. Le seed charge les données de la section 11 au premier démarrage. |
| Sécurité | Spring Security, mots de passe hachés **BCrypt**, session HttpOnly `SameSite=Strict` | Rôles vérifiés **côté serveur** sur chaque route de l'API. Changement de mot de passe forcé à la première connexion. |
| Règles de calcul | `com.gymmanager.gym.rules.Rules` : module **pur** (aucune I/O, aucune horloge), couvert par des tests JUnit | Toutes les valeurs calculées (prix, fin, jours, statuts, salaires, CA) viennent de là et ne sont jamais stockées. Les formulaires affichent leur aperçu en direct en appelant le serveur, qui applique les mêmes règles. |
| Fichiers | Photos et logo dans `data/uploads/` (hors base), servis par des routes protégées | Contrôle du type réel (JPG/PNG) et de la taille (2 Mo maximum). |
| Hébergement | **Un seul service** : un `.jar` contient l'API et l'interface Angular | Aucun service payant requis. |

## 2. Prérequis

- **Java 21+** (de préférence un JDK **arm64** sur Mac Apple Silicon : un JDK x86_64 passe par Rosetta, et le démarrage prend alors environ 20 s au lieu de 3 s) ;
- **Docker** : PostgreSQL 17 tourne en conteneur (`docker/docker-compose.yaml`), et les tests utilisent Testcontainers ;
- **Maven 3.9+** (`mvn` dans le PATH) pour lancer l'application hors Docker ; Node n'est pas nécessaire : le build Maven télécharge Node dans `gym-manager-frontend/node` (Node 20.19+ local seulement pour `npm start` en développement du front).

Le projet est un **monolithe Maven multi-module** : le `pom.xml` racine (`gym-manager`) enchaîne `gym-manager-frontend` (build Angular empaqueté en `gym-manager-frontend.jar`, sous `/static`) puis `gym-manager-backend` (jar Spring Boot exécutable qui embarque ce module).

## 3. Installation et lancement

Tout ce qui concerne Docker est dans `docker/` : `docker-compose.yaml` (PostgreSQL + application) et le `Dockerfile` de l'image. Les commandes se lancent depuis la racine du dépôt.

### Toute l'application avec Docker

```bash
docker compose -f docker/docker-compose.yaml up -d --build   # construit l'image (front + API) et lance PostgreSQL + l'application
```

L'application est sur http://localhost:8090. Les données sont dans les volumes `gym-db` (base) et `gym-files` (photos, logo).

Variables facultatives (fichier `docker/.env` ou environnement) : `APP_PORT` (port publié de l'application, 8090 par défaut), `DB_PUBLISHED_PORT` (port publié de PostgreSQL, 5432 par défaut), `DB_PASSWORD`, et `BREVO_API_KEY` / `MAIL_FROM` de la section 4 bis.

Arrêt : `docker compose -f docker/docker-compose.yaml down` (les données sont conservées ; `down -v` les efface).

Derrière un proxy d'entreprise : `docker compose -f docker/docker-compose.yaml build --build-arg HTTPS_PROXY=http://hôte:port`.

### Développement (application lancée par Maven)

```bash
docker compose -f docker/docker-compose.yaml up -d db    # PostgreSQL 17 seul (gym / gym, port 5432)
mvn -q -pl gym-manager-frontend -am install -DskipTests  # construit l'interface (la 1re fois, puis après une modification du front)
mvn -pl gym-manager-backend spring-boot:run              # démarre → http://localhost:8090
```

Variantes :

```bash
PORT=9000 mvn -pl gym-manager-backend spring-boot:run               # autre port (8090 par défaut)
mvn clean package -DskipTests                                       # build de production → gym-manager-backend/target/gym-manager-backend-1.0.0.jar
java -jar gym-manager-backend/target/gym-manager-backend-1.0.0.jar  # ou : DB_HOST=… DB_NAME=… DB_USER=… DB_PASSWORD=… java -jar …
mvn clean verify                                                    # tous les tests (Angular + Java ; Docker requis pour Testcontainers)
```

**Développement du front** avec rechargement à chaud : lancer le backend (`mvn -pl gym-manager-backend spring-boot:run`), puis `cd gym-manager-frontend && npm start`. L'interface est alors sur http://localhost:4200, et `/api` est redirigé vers le port 8090 par `proxy.conf.json`.

**Remettre les données de démonstration à zéro** : arrêter le serveur, vider la base (`docker compose -f docker/docker-compose.yaml down -v`) et `gym-manager-backend/data/` (photos), relancer.

Variables utiles : `PORT`, `DATA_DIR` (dossier des fichiers téléversés), `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`, et `BREVO_API_KEY` / `MAIL_FROM` pour l'envoi des e-mails (section 4 bis).

## 3 bis. Mise en production (https://club-ali-sport.com)

Architecture : un serveur **Oracle Cloud « Always Free »** fait tourner `docker/docker-compose.prod.yaml` (PostgreSQL, application, **cloudflared**). Cloudflare est devant : domaine, HTTPS, protection. Le **Cloudflare Tunnel** est une connexion sortante du serveur vers Cloudflare : aucun port web n'est ouvert sur le serveur, PostgreSQL et l'application ne sont pas joignables depuis Internet. Chaque push sur `main` est déployé par `.github/workflows/deploy.yml`. Tout est gratuit.

### Mise en place (une seule fois)

1. **Serveur Oracle Cloud** : créer un compte sur https://www.oracle.com/cloud/free/ (carte bancaire demandée pour vérification, rien n'est débité). Conseillé : passer le compte en *Pay As You Go* (reste gratuit dans les limites *Always Free*), sinon Oracle peut récupérer un serveur gratuit presque inactif pendant 7 jours. Puis Compute › Instances › *Create instance* :
   - image **Ubuntu 24.04**, forme **VM.Standard.A1.Flex** (Ampere, ARM) avec **2 OCPU et 12 Go** (limite gratuite : 4 OCPU et 24 Go au total) ;
   - ajouter la clé SSH publique de déploiement (`ssh-keygen -t ed25519 -f deploy`), garder une IP publique. Seul le port 22 est ouvert par défaut : ne rien ouvrir de plus.
   - Si Oracle répond *Out of capacity*, réessayer plus tard ou dans un autre *availability domain*.
2. **Tunnel** : Cloudflare › *Zero Trust* › Networks › *Tunnels* › *Create a tunnel* › **Cloudflared**, nom `gym-manager`. Copier le jeton affiché dans la commande d'installation (la longue chaîne après `--token`) ; ne pas exécuter cette commande, le conteneur `cloudflared` s'en charge. Puis *Public hostnames* :
   - domaine `club-ali-sport.com`, sous-domaine vide, service **HTTP** `app:8090` ;
   - le même avec le sous-domaine `www`. Supprimer d'abord un éventuel enregistrement DNS `www` existant, sinon Cloudflare refuse de créer le sien.
   Cloudflare crée lui-même les enregistrements DNS vers le tunnel.
3. **GitHub** › Settings › *Secrets and variables* › *Actions* :

   | Type | Nom | Valeur |
   | --- | --- | --- |
   | Variable | `DEPLOY_HOST` | IP publique du serveur Oracle |
   | Variable | `DEPLOY_USER` | `ubuntu` |
   | Variable | `DEPLOY_PATH` | `/opt/gym-manager` |
   | Secret | `DEPLOY_SSH_KEY` | clé privée `deploy` de l'étape 1 |
   | Secret | `DEPLOY_KNOWN_HOSTS` | sortie de `ssh-keyscan <IP du serveur>` |
   | Secret | `DB_PASSWORD` | mot de passe long et aléatoire (`openssl rand -base64 32`). **Ne plus le changer** : la base est créée avec. |
   | Secret | `TUNNEL_TOKEN` | jeton du tunnel, étape 2 |
   | Secret / Variable | `BREVO_API_KEY` / `MAIL_FROM` | facultatifs, envoi d'e-mails (section 4 bis) |

4. **Premier déploiement** : merger une PR `develop` → `main` (ou, admin uniquement, pousser sur `main` ou lancer *Actions* › *Déploiement production* › *Run workflow* sur `main`). Le premier passage installe Docker, clone le dépôt dans `DEPLOY_PATH`, écrit `docker/.env` à partir des secrets et construit l'image (une dizaine de minutes). Le tunnel passe à *Healthy* dans Cloudflare et le site répond sur https://club-ali-sport.com.
5. **Sécuriser les comptes, tout de suite** : la base vide est initialisée avec les données de démonstration et les comptes `admin` / `accueil` de la section 4, joignables depuis Internet. Se connecter immédiatement en `admin` (nouveau mot de passe imposé), changer aussi celui d'`accueil` ou le désactiver, puis effacer la démo avec Paramètres › Données › **Réinitialiser les données** (section 5 bis).

### Déploiement automatique

Tant que `DEPLOY_HOST` n'est pas défini, le workflow est ignoré. Ensuite, chaque push sur `main` (merge de PR compris) se connecte au serveur, se place sur le commit poussé (`git reset --hard` : ne rien modifier à la main dans le clone du serveur), réécrit `docker/.env` depuis les secrets GitHub, reconstruit l'image et redémarre l'application.

**Branches** : `develop` est la branche d'intégration, stable pour le développement local, et reste la branche par défaut : les branches `feature/*` en partent et y reviennent par PR. `main` est la branche de déploiement, protégée par deux rulesets GitHub : seul le rôle admin (le propriétaire du dépôt) peut la mettre à jour, par push direct ou en mergeant une PR ; les autres collaborateurs peuvent ouvrir une PR vers `main` mais pas la merger ; personne, admin compris, ne peut la supprimer ni y faire un force push. Tout push sur `main` (push de l'admin ou merge de PR) déclenche le déploiement. L'admin peut aussi le relancer à la main : onglet *Actions* › *Déploiement production* › *Run workflow*, branche `main`. Le workflow vérifie en premier lieu que la personne qui a lancé l'exécution (push, lancement manuel ou *Re-run*) est admin du dépôt, et échoue sinon ; un lancement sur une autre branche que `main` est ignoré.

**Sauvegardes** : les données sont dans les volumes Docker `gymmanager-prod_gym-db` et `gymmanager-prod_gym-files`. Deux niveaux automatiques, gratuits :

- **Chaque jour**, le conteneur `db-backup` exporte toute la base (comptes compris) avec `pg_dump` dans le volume `gymmanager-prod_gym-backups` : `gym-AAAA-MM-JJ.dump`, gardés 14 jours. Protège contre une erreur de manipulation (données effacées, import raté).
- **Chaque dimanche à 3 h**, Oracle sauvegarde le disque entier du serveur (base, photos, exports quotidiens) : politique `gym-manager-hebdo` sur le *boot volume*, gardée 4 semaines. Protège contre la perte du serveur. Oracle offre 5 sauvegardes : le quota `free-tier-guard` en interdit une sixième, pour qu'elles restent gratuites.

Restaurer un export quotidien (sur le serveur, dans `DEPLOY_PATH`) :

```bash
sudo docker compose -f docker/docker-compose.prod.yaml exec db-backup ls /backups
sudo docker compose -f docker/docker-compose.prod.yaml stop app
sudo docker compose -f docker/docker-compose.prod.yaml exec db-backup pg_restore --clean --if-exists -d gym /backups/gym-AAAA-MM-JJ.dump
sudo docker compose -f docker/docker-compose.prod.yaml start app
```

Restaurer le disque entier : console Oracle › Block Storage › *Boot Volume Backups* › *Create Boot Volume*, puis créer une instance à partir de ce volume.

Pour une copie **hors d'Oracle**, exporter aussi de temps en temps depuis Paramètres › Données (section 5 bis) et garder l'archive chez soi.

## 4. Comptes par défaut

| Identifiant | Mot de passe | Rôle |
| --- | --- | --- |
| `admin` | `admin123` | ADMIN (gérant) : tout, y compris Personnel, Statistiques et Paramètres |
| `accueil` | `accueil123` | ACCUEIL : lecture de tout sauf Personnel, Paie, Statistiques et Paramètres ; écriture sur les adhérents, les **renouvellements**, les **encaissements** et les inscriptions aux activités ; alertes. La **modification, l'annulation et la suppression d'un paiement** sont réservées à l'ADMIN. |

Un nouveau mot de passe est demandé à la **première connexion** : 8 caractères minimum, avec au moins une lettre et un chiffre. Les comptes se gèrent ensuite dans Paramètres › Utilisateurs.

**Rôles** : sous la liste des utilisateurs, l'ADMIN peut créer ses propres rôles (« Coach », « Comptable »…). Un rôle a un nom libre et un **niveau d'accès** — Administrateur ou Accueil — qui fixe seul les droits vérifiés par le serveur (ceux d'ADMIN ou d'ACCUEIL ci-dessus). Un rôle attribué à des utilisateurs ne peut pas être supprimé ; on ne peut retirer le niveau Administrateur ni à son propre rôle, ni au rôle du dernier administrateur actif. Changer le niveau d'un rôle reconnecte les utilisateurs qui le portent.

**Fiche d'un compte** : e-mail facultatif mais **unique** (une adresse déjà utilisée par un autre compte est refusée, sans tenir compte des majuscules), téléphone facultatif (avec choix du pays, comme pour les adhérents), et **photo de profil** (JPG ou PNG, 2 Mo maximum) déposée par l'utilisateur dans **Mon compte** ; elle apparaît dans la barre du haut et dans la liste des utilisateurs. Les photos de profil, comme les comptes, ne font pas partie des sauvegardes.

## 4 bis. Mot de passe oublié (envoi d'e-mails)

Chaque compte peut avoir une **adresse e-mail**, saisie par l'ADMIN (Paramètres › Utilisateurs) ou par l'utilisateur lui-même (menu utilisateur › **Mon compte**).

Sur la page de connexion du personnel (`/gestion`), **Mot de passe oublié ?** demande l'identifiant et envoie à cette adresse un **mot de passe provisoire** :

- valable **30 minutes** ; il est stocké uniquement haché (BCrypt) ;
- l'ancien mot de passe reste valable tant que le provisoire n'a pas servi (une connexion avec l'ancien annule le provisoire) ;
- à la connexion avec le provisoire, celui-ci remplace l'ancien et reste le mot de passe du compte jusqu'à ce que l'utilisateur en choisisse un nouveau ; chaque connexion d'ici là impose ce changement ;
- la réponse est **toujours la même**, que le compte existe ou non, soit actif ou non, ait une adresse ou non ;
- limite : 3 demandes par heure et par identifiant, 10 par heure et par adresse IP (en mémoire, une seule instance). Au-delà, la réponse est identique mais rien n'est envoyé.

L'envoi passe par l'**API HTTP transactionnelle de Brevo** (HTTPS uniquement, aucun port SMTP n'est nécessaire). L'expéditeur et la clé d'API se règlent dans **Paramètres › Brevo config** (ADMIN), enregistrés en base et pris en compte dès l'envoi suivant, sans redémarrage. La clé n'est jamais renvoyée par l'API : l'écran indique seulement qu'une clé est enregistrée ; laisser le champ vide la conserve, « Rétablir les valeurs par défaut » la supprime. Le serveur, le port et la sécurité SMTP de cet onglet sont enregistrés mais ne servent pas à l'envoi.

Un champ laissé vide dans Paramètres reprend la variable d'environnement correspondante :

| Variable | Défaut | Rôle |
| --- | --- | --- |
| `BREVO_API_KEY` | — | clé d'API Brevo (`xkeysib-…`) ; **vide ici et dans Paramètres = aucun e-mail n'est envoyé** (un avertissement est journalisé) |
| `MAIL_FROM` | — | adresse d'expéditeur ; **vide ici et dans Paramètres = aucun e-mail n'est envoyé** (un avertissement est journalisé) |

**Brevo** (en local comme en production) :

1. créer un compte Brevo, puis dans *SMTP & API › API Keys* générer une **clé d'API** (`xkeysib-…`) et la saisir dans Paramètres › Brevo config (ou `BREVO_API_KEY`) ;
2. dans *Senders, Domains & Dedicated IPs*, ajouter et **vérifier l'expéditeur** saisi dans Paramètres › Brevo config (ou `MAIL_FROM`) ;
3. pour la production, **authentifier le domaine** de l'expéditeur : ajouter chez l'hébergeur DNS les enregistrements **SPF** et **DKIM** (et DMARC) fournis par Brevo, sinon les messages finissent en spam.

**Proxy** : si la variable d'environnement `HTTPS_PROXY` (ou `https_proxy`) est définie, par exemple `http://localhost:3128` sur un réseau d'entreprise, l'appel à Brevo passe par ce proxy, sauf si l'hôte figure dans `NO_PROXY` / `no_proxy` (hôte exact, suffixe de domaine ou `*`). Sans ces variables (hébergement), la connexion est directe. Elles doivent être de vraies variables d'environnement : le fichier `.env` ci-dessous ne les applique pas.

En développement, le plus simple est un fichier **`.env`**, ignoré par git et lu automatiquement au démarrage depuis le dossier de lancement : à la racine du dépôt quand l'application est lancée depuis la racine (IntelliJ), dans `gym-manager-backend/` quand elle est lancée avec Maven (`mvn -pl gym-manager-backend spring-boot:run`). Il est lu comme un fichier de propriétés Java : uniquement des lignes `CLE=valeur`, sans guillemets (ils seraient conservés dans la valeur) ni `export` :

```properties
BREVO_API_KEY=xkeysib-…
MAIL_FROM=club@mon-domaine.fr
```

Les vraies variables d'environnement restent prioritaires sur ce fichier.

Avec Docker, mettre ces variables dans `docker/.env` (fichier à ne pas versionner).

## 4 ter. Deux espaces : gestion (`/gestion`) et espace adhérent (`/espace`)

L'application a deux entrées, avec des sessions séparées que le serveur ne mélange jamais :

| Espace | Connexion | Pour qui | API |
| --- | --- | --- | --- |
| **Gestion du club** | `/gestion` (identifiant + mot de passe) | le personnel (comptes de Paramètres › Utilisateurs) | `/api/**` sauf `/api/portal/**` |
| **Espace adhérent** | `/connexion` (téléphone + mot de passe) | les adhérents dont le club a créé l'accès | `/api/portal/**` |

- **Aucun lien ne mène à `/gestion`** : le personnel tape l'adresse (à mettre en favori). Le site public affiche un bouton **Espace adhérent** (en-tête et menu mobile) qui ouvre `/connexion`. Les autres adresses de la gestion (`/adherents`, `/fiche/A003`…) n'ont pas changé.
- **Cloisonnement côté serveur** : une session adhérent n'atteint que `/api/portal/**` et `/api/public/**` (403 ailleurs) ; une session du personnel reçoit 403 sur `/api/portal/**`. Un adhérent ne lit que ses propres données (abonnements, reçus, photo), d'après sa session et jamais d'après un identifiant envoyé par le navigateur.
- **Création de l'accès** : depuis la fiche adhérent (droit Adhérents ou Fiche adhérent), **Créer l'accès** génère un **code provisoire valable 72 h** (stocké haché) et ouvre WhatsApp avec un message pour l'adhérent : lien `https://<domaine>/connexion`, code et validité. **Renvoyer un code** en crée un nouveau ; l'ancien mot de passe reste valable tant que le code n'a pas servi. **Révoquer** supprime l'accès et ferme la session de l'adhérent à son prochain appel. Il n'y a ni inscription autonome, ni envoi par SMS ou e-mail.
- **Téléphone** : l'adhérent se connecte avec le numéro de sa fiche, saisi dans n'importe quel format (`06 12 34 56 78`, `+212612345678`) : les numéros sont comparés en E.164, dans le pays du club. Deux adhérents ayant un accès ne peuvent pas partager le même numéro (409).
- **Première connexion** : avec le code, puis choix d'un mot de passe (mêmes règles que pour le personnel). Mot de passe oublié : l'accueil renvoie un code.
- **Limite de tentatives** (connexions du personnel et des adhérents) : après 5 échecs pour un même identifiant ou 20 pour une même adresse IP en 15 minutes, la connexion répond 429 « Trop de tentatives, réessayez dans quelques minutes ».
- **Contenu de l'espace** (mobile d'abord, thème clair ou sombre partagé avec la gestion) : accueil (anneau des jours restants coloré selon l'état, date de fin, reste à payer, pack, sports, prochaine séance), abonnements (périodes, paiements, reçus PDF identiques à ceux de la gestion), bouton **Renouveler** (message WhatsApp pré-rempli vers le téléphone du club), carte de membre avec QR code dynamique (voir plus bas), planning de ses sports, activités à venir (« Je participe » envoie une demande WhatsApp : l'inscription reste faite par le club), profil (photo, téléphone, mot de passe, thème, déconnexion). Pas de paiement en ligne.
- Les accès (`member_accounts`) ne font pas partie des sauvegardes, comme les comptes du personnel ; une restauration, une réinitialisation ou la suppression d'un adhérent supprime ses accès.

### Une seule session et un appareil enregistré

Comme dans les clubs à badge, un compte adhérent ne s'ouvre que sur un appareil à la fois, pour qu'il ne soit pas prêté.

- **Une seule session** : chaque connexion réussie remplace les précédentes. L'autre appareil reçoit 401 `SESSION_REPLACED` à son appel suivant et revient à `/connexion` avec le message « Vous avez été déconnecté : votre compte est maintenant utilisé sur un autre appareil ».
- **Appareil** : chaque navigateur reçoit à sa première connexion un cookie `GM_DEVICE` (aléatoire, HttpOnly, SameSite=Strict, chemin `/api/portal`, 400 jours). Le serveur n'en garde que le hachage SHA-256 (`member_devices`), avec un libellé tiré du navigateur (« iPhone · Safari »). Sur le web, un appareil est donc un **navigateur** : changer de navigateur, effacer ses données ou utiliser la navigation privée compte comme un nouvel appareil.
- **Règle**, une fois le mot de passe (ou le code provisoire) vérifié : le premier appareil est enregistré ; un autre appareil le remplace si l'adhérent a encore son **changement libre** (1, puis 0) ; sinon la connexion est refusée (403 `DEVICE_APPROVAL_REQUIRED`, aucune session) et la demande est enregistrée — une seule par adhérent, la plus récente. L'ancien appareil est retiré : y revenir consomme aussi un changement. Un refus d'appareil ne compte pas dans la limite de tentatives ; un mauvais mot de passe, si.
- **Autorisation par le club** : la fiche adhérent montre l'appareil enregistré (libellé, date, dernière connexion), le changement libre restant et la demande en attente. **Autoriser ce nouvel appareil** (droit Adhérents ou Fiche adhérent, `POST /api/members/{id}/portal-access/device-approval`) en fait l'appareil de l'adhérent, retire l'ancien, rend le changement libre et ferme les sessions ouvertes.
- L'adhérent voit son appareil et son changement restant dans **Profil › Mon appareil**. **Renvoyer un code** ne touche ni à l'appareil ni au compteur ; **Révoquer** efface les appareils avec l'accès. Comme `member_accounts`, `member_devices` n'entre pas dans les sauvegardes.

### QR code dynamique de la carte de membre et scan

Comme chez Basic-Fit, le QR code de la carte change toutes les 5 secondes, pour qu'une capture d'écran ou un partage d'écran ne serve pas à quelqu'un d'autre.

- **Jeton** : `GET /api/portal/qr` (session adhérent) renvoie `{ token, renewIn, validFor }` en millisecondes : `renewIn` jusqu'à la fin de la période de 5 s en cours, `validFor` jusqu'à ce que le serveur refuse le jeton (fin de la période suivante). Le jeton porte l'identifiant de l'adhérent et le numéro de la période de 5 s, signés en HMAC-SHA256 avec une clé tirée au démarrage du serveur (en mémoire, jamais envoyée au navigateur) et liés au jeton de session de l'adhérent. Rien n'est stocké ; un redémarrage du serveur invalide les QR codes affichés, la carte en redemande un à la période suivante.
- **QR code** : il mène à `https://<domaine>/scan/<jeton>`. L'ancien QR code fixe `/fiche/<code>` n'est plus produit ; l'adresse `/fiche/<code>` reste celle de la fiche côté gestion.
- **Scan par le club** : `/scan/<jeton>` (droit Adhérents ou Fiche adhérent, `GET /api/members/scan/{token}`) vérifie le jeton puis ouvre la fiche. Il est accepté pendant sa période et la suivante (au plus ~10 s), tant que la session qui l'a demandé est toujours celle de l'adhérent. Sinon (capture d'écran, jeton modifié, connexion sur un autre appareil depuis, accès révoqué) : 410 et la page « QR code expiré : demandez à l'adhérent de le présenter à nouveau », avec un bouton vers la liste des adhérents.
- **Carte côté adhérent** : le recto invite à toucher la carte ; le QR code n'est qu'au verso, renouvelé à chaque fin de période du serveur (toutes les 5 s) tant que le verso est affiché, avec un anneau qui se vide sur 5 s. Il est masqué et plus aucun jeton n'est demandé quand la page passe en arrière-plan ou que la fenêtre perd le focus. Sans réseau : « QR code indisponible : vérifiez votre connexion », nouvel essai à la période suivante ; un QR code non remplacé à temps disparaît quand le serveur cesse de l'accepter. Le QR code est masqué à la perte du focus et revient au retour au premier plan ou au premier toucher dans la page.
- **Limite du web** : un navigateur ne peut pas interdire une capture ou un partage d'écran. La protection repose sur la rotation de 5 s, le lien à la session et le masquage hors premier plan ; seule une application installable (Android/iOS) pourrait bloquer réellement le partage d'écran (voir § 9).

### Scanner intégré (application du club)

Scanné avec l'appareil photo du téléphone, le QR code s'ouvre dans le navigateur par défaut, où le responsable n'est souvent pas connecté : le code expire avant qu'il se connecte. L'application du club a donc son propre lecteur.

- **Accès** : bouton « Scanner » dans la barre du haut et entrée « Scanner » du groupe Adhérents (droit Fiche adhérent) ; page `/scanner`. Ce n'est pas un droit à part : il suit Fiche adhérent dans l'édition des rôles.
- **Caméra** : caméra arrière par défaut, bouton « Changer de caméra » s'il y en a plusieurs. La caméra est éteinte en quittant la page ou quand elle passe en arrière-plan, et rallumée au retour. Le navigateur n'y donne accès qu'en HTTPS (production) ou sur `localhost` ; sinon, comme en cas de permission refusée ou d'absence de caméra, un message l'explique.
- **Lecture** : environ 6 images par seconde décodées par `jsqr` (chargé seulement sur cette page), cadre de visée au centre. Seule une adresse `/scan/<jeton>` du même site est acceptée : le jeton est vérifié comme pour `/scan/<jeton>` (`GET /api/members/scan/{token}`) puis la fiche s'ouvre, avec une courte vibration si l'appareil le permet. Un autre QR code affiche « Ce QR code n'est pas une carte de membre du club. », un jeton refusé le message du serveur ; le message reste 3 s, la lecture continue et le même contenu n'est pas renvoyé au serveur pendant ces 3 s.

## 5. Paiements, renouvellements et paie

- **Encaisser** (fiche adhérent) : montant (paiement partiel possible), mode (espèces, carte bancaire, virement), date, note. Chaque paiement reçoit un **reçu numéroté** `REC-AAAA-NNNN`, avec une numérotation qui repart à 1 chaque année et n'est jamais réutilisée. Le reçu est un PDF A5 aux couleurs du club.
- **Statut de paiement** : *Payé* quand tout est réglé, *Partiel* quand une partie est payée, *Impayé* quand rien n'a été payé. Il porte sur l'ensemble des périodes de l'adhérent, arriérés compris. Le **reste à payer** apparaît sur la fiche, dans la liste des adhérents et dans les alertes.
- **Renouveler** : crée une nouvelle période, sans effacer la précédente. Elle commence à la fin de la période en cours, ou aujourd'hui si celle-ci est terminée (RG-RENOUV). Le premier paiement peut être encaissé dans la même fenêtre.
- **Supprimer une période** (ADMIN) : toute période sans **aucun** paiement, même annulé, peut être supprimée depuis la fiche, qu'elle soit la première, une période intermédiaire ou la dernière restante. Les autres périodes ne changent pas. Une période qui porte un paiement, même annulé, est refusée : il faut d'abord supprimer ce paiement.
- **Sans abonnement** : un adhérent dont on a supprimé la dernière période n'a plus ni pack, ni date de fin, ni reste de jours, ni statut de paiement (« — », hors du filtre Payé / Partiel / Impayé). Il apparaît « Sans abonnement » dans la liste, sur la fiche et dans l'export (colonne Abonnement). Il n'est pas actif (RG-ACTIF) et n'entre ni dans les alertes ni dans la paie à la commission. Sur sa fiche, « Renouveler » et « Encaisser » sont masqués au profit de **« Nouvel abonnement »**, qui crée une période avec le pack choisi, commençant aujourd'hui par défaut, avec un encaissement facultatif. Enregistrer son formulaire ne recrée jamais de période et ne demande pas de pack ; un encaissement direct est refusé (« Aucun abonnement »).
- **Historique** : la fiche liste chaque période avec ses paiements et ses reçus. La page **Paiements** sert de journal de caisse : filtres par période et par mode, totaux par mode, export CSV.
- **Correction** (ADMIN) : un paiement se *modifie* (même numéro, reçu régénéré, traçabilité de qui et quand) ou s'*annule* avec un motif obligatoire. Le numéro reste alors utilisé et le reçu affiche « ANNULÉ ». Seul un paiement **annulé** peut ensuite être supprimé de l'historique depuis la fiche adhérent ; son numéro n'est jamais réutilisé. Un renouvellement qui n'a plus aucun paiement après cette suppression est supprimé avec lui (la première période de l'adhérent est toujours conservée).
- **Paie du personnel** (ADMIN, menu Club › Paie du personnel) : pour chaque mois, le salaire dû (RG-SALAIRE pour ce mois), le montant déjà versé et le reste. Un salaire peut être versé en une ou plusieurs fois (acomptes), avec un **reçu de salaire** `SAL-AAAA-NNNN` en PDF, un historique par personne et un export CSV.
- **Charges** (droit « Charges », menu Club › Charges) — RG-CHARGE : électricité, eau, internet, loyer, ménage, entretien du matériel, autre.
  - **Permanente** : créée sans mois, elle est due **chaque mois** à partir de son mois de création (jamais avant), et apparaît aussi dans les mois à venir. Le montant est facultatif :
    - sans montant, le bouton « Régler » demande chaque mois le montant, la date et le mode de paiement ;
    - avec un montant **réglé automatiquement chaque mois**, le mois de création est réglé aussitôt, puis chaque mois suivant le 1er, avec ce montant et ce mode de paiement. Les mois à venir affichent « Automatique » et ne comptent pas comme « à régler ». Un règlement automatique supprimé à la main n'est pas recréé ; la modification de la charge active ou coupe le règlement automatique ;
    - avec un montant réglé **juste ce mois-ci**, seul le mois de création est réglé ; les mois suivants se règlent comme une charge sans montant.
  - « Arrêter » la rend non due après le mois en cours, sans perdre ses règlements ; « Reprendre » la rend due de nouveau (le règlement automatique reprend au mois en cours).
  - L'écran Charges montre **un seul tableau**, celui du mois choisi ; le menu ⋮ de chaque ligne modifie, arrête, reprend ou supprime la charge.
  - **Ponctuelle** : elle concerne un mois choisi. Si le montant est connu, on le saisit et on peut la régler aussitôt ; sinon elle reste « à régler » et le montant est saisi au règlement.
  - Un seul règlement par charge et par mois, sans reçu PDF. Le corriger ou le supprimer demande le droit « Corriger ou supprimer un règlement de charge ». Une charge déjà réglée ne se supprime pas : supprimer d'abord ses règlements, ou l'arrêter si elle est permanente.
- **Business** (droit « Business », menu Club › Business) — RG-BUSINESS : ventes et services du club (kimonos, vêtements, compléments, coaching, programmes, séances privées…), sur le modèle des charges mais en recette.
  - **Permanent** (dû chaque mois à partir de son mois de création) ou **ponctuel** (un mois choisi). Le montant est facultatif ; pour un permanent, il est le montant attendu chaque mois. À la création, un permanent à montant connu est encaissé **automatiquement chaque mois** (le 1er), **juste ce mois-ci**, ou **plus tard** à la main ; un ponctuel peut être encaissé aussitôt.
  - **Lié à un adhérent** (facultatif) : son montant dû ce mois-ci s'ajoute au prix affiché de l'adhérent (« + … services » dans la liste, « Services liés » sur la fiche), et ce qui reste à encaisser des mois écoulés s'ajoute à son **reste à payer** (donc à son statut de paiement). Les jours d'abonnement ne changent pas. L'encaissement se fait depuis l'écran Business, jamais par un reçu d'abonnement. Supprimer l'adhérent garde le business, sans lien.
  - Arrêter, reprendre, supprimer, corriger ou supprimer un encaissement : comme pour les charges ; la correction demande le droit « Corriger ou supprimer un encaissement business ».
- **Personnel interne** : un membre du personnel peut être déclaré « interne » : il n'a pas de mode de rémunération, n'a pas de salaire et n'apparaît pas dans la paie. Les fonctions ne forment pas une liste fixe : l'icône crayon à gauche du filtre Fonction de la page Personnel ouvre une fenêtre pour en **ajouter** une ou en **supprimer** plusieurs (droit « Personnel ») ; celles affectées à un membre du personnel, actif ou non, sont grisées. Paramètres › Fonctions permet toujours de les renommer ou de les désactiver.
- **Activités gratuites ou payantes** : le formulaire d'une activité choisit son type ; seule une activité payante a un prix (par inscrit).
- Les préfixes `REC` et `SAL` et la mention en pied de reçu se règlent dans Paramètres › Reçus.
- **Envoi WhatsApp des reçus** : prévu pour une étape ultérieure. Pour l'instant, le PDF s'ouvre, se télécharge et se joint manuellement.

## 5 bis. Sauvegarde, restauration et réinitialisation (Paramètres › Données, ADMIN)

**Exporter la base** télécharge une sauvegarde complète `gym-manager-AAAA-MM-JJ.zip` : `data.json` (toutes les tables des données du club et les paramètres) et `uploads/` (photos des adhérents et logo du club). Les comptes utilisateurs ne sont pas exportés.

**Importer une sauvegarde** remplace **toutes les données actuelles** par celles du fichier, après avoir tapé `SUPPRIMER`, en une seule transaction (tout ou rien) : en cas d'erreur, rien n'est modifié. Les comptes utilisateurs sont conservés, l'ADMIN qui importe garde donc son accès. Une sauvegarde produite par une version **plus ancienne** du schéma est acceptée si les tables sauvegardées n'ont pas changé depuis (mêmes colonnes) ; sinon, comme une sauvegarde d'une version plus récente ou inconnue, elle est refusée avec un message qui nomme les deux versions. L'archive est limitée à 100 Mo.

**Réinitialiser les données** : efface adhérents, paiements, sports, personnel, packs, remises, durées, activités et paie, et remet les numéros à zéro, après avoir tapé `SUPPRIMER`. Les comptes, les paramètres et le logo sont conservés.

**Logo et icône** : le logo du club est intégré à l'application. L'emblème apparaît dans le menu, le logo complet sur la connexion et sur les reçus, et l'icône d'application sert d'onglet et d'icône sur l'écran d'accueil d'un téléphone ou d'une tablette (`manifest.webmanifest`). Un autre logo peut être téléversé dans Paramètres › Club, avec un retour possible au logo par défaut.

## 6. Tests

- `gym-manager-backend/src/test/java/.../rules/RulesTest.java` : **tests** des règles RG-PACK, RG-PRIX (avec et sans cumul), RG-FIN (fins de mois, années bissextiles), RG-JOURS, RG-STATUT, RG-ACTIF, RG-SITUATION (seuils paramétrés), RG-SALAIRE (fixe, commission au prix mensuel des adhérents en cours, jour limite d'inscription reporté au mois suivant, coachs multiples en part entière ou partagée, adhérent compté une seule fois), RG-MASSE, RG-CA (mois, trimestre, année, par sport), statut Payé / Partiel / Impayé, reste à payer, RG-RENOUV, RG-PURGE, RG-CHARGE (mois dus d'une charge permanente) et RG-INSCR (tranches d'âge, taux de renouvellement).
- `gym-manager-backend/src/test/java/.../AcceptanceTest.java` : **41 tests** (dont la sauvegarde, la restauration à l'identique, les sauvegardes refusées et la réinitialisation) de bout en bout de l'API sur les données du seed, avec la date du jour figée au 18/11/2026, sur un PostgreSQL 17 lancé par Testcontainers (Docker requis). Ils couvrent les critères 2 à 7, 9 et 10 de la section 12, les validations et les activités complètes, ainsi que les paiements partiels, les reçus PDF, les modifications et annulations, les renouvellements, l'adhérent sans abonnement, la paie, les droits de l'ACCUEIL, ainsi que le mot de passe oublié (réponse identique, expiration, remplacement de l'ancien mot de passe, limites de fréquence, envoi non configuré ou en échec) l'adresse e-mail (unique), le téléphone et la photo des comptes, et les rôles personnalisés.
- `gym-manager-backend/src/test/java/.../PortalTest.java` : espace adhérent (première connexion avec le code, code expiré, limite de tentatives, accès révoqué ou adhérent supprimé, cloisonnement dans les deux sens, reçus d'un autre adhérent, accès créé deux fois, unicité du téléphone, photo).
- `gym-manager-frontend/src/**/*.spec.ts` : formats français, recherche sans accents, tri, filtres et pagination des tableaux.

## 7. Organisation du code

```
gym-manager-backend/
  src/main/java/com/gymmanager/gym/
    rules/        Rules.java — module pur des règles RG-*
    domain/       entités JPA
    repository/   dépôts Spring Data
    service/      ClubStateService (vue calculée du club), services métier, statistiques
    settings/     catalogue des paramètres (valeurs par défaut de la section 6) + service
    security/     Spring Security, utilisateurs, contrôle « mot de passe à changer »
    web/          contrôleurs REST (/api/...) + service de l'appli Angular
    seed/         données de démonstration (section 11 + paiements, un renouvellement, paie d'octobre)
  src/main/resources/db/changelog/   changelogs Liquibase
gym-manager-frontend/src/app/
  core/      API, authentification, configuration, formats, intercepteur
  shared/    tableau triable/paginé, sélection multiple avec recherche, modales, badges, graphiques
  layout/    menu latéral + en-tête
  pages/     une page par écran (11 pages + connexion)
  site/      site vitrine public
  portal/    espace adhérent (/espace) : routes, session, coque à onglets, pages
```

Principales routes de l'API : `/api/payments` (+ `/{id}/receipt.pdf`), `/api/members/{id}/renew`, `/api/payroll` (+ `/payments/{id}/receipt.pdf`), `/api/members`, `/api/packs`, `/api/discounts`, `/api/durations`, `/api/sports`, `/api/staff`, `/api/activities`, `/api/registrations`, `/api/alerts`, `/api/dashboard`, `/api/stats`, `/api/settings`, `/api/users`, `/api/functions`, `/api/config`, `/api/auth/*`.

## 8. Hypothèses retenues

Pour chaque point que le cahier des charges ne tranche pas, la règle la plus simple compatible avec lui a été appliquée.

1. **Aujourd'hui** = date du jour dans le fuseau du club, déduit des paramètres `P(Pays)` et `P(Ville)` (si renseignée) ; sans ville, celui de la capitale du pays.
2. **Alertes** : le tableau liste tous les adhérents **non désactivés** qui ont un abonnement, expirés compris (sinon il n'y aurait rien à relancer), triés par jours restants croissants. Le compteur « en alerte » compte ceux dont le reste de jours est < 0. Le message « bientôt » est proposé pour les situations « Expire bientôt » et « À suivre ». Sur la fiche adhérent, le bouton WhatsApp n'apparaît que pour « Expiré » ou « Expire bientôt ».
3. **Statistiques** : quatre onglets, ouverts sur le mois en cours : Suivi des salaires, Suivi des revenus, Suivi des inscriptions, Suivi des charges. Chaque onglet propose les périodes **3 mois**, **6 mois**, **12 mois** (mois en cours compris), **Année en cours** et **Personnalisée**.
   - **Suivi des inscriptions** (RG-INSCR) : *nouvelles inscriptions* (date d'inscription dans la période), *renouvellements* (toute période d'abonnement autre que la première d'un adhérent, à sa date de début), *départs* (abonnement arrivé à terme dans la période, jusqu'à aujourd'hui, sans période suivante), *taux de renouvellement* (abonnements arrivés à terme et renouvelés / arrivés à terme) et *solde net* (inscriptions − départs). Répartition par mois, par sport, par durée du premier abonnement et par âge à l'inscription. Un adhérent supprimé (à la main ou par la suppression automatique) sort de ces chiffres.
   - **Suivi des charges** : charges réglées par mois concerné et par catégorie, charges encore à régler, et **bénéfice = revenus (abonnements, activités payantes, business) − salaires versés − charges réglées** (au mois qu'ils concernent). Les charges non réglées ne sont pas déduites.
   - **Suivi des revenus** : le CA réunit trois sources, détaillées par mois et en indicateurs : **abonnements** (paiements des adhérents, à leur date), **activités payantes** (prix × inscrits, au mois de l'activité, activités actives seulement) et **business** (encaissements, à leur date, avec une répartition par catégorie). La période choisie s'applique au CA, à sa répartition par mode de paiement (adhérents et business), au CA mensuel, au CA des abonnements par sport et aux activités (filtrées par leur date). Les indicateurs « Reste à encaisser » (somme des restes à payer des adhérents non désactivés, business liés compris), « Assurances impayées » et « Adhérents actifs » décrivent l'état actuel. Les tableaux trimestriel et annuel couvrent toutes les années, du premier adhérent ou paiement à l'année en cours. Le CA « encaissé ce mois » du tableau de bord compte aussi les trois sources ; la commission des coachs reste calculée sur les seuls abonnements.
4. **RG-CA** (avec les paiements) : le chiffre d'affaires est la somme des **paiements encaissés et non annulés**, à leur date de paiement, et non plus le prix des abonnements à leur date d'inscription. C'est le changement voulu : un renouvellement n'efface plus l'historique. Le CA par sport compte un paiement dans chacun des sports de l'adhérent.
4 bis. **Prix d'une période** : il suit les règles et les paramètres (RG-PRIX, cumul, arrondi, tarifs) tant qu'aucun paiement n'est enregistré, puis il est **figé au premier paiement**, pour que les reçus déjà émis restent justes si un tarif change. Le critère 6 reste donc vrai pour un adhérent qui n'a encore rien payé.
4 ter. **Statut de paiement** (RG-STATUT révisé) : *Payé* quand le total payé couvre le total dû de toutes les périodes, *Partiel* quand un montant a été payé, *Impayé* sinon. L'expiration (reste de jours, date de fin, situation, alertes, RG-ACTIF) est calculée sur la **dernière période atteinte par les paiements** : le total payé (hors annulés) remplit les périodes dans l'ordre, si bien qu'un paiement imputé sur un arriéré compte aussi, alors qu'un renouvellement impayé ne prolonge pas les jours. Sans aucun paiement, on prend la période la plus récente déjà commencée, ou la première si toutes sont à venir. La date proposée pour un renouvellement reste la fin de la dernière période. Un paiement ne peut pas dépasser le reste à payer de la période choisie, ni être daté dans le futur. Par défaut, il s'impute sur la période impayée la plus ancienne.
5. **RG-SALAIRE** :
   - les adhérents désactivés sont exclus ;
   - la commission d'un mois porte sur **tous les adhérents dont l'abonnement est en cours ce mois-ci**, au **prix mensuel** (prix de la période ÷ nombre de mois). Une période de N mois compte dans N mois de salaire : à partir de son mois de début, ou du mois suivant si elle commence le **jour limite** `P(salary.cutoffDay)` (25 par défaut) ou après. Exemple : un inscrit du 10/11 compte en novembre, un inscrit du 25/11 à partir de décembre. Un adhérent compte une seule fois par membre du personnel (sa période la plus récente) ;
   - la paie d'un mois passé se recalcule avec les données actuelles. Un versement ne peut pas dépasser le reste à verser du mois (acomptes possibles) ni concerner un mois futur ;
   - en mode « partage égal », un adhérent qui pratique plusieurs sports du même coach compte une fois, avec la part la plus favorable ;
   - la part se saisit en fraction (`1/3`, exacte, c'est la valeur par défaut) ou en pourcentage (`33,33`, `40 %`).
6. Tout membre du personnel peut être rattaché comme coach à un sport, quelle que soit sa fonction. Le téléphone du personnel est facultatif, mais validé s'il est saisi.
7. **Suppression** : un adhérent sans paiement actif se supprime (avec ses périodes, ses paiements annulés, ses inscriptions et sa photo). Un adhérent qui a des paiements non annulés est conservé pour la comptabilité : il faut les annuler ou le désactiver. De même, un membre du personnel avec des versements ne se supprime pas. Une période sans aucun paiement, même annulé, peut être supprimée par l'ADMIN, y compris la dernière restante : l'adhérent est alors « Sans abonnement » (voir section 5). Les autres éléments se suppriment uniquement s'ils ne sont référencés nulle part ; sinon le serveur refuse et invite à les **désactiver**. La remise « Aucune » ne peut être ni supprimée ni désactivée.
7 bis. **RG-PURGE — suppression automatique** : chaque nuit (3 h, heure du serveur ; `MEMBER_PURGE_CRON` pour changer), un adhérent **sans aucun reste à payer** est supprimé **3 mois** (par défaut) après être devenu inactif (date de désactivation), expiré (date de fin de son abonnement) ou sans abonnement (date de suppression de sa dernière période). L'onglet **Paramètres › Suppression auto** (ADMIN) permet de la désactiver, de changer le délai (1 à 60 mois) et de choisir lesquels de ces trois états comptent ; il liste les adhérents que la prochaine exécution supprimera avec les réglages enregistrés. La condition « aucun reste à payer » n'est pas réglable. Contrairement à la suppression manuelle, **ses paiements partent avec lui**, annulés ou non : le CA passé et la paie à la commission des mois concernés baissent d'autant, ses reçus disparaissent. Un reste à payer le garde, quelle que soit son ancienneté ; réactiver un adhérent ou lui créer un abonnement arrête son délai. Pour les adhérents déjà inactifs ou sans abonnement avant cette règle (ou issus d'une restauration), le délai part de la première nuit qui suit la mise en production ; les expirés depuis plus de 3 mois sans reste à payer sont supprimés dès cette première nuit.
8. **Codes** : chaque entité a un compteur qui ne recule jamais. Changer le préfixe ou le nombre de chiffres ne touche que les codes futurs.
9. **Unicité d'un adhérent** (nom, prénom, téléphone) : la comparaison ignore la casse et les accents. Les numéros sont enregistrés sans espaces.
10. L'arrondi `P(arrondi)` s'applique au prix total des packs et au prix adhérent.
11. **Activités** : les activités de démonstration datent de septembre et octobre 2026, elles sont donc passées au 18/11/2026. La page Activités affiche « Toutes » par défaut, et le tableau de bord indique « Aucune activité à venir » tant qu'aucune activité future n'est créée.
12. Tous les tableaux sont paginés (les petits tableaux n'affichent la pagination que s'ils dépassent une page). Les listes sont triées et filtrées dans le navigateur : quelques centaines d'adhérents se chargent instantanément. L'export CSV porte sur les lignes filtrées (séparateur `;`, UTF-8 avec BOM, compatible Excel).
13. **Sécurité** : les sessions sont en mémoire, donc un redémarrage du serveur demande de se reconnecter. La protection CSRF repose sur le cookie `SameSite=Strict` et `HttpOnly`, et sur une API qui n'accepte que du JSON ou du multipart.
14. Le document remis à l'adhérent est un **reçu de paiement numéroté**, pas une facture avec mentions légales (ICE, IF, TVA). Le « reçu de salaire » est un document interne de suivi des versements : il ne remplace pas un bulletin de paie légal (CNSS, IR).
14 bis. **Base existante** : la migration V2 transforme l'abonnement de chaque adhérent en première période, sans perte de données. Comme aucun paiement n'existait avant, ces adhérents apparaissent *Impayé* jusqu'au premier encaissement. Recréez la base (`docker compose -f docker/docker-compose.yaml down -v`) pour repartir des données de démonstration, qui comprennent des paiements.

**Passage de Flyway à Liquibase** : une base PostgreSQL créée par l'ancienne version (migrations Flyway) n'a pas de table `databasechangelog` ; Liquibase rejouerait V1 et le démarrage échouerait. Recréez-la une fois avec `docker compose -f docker/docker-compose.yaml down -v` (les données de démonstration sont rechargées au démarrage).
15. Le port par défaut est **8090** (le 8080 est souvent déjà occupé). Il se change avec `PORT`.

## 9. Suite possible : application mobile

L'API REST est indépendante de l'interface. Une application mobile (Ionic/Capacitor avec Angular, ou native) pourra la réutiliser telle quelle. Il faudrait seulement ajouter une authentification par jeton (JWT) à côté de la session actuelle. Une telle application pourrait aussi interdire les captures et le partage d'écran pendant l'affichage du QR code de la carte de membre (`FLAG_SECURE` sur Android, masquage à la capture sur iOS), ce que le web ne permet pas.
