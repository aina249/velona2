-- 1. Fiches conseils : courts articles rédigés par Annick, lus par les clients dans leur espace.
--    Le texte est stocké brut (paragraphes séparés par une ligne vide) : aucun HTML, donc aucun risque d'injection.
CREATE TABLE tips (
  id           serial PRIMARY KEY,
  title        text NOT NULL,
  summary      text,
  body         text NOT NULL,
  category     text NOT NULL DEFAULT 'alimentation' CHECK (category IN ('alimentation', 'hydratation', 'habitudes', 'recettes', 'sante')),
  published    boolean NOT NULL DEFAULT false,
  published_at timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX tips_published_idx ON tips (published, published_at DESC);

-- Fiches de départ en BROUILLON : à relire et adapter par Annick avant publication.
INSERT INTO tips (title, summary, body, category) VALUES
('L''assiette équilibrée, version malgache',
 'Une méthode simple pour composer chaque repas, sans peser ni compter.',
 'Imaginez votre assiette coupée en quatre.

La moitié : des légumes. Brèdes, carottes, haricots verts, chou, tomates… cuits ou crus, ils apportent fibres, vitamines et rassasient.

Un quart : le riz ou un autre féculent (manioc, patate douce, pâtes). Une portion de la taille de votre poing fermé suffit pour la plupart des repas.

Un quart : une source de protéines. Poisson, poulet, œufs, viande maigre ou légumineuses (tsaramaso, lojy, voanjobory).

Ajoutez un filet d''huile pour la cuisson, et de l''eau pour boire. Inutile d''être parfait à chaque repas : visez cet équilibre la plupart du temps.',
 'alimentation'),
('Bien s''hydrater au quotidien',
 'Boire régulièrement aide l''énergie, la digestion et la concentration.',
 'Buvez de l''eau tout au long de la journée, sans attendre d''avoir soif : un verre au réveil, un à chaque repas et entre les repas.

Le ranovola, l''eau et les tisanes sans sucre comptent dans votre hydratation.

Les sodas, les jus sucrés et les boissons énergisantes apportent beaucoup de sucre : réservez-les aux occasions.

Par forte chaleur ou après une activité physique, buvez davantage. En cas de traitement ou de maladie rénale ou cardiaque, demandez à votre médecin la quantité qui vous convient.',
 'hydratation'),
('Des collations qui calent vraiment',
 'Quoi manger entre les repas pour éviter les fringales de fin de journée.',
 'Une collation n''est pas obligatoire. Elle est utile si le repas suivant est loin ou si la faim vous fait craquer en fin de journée.

Quelques idées simples : un fruit de saison (banane, mangue, orange, letchis), une petite poignée d''arachides non salées, un yaourt nature, un œuf dur, ou un morceau de pain avec un peu de beurre d''arachide.

Évitez les biscuits, les mofo gasy très sucrés et les boissons sucrées comme collation quotidienne : ils calent peu et donnent faim plus vite.

Prenez le temps de manger assis, sans écran : vous serez rassasié plus vite.',
 'habitudes');

-- 2. Liste d'attente : le client est prévenu quand un créneau se libère.
CREATE TABLE waitlist (
  id          serial PRIMARY KEY,
  client_id   int NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind        text NOT NULL DEFAULT 'suivi' CHECK (kind IN ('bilan', 'suivi')),
  format      text CHECK (format IN ('cabinet', 'visio')),  -- NULL : peu importe
  note        text,                                           -- disponibilités, ex. « plutôt le matin »
  created_at  timestamptz NOT NULL DEFAULT now(),
  notified_at timestamptz                                     -- dernier créneau signalé
);
CREATE UNIQUE INDEX waitlist_client_uq ON waitlist (client_id);

-- 3. Notes des plats livrés (1 à 5), une par plat et par livraison.
CREATE TABLE meal_ratings (
  id         serial PRIMARY KEY,
  client_id  int NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  order_id   int NOT NULL REFERENCES meal_orders(id) ON DELETE CASCADE,
  meal_id    int NOT NULL REFERENCES meals(id) ON DELETE CASCADE,
  rating     int NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment    text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (order_id, meal_id)
);
CREATE INDEX meal_ratings_meal_idx ON meal_ratings (meal_id);
