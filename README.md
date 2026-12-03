# Vélona — plateforme web (V1)

Application web installable (PWA) pour Vélona, nutrition & hygiène de vie à Antananarivo.
Trois espaces dans une seule application :

| Espace | Adresse | Pour qui |
|---|---|---|
| **Espace client** | `/app` | Les clients : test de vitalité, inscription, rendez-vous, check-in hebdomadaire, courbes, menus, repas livrés, messagerie, factures, fiche de renseignements |
| **Cockpit** | `/cockpit` | Annick : tableau de bord, alertes, dossiers clients, fiche de consultation, programmes, menus, agenda, check-ins, messagerie, facturation, prospects, paramètres |
| **Cuisine** | `/cuisine` | Équipe cuisine et livraison : production du jour, liste de courses, étiquettes, feuille de route |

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

Placez l'application derrière **Caddy** (certificat automatique, voir `Caddyfile.example`) ou Nginx. Mettez `COOKIE_SECURE=true` dans `.env`. L'installation sur téléphone et le mode hors ligne exigent HTTPS.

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
3. **Paramètres → Livraison & agenda** : jours de livraison, quartiers desservis, durée des créneaux, délai pour qu'un client déplace ou annule un rendez-vous (12 h par défaut) et nombre de reports possibles en ligne (2 par défaut).
4. **Agenda → Mes horaires** : plages de consultation (les clients réservent dedans).
5. **Repas & menus** : vérifier et compléter les 16 plats de départ (ingrédients **par portion** : ils calculent la liste de courses).
6. **Paramètres → Équipe** : créer le compte de la personne en cuisine.

### Qui accède à quoi : prospect, client actif, ancien client

Créer un compte ne suffit pas pour utiliser tout l'espace client :

| Étape | Quand | Accès |
| --- | --- | --- |
| **Prospect** | compte créé, pas de programme | test, fiche, **un bilan à la fois** (après confirmation de l'e-mail), 5 messages par jour |
| **Client actif** | Annick a créé un programme en cours | tout : check-ins, menus, repas livrés, rendez-vous de suivi |
| **Ancien client** | programme terminé, pas de nouveau | historique en lecture, nouveau bilan possible |

Le statut se met à jour tout seul avec les programmes. Les règles sont appliquées
par le serveur (pas seulement par l'affichage) ; la cuisine ne prépare jamais de
repas pour un compte sans programme. Dans le dossier d'un client, Annick peut
**confirmer l'e-mail** à sa place ou **ouvrir l'accès** sans programme (cas
particulier) ; l'onglet **Clients → Comptes sans programme** les liste. Les comptes
jamais confirmés et sans aucune activité sont supprimés au bout de 6 mois.

⚠️ La confirmation de l'e-mail exige `SMTP_URL` : sans e-mails, les nouveaux
inscrits ne reçoivent pas le lien (Annick peut alors confirmer depuis le dossier).

### Le cycle d'un client

1. Il fait le **test de vitalité**, crée son compte, **confirme son e-mail** et **réserve son bilan**.
2. Pendant le bilan, Annick remplit la **consultation** (mesures, IMC et ratio calculés, bilan biologique, évaluation) puis crée le **programme** (30, 60 ou 90 jours, objectif chiffré) : la facture part automatiquement.
3. Annick compose ses **menus de la semaine** (onglet Menus du dossier, bouton « Copier la semaine précédente »).
4. Chaque semaine, le client fait son **check-in** ; Annick le consulte et répond, la réponse arrive dans sa messagerie.
5. S'il a une **formule repas**, la cuisine clique sur « Générer » : commandes, production, liste de courses, étiquettes (avec allergies) et feuille de route par quartier.
6. Le client paie par mobile money et touche **« J'ai payé »** avec la référence ; Annick **confirme** dans Facturation.

### Automatique

- Alertes du tableau de bord : client sans check-in depuis 10 jours, poids en hausse sur deux relevés, glycémie en hausse de plus de 10 %, paiement déclaré ou en retard, programme qui se termine (renouvellement).
- E-mails (si `SMTP_URL` est renseigné) : bienvenue, confirmation et rappel de rendez-vous la veille, rappel de check-in hebdomadaire, nouvelle facture, nouveau message, lien « mot de passe oublié » (valable 30 min, usage unique) et confirmation de changement. Historique dans Paramètres → E-mails.
- Réponse automatique à chaque premier message de la journée, rappelant de consulter un médecin en cas de symptôme.

---

## 5. Données de démonstration

```bash
npm run seed:demo     # 5 clients FICTIFS (mot de passe : demo-velona-2026), à ne PAS lancer en production
```

## 6. Tests

```bash
cd server && npm start &      # sur une base de démonstration
npm test                      # 46 tests : sécurité, inscription, parcours prospect, mot de passe oublié, notifications push, messagerie temps réel, check-in, rendez-vous (report, fichier agenda), PDF, visio, factures, menus, cuisine
npm run test:video            # 11 tests unitaires de la visio Daily (sans réseau ni serveur)
npm run test:push             # 5 tests unitaires du push (dont le vecteur officiel RFC 8291)
npm run test:pdf              # 7 tests unitaires des PDF (structure du fichier, accents, mise en page)
```

---

## 7. Cadre légal à respecter

- Toute l'application parle de **nutrition et d'hygiène de vie**, jamais de diagnostic ni de prescription. Le titre affiché est « Nutritionniste » (modifiable dans Paramètres → Cabinet) : ne pas afficher « Dr » tant que l'inscription à l'Ordre n'est pas obtenue.
- Le consentement est recueilli à l'inscription (date enregistrée).
- Faire relire les conditions générales et la politique de confidentialité par un juriste malgache (loi n° 2014-038 sur la protection des données personnelles).
- Conservation des repas : les étiquettes indiquent « au congélateur dès réception » pour les repas prévus 3 jours ou plus après la livraison. Faire valider ces règles d'hygiène par Annick.

## 8. Pistes pour la V2

- Paiement automatique MVola / Orange Money (API marchands, après ouverture des comptes).
- Notifications WhatsApp ou SMS (en complément du push).
- Application Android (même API).
- Export PDF du plan alimentaire, programmes en ligne, ateliers.
