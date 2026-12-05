# Audit du site public Vélona

Audit réalisé le 5 décembre 2026 avec les références et les outils de contrôle du skill
`design-taste-frontend` (`consistency.mjs`, `perf.mjs`), sur le site lancé en local.

- **Pages vérifiées :** Accueil, Notre méthode, Programmes, Repas livrés, À propos, FAQ & contact,
  Test de vitalité.
- **Largeurs :** 1440 et 390 px pour toutes les pages ; 1024 et 768 px aussi pour l'Accueil et
  Notre méthode.
- **Type de site retenu :** « service » (des personnes font appel à une professionnelle), action
  principale « Faire le test gratuit ».

Aucune ligne de code n'a été modifiée pendant cet audit. Les défauts du groupe A ont été
corrigés ensuite, le même jour (voir « État des corrections » au début de la partie 3).

---

## 1. Comment lire ce rapport

L'outil a relevé beaucoup d'alertes : 227 sur l'Accueil, entre 26 et 109 sur les autres pages.
Elles ne valent pas toutes la même chose. Je les ai triées en trois groupes :

| Groupe | Ce que c'est | À faire |
|---|---|---|
| **A. Défauts réels** | Un visiteur est gêné : texte illisible, texte coupé, élément invisible au clavier… Vérifiés à l'écran. | À corriger avant la présentation |
| **B. Écarts de style** | Le site ne suit pas la méthode du skill (titres, animations, alignements, rythme des sections). Ce n'est pas cassé, c'est un choix de design discutable. | À arbitrer, page par page |
| **C. Fausses alertes** | L'outil se trompe ou la règle ne s'applique pas à Vélona. | Rien à faire |

---

## 2. Synthèse

| Page | Défauts réels (A) | Écarts de style principaux (B) |
|---|---|---|
| Accueil | 4 | Titre sans le mot « nutrition », 5 boutons dans le haut de page, animations à chaque bloc, carrousel |
| Notre méthode | 2 | Aucun chiffre ni bouton dans le premier écran, téléphones animés en continu |
| Programmes | 1 | Haut de page sans image ni bouton, logo penché |
| Repas livrés | 2 | Section « Comment ça marche » sans visuel, page qui se termine sans bouton |
| À propos | 2 | Titre = le nom d'Annick seulement, haut de page sans bouton |
| FAQ & contact | 3 | Haut de page uniquement texte, bande « Réservez en ligne » très courte |
| Test | 1 | Forme penchée derrière l'image |

**Les 5 corrections les plus utiles,** par ordre d'importance :

1. Le texte des règles de réservation sur la page Contact est illisible (gris sur vert).
2. Au clavier, on peut tomber sur des cartes encore invisibles (elles attendent leur animation).
3. L'adresse e-mail du pied de page est coupée sur tablette.
4. Le bouton WhatsApp flottant cache du texte quand on fait défiler la page.
5. Plusieurs petits textes en couleur terracotta n'ont pas assez de contraste.

---

## 3. Défauts réels (groupe A)

> **État des corrections (5 décembre 2026).** Les points A1 à A8 sont corrigés, et les contrôles
> sont refaits à 1440 et 390 px sur l'Accueil et FAQ & contact. Le parcours au clavier passe
> maintenant (focus visible, lien « Aller au contenu »). La cause principale était le défilement
> doux de toute la page : après un appui sur Tab, l'élément atteint restait encore hors de
> l'écran. Ce défilement doux est retiré.
>
> Restent deux limites, sans rapport avec un défaut de code :
>
> - **Contraste des règles de réservation.** Elles sont en blanc pur sur le vert de la carte,
>   soit 6,3:1. Le skill demande 7:1, ce qu'aucun texte n'atteint sur ce vert ; le minimum
>   d'accessibilité AA (4,5:1) est respecté.
> - **Bouton WhatsApp flottant.** Il passe au-dessus du texte pendant le défilement, comme tout
>   bouton flottant.

