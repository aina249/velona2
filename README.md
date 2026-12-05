# Vélona — plateforme web (V1)

Application web installable (PWA) pour Vélona, nutrition & hygiène de vie à Antananarivo.
Trois espaces dans une seule application :

| Espace            | Adresse    | Pour qui                                                                                                                                                         |
| ----------------- | ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Espace client** | `/app`     | Les clients : test de vitalité, inscription, rendez-vous, check-in hebdomadaire, courbes, menus, repas livrés, messagerie, factures, fiche de renseignements     |
| **Cockpit**       | `/cockpit` | Annick : tableau de bord, alertes, dossiers clients, fiche de consultation, programmes, menus, agenda, check-ins, messagerie, facturation, prospects, paramètres |
| **Cuisine**       | `/cuisine` | Équipe cuisine et livraison : production du jour, liste de courses, étiquettes, feuille de route                                                                 |

Le test de vitalité public est à l'adresse `/test` : c'est le lien à mettre sur le site et sur les réseaux sociaux.

---

## 1. Technique en bref

- **Serveur** : Node.js 20+ **sans aucune dépendance d'exécution** (HTTP, sécurité, connecteur PostgreSQL et envoi d'e-mails écrits en Node pur). Si le paquet `pg` est installé, il est utilisé automatiquement à la place du connecteur intégré.
- **Base de données** : PostgreSQL 14 ou plus récent.
- **Interface** : React 19, compilée avec esbuild en fichiers statiques servis par le serveur Node. Installable sur téléphone (« Ajouter à l'écran d'accueil »), fonctionne avec une connexion instable.
- **Sécurité** : mots de passe hachés (scrypt), sessions en base (cookie HttpOnly, révocables), protection CSRF, en-têtes de sécurité (CSP), limitation des tentatives de connexion, contrôle d'accès par rôle (client / admin / cuisine), photos vérifiées et servies uniquement à leur propriétaire et à l'équipe. Les données de l'API ne sont jamais mises en cache sur le téléphone.

```
velona/
├── server/            API + fichiers statiques
│   ├── src/
│   │   ├── index.js           démarrage, rappels automatiques
│   │   ├── migrate.js         migrations SQL
│   │   ├── seed.js            comptes et données initiales
│   │   ├── lib/               connecteur PostgreSQL, HTTP, auth, e-mails, règles métier
│   │   └── routes/            public, client, admin (cockpit), cuisine
│   ├── migrations/001_init.sql
│   └── test/api.test.js       30 tests de bout en bout
├── client/            interface React
│   ├── src/pages/{public,client,admin,kitchen,shared}
│   ├── static/        logo, icônes, manifeste PWA
│   └── build.js       compile vers server/public
├── Dockerfile, docker-compose.yml, Caddyfile.example
```

---

## 2. Installation sur un serveur (Ubuntu / Debian)

### a. Prérequis

```bash
sudo apt install -y postgresql
# Node.js 22 : https://nodejs.org (ou via nvm)
```

### b. Base de données

```bash
sudo -u postgres psql -c "CREATE USER velona WITH PASSWORD 'MOT_DE_PASSE_FORT';"
sudo -u postgres createdb -O velona velona
```

### c. Application

```bash
cd velona
npm run install:all          # installe esbuild + React (client) et pg (serveur, facultatif)
npm run build                # compile l'interface dans server/public
cp server/.env.example server/.env
nano server/.env             # renseigner DATABASE_URL, APP_URL, ADMIN_EMAIL, ADMIN_PASSWORD…
cd server
npm run migrate              # crée les tables
npm run seed:admin           # crée le compte d'Annick + 16 plats de départ + horaires par défaut
npm run seed:kitchen         # (facultatif) compte cuisine
npm start                    # http://localhost:3000
```

### d. Lancement permanent (systemd)

`/etc/systemd/system/velona.service` :

```ini
[Unit]
Description=Vélona
After=network.target postgresql.service

[Service]
WorkingDirectory=/opt/velona/server
ExecStart=/usr/bin/node src/index.js
Restart=always
User=velona
Environment=NODE_ENV=production

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl enable --now velona
```