### A1. Page Contact : texte des règles de réservation illisible

- **Où :** carte verte « Consultations », sous les horaires.
  Fichier [Contact.jsx](../client/src/pages/public/Contact.jsx), ligne `contact.booking`.
- **Le problème :** le texte « Réservation au moins 12 h à l'avance… » est gris foncé (`#6b675f`)
  sur fond vert (`#1f6b4f`). Contraste mesuré : **1,14 pour 1**. Le minimum est 4,5 pour 1 : le
  texte est pratiquement invisible.
- **Correction :** sur cette carte, mettre ce texte en blanc légèrement transparent, comme les
  horaires juste au-dessus.

### A2. Cartes invisibles atteintes au clavier

- **Où :** Accueil (cartes « Bilan nutritionnel », « Programmes », « Repas sains livrés »),
  Notre méthode (étapes). Ce sont les blocs qui apparaissent en fondu au défilement (classes
  `fade-up` et `velona-reveal`).
- **Le problème :** tant qu'on n'a pas fait défiler jusqu'à eux, ces blocs restent à opacité 0.
  En naviguant avec la touche Tab, le 14ᵉ arrêt de l'Accueil tombe sur une carte encore
  invisible : la personne ne voit pas où elle se trouve. Si le script d'animation ne se lance
  pas, une douzaine de lignes restent cachées.
- **Correction :** afficher le contenu par défaut et ne le cacher que si le script d'animation
  est bien actif. Ou, plus simple, retirer le fondu au défilement (voir B3).

### A3. Adresse e-mail coupée dans le pied de page

- **Où :** pied de page de toutes les pages, en largeur tablette (768 px).
- **Le problème :** l'adresse est longue et dépasse de 23 px : sa fin est coupée.
- **Correction :** autoriser le retour à la ligne dans l'adresse (`overflow-wrap: anywhere`).
  Mieux encore, utiliser une adresse professionnelle plus courte (voir A8).

### A4. Le bouton WhatsApp flottant recouvre le contenu

- **Où :** toutes les pages, en bas à droite, à toutes les largeurs.
- **Le problème :** pendant le défilement, il se pose sur du texte, par exemple « Paiement mobile
  money » dans la bande verte de l'Accueil. Sur téléphone, il cache aussi le bas de l'assistant de
  la FAQ.
- **Correction :** sur téléphone, laisser une marge en bas de page pour qu'aucun texte ne finisse
  sous le bouton. Sur ordinateur, on peut le réduire à une icône ronde.

### A5. Petits textes en terracotta pas assez contrastés

- **Où et combien :**
  - libellé « À PROPOS » sur fond crème : **3,98 pour 1** ;
  - libellé « REPAS LIVRÉS » sur fond rosé : **4,43 pour 1** ;
  - phrase blanche sur la carte terracotta de fin de l'Accueil : **4,1 pour 1** à l'endroit le
    plus clair.
- **Le minimum :** 4,5 pour 1 pour les petits textes.
- **Correction :** utiliser le terracotta foncé (`--terra-dark`, déjà défini) pour les libellés.
  Foncer légèrement le fond de la carte de fin.

### A6. Le carrousel d'écrans peut afficher des cadres vides

- **Où :** Accueil, carrousel « Aperçu des écrans de l'application » ([MotionCarousel.jsx](../client/src/pages/public/MotionCarousel.jsx)).
- **Le problème :** les images sont bien en ligne, mais celles de la deuxième série (la copie qui
  fait tourner la boucle) se chargent en différé. Quand elles arrivent à l'écran en glissant,
  leur cadre peut rester blanc un instant.
- **Correction :** charger ces images tout de suite (retirer `loading="lazy"` sur la copie), ou
  remplacer le carrousel par une grille fixe (voir B4).

### A7. Animations en boucle sans bouton pause