### e. HTTPS (obligatoire)

Placez l'application derrière **Caddy** (certificat automatique, voir `Caddyfile.example`) ou Nginx. Mettez `COOKIE_SECURE=true` et `TRUST_PROXY=true` dans `.env` (sans proxy, laissez `TRUST_PROXY` absent : l'en-tête `X-Forwarded-For` serait alors fourni par le visiteur et ne doit pas servir à limiter les tentatives de connexion). L'installation sur téléphone et le mode hors ligne exigent HTTPS.

### Variante Docker

```bash
echo "DB_PASSWORD=MOT_DE_PASSE_FORT" > .env
cp server/.env.example server/.env    # puis compléter
docker compose up -d --build
docker compose exec app node src/seed.js --admin --meals --hours
```

### Connexion avec Google et Facebook

La connexion sociale est optionnelle et reste désactivée tant que les variables
OAuth ne sont pas renseignées dans `server/.env`. Les secrets ne doivent jamais
être ajoutés au dépôt ou au client web.

1. Créez une application web dans [Google Cloud](https://console.cloud.google.com/)
   puis renseignez `GOOGLE_OAUTH_CLIENT_ID` et `GOOGLE_OAUTH_CLIENT_SECRET`.
2. Créez une application « Facebook Login » dans
   [Meta for Developers](https://developers.facebook.com/), activez les
   permissions `public_profile` et `email`, puis renseignez
   `FACEBOOK_OAUTH_APP_ID` et `FACEBOOK_OAUTH_APP_SECRET`.
3. Dans les deux consoles, ajoutez exactement les URI de redirection suivantes,
   en remplaçant le domaine si nécessaire :

   ```text
   https://app.velona.mg/api/auth/oauth/google/callback
   https://app.velona.mg/api/auth/oauth/facebook/callback
   ```

4. Vérifiez que `APP_URL` correspond au domaine public HTTPS de l'application,
   puis redémarrez le serveur.

Le flux ne conserve aucun jeton des fournisseurs. Il ouvre une session Vélona
uniquement pour un compte client déjà créé avec la même adresse e-mail, afin de
préserver le recueil de consentement effectué à l'inscription.

### Mode sombre

L'espace client, le cockpit et la cuisine ont un mode sombre : « Automatique »
(suit le téléphone), « Clair » ou « Sombre », dans Profil → Affichage ou
Paramètres → Cet appareil. Le choix est propre à chaque appareil. Le site
vitrine et les pages de connexion restent clairs ; l'impression aussi.

### Documents PDF : factures et menus

Les factures (client et cockpit) et les menus de la semaine se téléchargent en
vrai fichier PDF, à imprimer ou à partager sur WhatsApp. Ils sont générés par
le serveur en Node pur (`server/src/lib/pdf.js`) : polices standard du PDF
(accents français), logo, pagination. La facture à régler rappelle les numéros
MVola / Orange Money / Airtel Money ; les menus tiennent sur une page A4 paysage
(les descriptions se raccourcissent si la semaine est très remplie).

### Rendez-vous : report et agenda du téléphone

Le client peut **déplacer** un rendez-vous (nouveau créneau libre, cabinet ou
visio) et l'**ajouter à l'agenda** de son téléphone (fichier .ics : Google
Agenda, Calendrier iOS, Outlook ; un report remplace l'événement importé).
Annick peut déplacer n'importe quel rendez-vous depuis l'Agenda : le client
reçoit un message, une notification et un e-mail. Après un report, la salle de
visio est recréée pour le nouvel horaire et les rappels sont réarmés.

### Messagerie en temps réel

Les messages arrivent instantanément des deux côtés, avec l'indicateur « en
train d'écrire », l'accusé « Vu à … » et la pastille de non-lus dans la
navigation. Le serveur pousse de simples signaux par Server-Sent Events
(`/api/events`, Node pur) : ils ne contiennent jamais le texte des messages,
que l'interface va chercher par l'API habituelle. Si la connexion temps réel
est coupée, l'application revient d'elle-même au rechargement périodique.

- Caddy n'a besoin d'aucun réglage. Derrière Nginx, l'en-tête
  `X-Accel-Buffering: no` est envoyé ; garder `proxy_read_timeout` ≥ 60 s.
- Les connexions sont gardées en mémoire : lancer **un seul** processus Node
  (c'est le cas avec systemd ou Docker tels que décrits ici).
- Une session révoquée (déconnexion, mot de passe changé) coupe le flux en
  moins de 30 secondes.

### Notifications push

Les clients et Annick peuvent recevoir des notifications sur leur téléphone ou
leur ordinateur (Profil → Notifications pour les clients, Paramètres →
Cet appareil dans le cockpit). L'envoi est écrit en Node pur (chiffrement
RFC 8291, authentification VAPID RFC 8292) : aucun service tiers à payer.

1. Générez les clés une seule fois : `cd server && npm run push:keys`.
2. Copiez les trois lignes `VAPID_…` dans `server/.env` puis redémarrez.
   Ne changez plus ces clés : les appareils abonnés devraient se réabonner.

Notifications envoyées : nouveau message d'Annick, nouvelle facture, rappel de
rendez-vous la veille, rappel de check-in, visio qui commence (client) ;
nouveau message d'un client, nouveau rendez-vous, visio qui commence (Annick).
Le texte reste général : aucune donnée de santé ni contenu de message
n'apparaît sur l'écran verrouillé. HTTPS obligatoire ; sur iPhone (iOS 16.4+),
l'appli doit d'abord être ajoutée à l'écran d'accueil.

### Visio intégrée (Daily)

Les rendez-vous « en visio » se déroulent dans Vélona (`/app/visio/:id` pour le
client, bouton **Visio** dans l'Agenda pour Annick), grâce à
[Daily](https://www.daily.co/) affiché dans une iframe. L'offre gratuite
(10 000 minutes-participant par mois, soit environ 80 consultations d'une heure)
suffit au lancement.

1. Créez un compte sur [dashboard.daily.co](https://dashboard.daily.co/) et
   notez le sous-domaine choisi (`velona` pour `https://velona.daily.co`).
2. Copiez la clé API (Developers → API keys) puis renseignez dans `server/.env` :

   ```text
   DAILY_API_KEY=…
   DAILY_DOMAIN=velona
   ```

3. Redémarrez le serveur.

Fonctionnement : une salle **privée** est créée à la première ouverture du
rendez-vous ; chaque participant reçoit un jeton nominatif (Annick entre en tant
qu'hôte). La salle ouvre 15 minutes avant le créneau et se ferme 30 minutes après
la fin prévue ; elle est supprimée si le rendez-vous est annulé. Aucun
enregistrement n'est fait. La clé API reste sur le serveur. Sans ces variables,
la page visio affiche « La visio n'est pas encore configurée ».

### Assistant IA de la FAQ (Google Gemini)

La page **FAQ & contact** propose un assistant de conversation. Avec une clé
Gemini, il répond grâce à l'IA de Google ; sans clé, il répond avec la FAQ
écrite à l'avance (`client/src/lib/faqBot.js`). La page fonctionne donc dans
les deux cas.

1. Créez une clé gratuite sur [Google AI Studio](https://aistudio.google.com/apikey)
   (compte Google, sans carte bancaire pour l'offre gratuite).
2. Ajoutez-la dans `server/.env` :

   ```text
   GEMINI_API_KEY=…
   # facultatif, modèle utilisé (par défaut : gemini-flash-latest)
   GEMINI_MODEL=gemini-flash-latest
   ```

3. Redémarrez le serveur. Le sous-titre de l'assistant devient « Assistant IA ».

Fonctionnement : le navigateur envoie la conversation à `/api/public/assistant` ;
le serveur ajoute les consignes et les informations publiques du cabinet
(horaires, livraison, tarifs publiés, programmes), puis interroge Gemini. La clé
ne quitte jamais le serveur. L'IA a pour consigne de ne rien inventer, de ne
donner aucun avis médical et de renvoyer vers Annick sur WhatsApp quand elle ne
sait pas. Chaque visiteur est limité à 20 questions par quart d'heure. Si Google
ne répond pas (panne, quota gratuit atteint), l'assistant passe automatiquement
sur la FAQ écrite.

À savoir : avec l'offre gratuite, Google peut utiliser les conversations pour
améliorer ses produits. Un message sous l'assistant demande donc aux visiteurs
de ne partager aucune information personnelle ou de santé. Pour un usage réel
avec des clients, passez à l'offre payante (conversations non réutilisées).

---

## 3. Sauvegardes (à mettre en place dès le premier client)

Ce sont des **données de santé** : la sauvegarde quotidienne est indispensable.

```bash
# /etc/cron.daily/velona-backup
pg_dump -U velona velona | gzip > /var/backups/velona/db-$(date +%F).sql.gz
tar czf /var/backups/velona/uploads-$(date +%F).tar.gz /var/lib/velona/uploads
find /var/backups/velona -mtime +30 -delete
```

Copiez aussi ces sauvegardes hors du serveur (autre machine ou stockage chiffré).

---

## 4. Premiers pas dans le cockpit

1. **Paramètres → Tarifs** : saisir les prix en Ariary (bilan, programmes, formules repas).
2. **Paramètres → Paiement** : numéros MVola / Orange Money / Airtel Money affichés aux clients.
3. Les tarifs renseignés s'affichent aussi sur le site public (Programmes, Repas livrés) ; un tarif à 0 affiche « indiqué après le bilan ».
4. **Paramètres → Livraison & agenda** : jours de livraison, quartiers desservis, durée des créneaux, délai pour qu'un client déplace ou annule un rendez-vous (12 h par défaut) et nombre de reports possibles en ligne (2 par défaut).
5. **Agenda → Mes horaires** : plages de consultation (les clients réservent dedans).
6. **Repas & menus** : vérifier et compléter les 16 plats de départ (ingrédients **par portion** : ils calculent la liste de courses).
7. **Paramètres → Équipe** : créer le compte de la personne en cuisine.

### Le cycle d'un client

1. Il fait le **test de vitalité**, crée son compte et **réserve son bilan**.
2. Pendant le bilan, Annick remplit la **consultation** (mesures, IMC et ratio calculés, bilan biologique, évaluation) puis crée le **programme** (30, 60 ou 90 jours, objectif chiffré) : la facture part automatiquement.
3. Annick compose ses **menus de la semaine** (onglet Menus du dossier, bouton « Copier la semaine précédente »).
4. Chaque semaine, le client fait son **check-in** ; Annick le consulte et répond, la réponse arrive dans sa messagerie.
5. S'il choisit une **formule repas**, Annick reçoit la demande (alerte du tableau de bord, notification, e-mail) et la **valide** dans le dossier, onglet Repas, puis établit la facture. Une fois la formule active, la cuisine clique sur « Générer » : commandes, production, liste de courses, étiquettes (avec allergies) et feuille de route par quartier.
6. Entre deux check-ins, le client tient son **journal des repas** (photo de l'assiette et/ou description) ; Annick le consulte dans l'onglet Journal du dossier et commente, le client est notifié. Absent un jour ? Il **saute une livraison** jusqu'à l'avant-veille (Repas livrés) : elle disparaît de la production et des courses, la cuisine et Annick sont prévenues.
7. Il note les plats reçus (1 à 5 étoiles, Repas livrés → Livraisons reçues) : la moyenne et les avis apparaissent dans Repas & menus. Si aucun créneau ne lui convient, il s'inscrit sur la **liste d'attente** (Rendez-vous) : il est prévenu dès qu'un rendez-vous est annulé ou déplacé, ou qu'Annick ouvre des horaires (Agenda → Liste d'attente).
8. Annick publie des **fiches conseils** (Cockpit → Fiches conseils) ; les clients les lisent sur leur accueil. Trois fiches de départ sont fournies en brouillon : à relire avant publication.
9. Le client paie par mobile money et touche **« J'ai payé »** avec la référence ; Annick **confirme** dans Facturation.

### Automatique

- Alertes du tableau de bord : client sans check-in depuis 10 jours, poids en hausse sur deux relevés, glycémie en hausse de plus de 10 %, paiement déclaré ou en retard, programme qui se termine (renouvellement).
- E-mails (si `SMTP_URL` est renseigné) : bienvenue, confirmation et rappel de rendez-vous la veille, rappel de check-in hebdomadaire, nouvelle facture, nouveau message, lien « mot de passe oublié » (valable 30 min, usage unique) et confirmation de changement. Historique dans Paramètres → E-mails.
- Réponse automatique à chaque premier message de la journée, rappelant de consulter un médecin en cas de symptôme.

---

## 5. Données de démonstration

```bash
npm run seed:demo     # 5 clients FICTIFS (mot de passe : demo-velona-2026), à ne PAS lancer en production
npm run seed:reset-demo  # supprime puis recrée ces 5 clients fictifs (après une mise à jour des données de démo)
```

## 6. Tests

Les tests tournent sur une **base dédiée**, jamais sur la base de travail (`DATABASE_URL`) :
ils créent des comptes, des rendez-vous et des factures de test.

Une seule fois, créez une base vide et indiquez-la dans `server/.env` :

```bash
createdb -U postgres -O velona velona_test
# server/.env
TEST_DATABASE_URL=postgres://velona:MOT_DE_PASSE@127.0.0.1:5433/velona_test
```

Puis :

```bash
cd server
npm test        # prépare la base de test (migrations + démo), lance un serveur de test sur le port 3101
                # (sans e-mail réel ni visio Daily), puis exécute toutes les suites :
                #  - 68 tests de bout en bout : sécurité, mots de passe, chevauchements de rendez-vous, paramètres, inscription, export et suppression du compte, journal des repas, livraison sautée,
                #    fiches conseils, liste d'attente, notes des plats, mot de passe oublié, push, messagerie temps réel,
                #    check-in, rendez-vous (report, limite de réservations, fichier agenda), formule repas validée
                #    par Annick, notifications au client, PDF, visio, factures, menus, cuisine
                #  - 11 tests de la visio Daily, 5 du push (vecteur officiel RFC 8291), 7 des PDF,
                #    5 des règles métier (jours de livraison, quantités de la liste de courses),
                #    6 de l'assistant IA (sans appel réel à Google : réponses simulées)
```

`npm test` refuse de démarrer si `TEST_DATABASE_URL` est absent ou désigne la même base que
`DATABASE_URL`. Les suites unitaires se lancent aussi seules (`npm run test:video`, `test:push`, `test:pdf`),
et `BASE=http://localhost:3101 npm run test:api` relance les tests de bout en bout contre un serveur déjà démarré.

---

## 7. Cadre légal à respecter

- Toute l'application parle de **nutrition et d'hygiène de vie**, jamais de diagnostic ni de prescription. Le titre affiché est « Nutritionniste » (modifiable dans Paramètres → Cabinet) : ne pas afficher « Dr » tant que l'inscription à l'Ordre n'est pas obtenue.
- Le consentement est recueilli à l'inscription (date enregistrée).
- Les pages **Mentions légales** (`/mentions-legales`), **Confidentialité** (`/confidentialite`) et **Conditions d'utilisation** (`/conditions`) reprennent les coordonnées de Paramètres → Cabinet. Compléter les mentions légales (NIF, STAT, hébergeur) et faire relire ces textes par un juriste malgache (loi n° 2014-038) avant l'ouverture au public.
- Droits des clients : Profil → « Télécharger mes données » (fichier JSON complet) et « Supprimer mon compte » (données de suivi effacées, factures conservées).
- Conservation des repas : les étiquettes indiquent « au congélateur dès réception » pour les repas prévus 3 jours ou plus après la livraison. Faire valider ces règles d'hygiène par Annick.

## 8. Pistes pour la V2

- Paiement automatique MVola / Orange Money (API marchands, après ouverture des comptes).
- Notifications WhatsApp ou SMS (en complément du push).
- Application Android (même API).
- Export PDF du plan alimentaire, programmes en ligne, ateliers.