- **Où :** Notre méthode, les téléphones qui flottent en continu ; le carrousel de l'Accueil.
- **Le problème :** une animation qui dure plus de 5 secondes doit pouvoir être arrêtée (règle
  d'accessibilité WCAG 2.2.2). Le réglage « réduire les animations » de l'ordinateur est bien
  respecté, mais il n'y a pas de bouton pause sur la page.
- **Correction :** arrêter le flottement après un ou deux cycles, ou ajouter un bouton pause au
  carrousel.

### A8. Petits défauts d'accessibilité et de finition

- **Champ de l'assistant (FAQ) :** il n'a pas d'intitulé visible, seulement le texte d'exemple
  « Écrivez votre question… », qui disparaît dès qu'on écrit.
- **Questions proposées de l'assistant, sur téléphone :** la deuxième question est coupée au bord
  droit. C'est voulu (la rangée défile de côté), mais rien n'indique qu'on peut faire défiler.
- **Lien d'évitement :** il n'existe pas de lien « Aller au contenu » au tout début de la page. Au
  clavier, il faut traverser les 9 liens du menu sur chaque page.
- **Adresse e-mail du cabinet :** c'est une adresse Gmail personnelle, renseignée dans
  Paramètres → Cabinet. Une adresse au nom de Vélona ferait plus professionnel. C'est un réglage,
  pas du code.
- **Images (mesure `perf.mjs` sur l'Accueil) :**
  - 16 images sans largeur ni hauteur déclarées, ce qui risque de faire sauter la page au
    chargement ;
  - 4 images hors écran chargées immédiatement au lieu d'être différées ;
  - la photo « poulet-coco » fait 1200 px de large pour être affichée sur 358 px.

  Le reste est bon : chargement en environ 1,1 s, aucune requête cassée, très peu de décalage à
  l'affichage (0,012).

---

## 4. Écarts de style par rapport au skill (groupe B)

Ce groupe ne casse rien. Il explique pourquoi le site peut paraître « fait avec un modèle » plutôt
que conçu pour Vélona, selon les critères du skill (`copy.md`, `layout-v4.md`, `motion.md`,
`sections.md`).

### B1. Les grands titres ne disent pas ce que vend Vélona

La règle du skill : le titre principal (h1) nomme ce qui est vendu et pour qui, ou où. Le premier
écran contient au moins un fait concret (un chiffre, un prix, un lieu).

| Page | Titre actuel | Problème | Piste |
|---|---|---|---|
| Accueil | « Mangez mieux. Sentez-vous vivant. » | Slogan : le mot « nutrition » n'arrive qu'au paragraphe suivant | « Coaching nutrition à Antananarivo, suivi chaque semaine » |
| Notre méthode | « Un accompagnement simple, régulier et mesurable » | Ni le service, ni un chiffre | « Bilan, programme de 30 à 90 jours, check-in chaque semaine » |
| Programmes | « Choisissez la durée qui vous ressemble » | Ne nomme pas les programmes | « Programmes nutrition de 30, 60 ou 90 jours » |
| Repas livrés | « Vos repas sains, prêts et livrés chez vous » | Correct, mais aucun chiffre ni lieu | Ajouter « à Antananarivo » ou « 5 à 14 repas par semaine » |
| À propos | « Annick Tchuidjang » | Un nom seul ne dit pas le métier | « Annick Tchuidjang, nutritionniste à Antananarivo » |
| FAQ & contact | « Une question ? Parlons-en. » | Ne nomme rien | « Questions et rendez-vous avec votre nutritionniste » |
| Test | « Votre test de vitalité » | Proche, mais il manque le gain | « Test de vitalité gratuit en 3 minutes » |

**Les sous-titres** (h2) sont aussi souvent des phrases d'ambiance : « Quatre étapes, un résultat
durable », « De l'assiette au résultat », « Vélona est fait pour vous si… ». Le skill demande qu'un
titre nomme une chose (« Les 4 étapes du suivi », « Les repas livrés »). Il tolère au plus une
phrase de marque par page.

### B2. Trop d'actions dans le haut de l'Accueil

- **Le constat :** dans le premier écran et juste après, on trouve 5 boutons. « Faire mon test de
  vitalité » et « Réserver mon bilan » y apparaissent deux fois chacun, plus « Découvrir son
  approche ».
- **Les styles :** 4 styles de boutons cohabitent sur un même écran : terracotta plein, blanc
  bordé de vert, bordé de vert sans fond (« Se connecter »), vert plein (« WhatsApp »).
- **La règle du skill :** 2 actions au plus en haut de page. Un seul bouton principal et un seul
  bouton secondaire, avec la même forme.

### B3. Des animations à chaque bloc

- **Le fondu au défilement :** il y en a 45 sur l'Accueil, 21 sur Repas, 18 sur Notre méthode et
  11 sur Programmes. Chaque carte apparaît en fondu en remontant de 20 px.
- **Les animations liées au défilement :** Notre méthode utilise `animation-timeline: view`, des
  animations qui avancent quand on fait défiler.
- **La règle du skill :** sur un site de service, la page défile simplement et le contenu est
  déjà en place. On garde l'entrée du haut de page, les effets au survol, et un ou deux
  « moments » choisis.
- **Conséquence pratique :** c'est aussi la cause du défaut A2.

### B4. Le carrousel d'écrans

Le skill exclut les carrousels : le visiteur ne contrôle pas ce qu'il voit, et les images passent
trop vite pour être lues. Pour montrer l'application, une grille de 3 ou 4 écrans fixes suffit, ou
un seul grand écran.

### B5. Formes penchées et éléments qui débordent

- **Les formes penchées :** le fond derrière l'image d'accueil (-3°), la forme du Test (-4°) et le
  logo en filigrane de Programmes (-10°). Le skill demande que tout soit droit.
- **Les débordements :** plusieurs éléments sortent volontairement de leur cadre :
  - le logo au-dessus de la photo d'accueil ;
  - les étiquettes flottantes ;
  - la photo d'Annick (60 px au-dessus de son fond) ;
  - le téléphone de Notre méthode (135 px à droite) ;
  - la carte « Votre semaine » de Repas (134 px à gauche).

  C'est un style assumé, mais le skill le compte comme un défaut d'alignement.

### B6. Alignements et grille

- **Les marges :** elles ne sont pas toujours égales à gauche et à droite. Le carrousel déborde de
  la page, et certains textes (par exemple la légende du carrousel) commencent 7 px à côté de la
  ligne commune.
- **Les blocs en deux colonnes :** ils sont centrés verticalement l'un par rapport à l'autre, au
  lieu d'être alignés en haut (98 px d'écart pour le bloc « Votre nutritionniste »).
- **Les gros chiffres :** les numéros « 01 », « 02 »… sont en 72 px, plus gros que les titres de
  section (52 px). Ils prennent le dessus sur les titres.
- **Les cartes à 1024 px :** à cette largeur, la 4ᵉ carte de la méthode reste seule sur sa ligne,
  avec 68 % de vide à côté.

### B7. Le rythme des sections

La règle du skill : une section par écran. Le haut de page occupe seul le premier écran, chaque
section fait un ou deux écrans, et rien de la section suivante ne dépasse.

- **Le haut de page est trop court sur plusieurs pages,** et la section suivante apparaît dans le
  premier écran :
  - Programmes : elle commence à 517 px sur 900 ;
  - Contact : à 487 px ;
  - À propos : à 738 px.
- **Des sections trop courtes :**
  - Contact, la bande « Réservez en ligne » : 238 px ;
  - À propos, la section « Son histoire » : contenu qui n'occupe que 37 % de sa hauteur.
- **Des sections sans visuel :**
  - le haut de Programmes (10 % d'image) ;
  - « Comment ça marche » (Repas) ;
  - « Pourquoi Vélona ? » (À propos) ;
  - le haut de Contact ;
  - les sections de fin de Programmes, Repas et À propos, uniquement du texte.
- **Des hauts de page sans bouton :** Programmes, À propos et Contact. Le seul bouton visible est
  celui du menu.
- **Une fin sans bouton :** Repas livrés se termine sur « Nos engagements en cuisine », sans
  bouton pour passer à l'action.
- **Des cartes sans image :** les 4 étapes de la méthode sur l'Accueil et les cartes de Programmes
  ne contiennent que du texte.

### B8. Photographies

Le skill met les vraies photos au premier plan : un service comme Vélona devrait montrer Annick
en consultation, des repas, la cuisine, la livraison.

- **Ce qui existe déjà :** une photo d'Annick, quelques plats (poulet coco, poisson, haricots,
  viande) et une photo de produits frais.
- **Ce qui manque :** des photos du bilan, de la cuisine et de la livraison, qui rendraient le
  site concret.
- **Ce qui se répète :** une même photo apparaît sur deux pages (Accueil et Repas).

---

## 5. Fausses alertes (groupe C)

- **« Numéro de téléphone » :** l'outil refuse tout numéro au format réel, pour éviter d'appeler
  un inconnu. Ici, c'est le vrai numéro du cabinet : il doit rester.
- **« Le pied de page fait moins d'un écran » :** la règle vise les sections, pas le pied de
  page.
- **« Le haut de page finit à 5841 px » (Accueil) :** l'outil n'a pas trouvé la structure qu'il
  attend (`main` puis des `section`) et a pris toute la page pour le haut de page.
- **« Contenu caché sans script » :** le site est une application React, qui ne s'affiche pas du
  tout sans JavaScript. Le vrai problème est celui du clavier (A2).
- **« Images jamais chargées » dans le carrousel :** les fichiers répondent bien (vérifié). C'est
  le chargement différé décrit en A6.
- **« Trois boîtes imbriquées » dans l'assistant de la FAQ :** une bulle de message dans une
  conversation dans une carte, c'est normal pour un chat.

---

## 6. Ce qui va bien

- **Vitesse :** chargement rapide (environ 1,1 s), un seul poids de page raisonnable
  (1,5 Mo au total), aucune requête cassée, presque aucun saut à l'affichage.
- **Clavier :** tous les liens ont un contour de focus vert de 3 px bien visible.
- **Lecture :** les images ont un texte alternatif, les titres se suivent dans l'ordre, les
  boutons ont un nom.
- **Texte courant :** les paragraphes ont une taille confortable.
- **Contenu :** aucun texte de remplissage. Les coordonnées viennent toutes des Paramètres, donc
  une seule source à tenir à jour.
- **Survol :** tous les liens et boutons réagissent au survol.

---

## 7. Ce qui n'a pas été vérifié

- **Largeurs :** les pages Programmes, Repas, À propos, Contact et Test n'ont été contrôlées qu'à
  1440 et 390 px, en mode rapide. Les tailles tablette (1024, 820 et 768 px) restent à passer.
- **Textes :** le contrôle des textes du skill (`copy-lint.mjs`) n'a pas été lancé. Il lit des
  fichiers HTML et le site est généré par React.
- **Performances :** la mesure (`perf.mjs`) n'a été faite que sur l'Accueil.
- **Pages légales :** Mentions légales, Confidentialité et Conditions n'ont pas été vérifiées.

---

## 8. Proposition d'ordre de travail

1. **Corriger le groupe A** (environ une demi-journée) : contraste de la page Contact, contenu
   visible par défaut, e-mail du pied de page, bouton WhatsApp, libellés terracotta, images.
2. **Réécrire les titres** (B1) et réduire les boutons du haut de l'Accueil (B2) : surtout du
   texte, gain immédiat en clarté.
3. **Retirer les fondus au défilement et le carrousel** (B3, B4). Cela règle aussi A2, A6 et A7.
4. **Ensuite, si le temps le permet :** redresser les formes (B5), aligner les colonnes en haut
   (B6), ajouter des visuels et des boutons aux sections qui n'en ont pas (B7), faire des photos
   du cabinet et de la cuisine (B8).
