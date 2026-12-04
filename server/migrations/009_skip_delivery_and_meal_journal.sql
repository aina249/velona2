-- 1. Livraison sautée par le client (« saute ») : ni préparée, ni comptée dans les courses.
ALTER TABLE meal_orders DROP CONSTRAINT IF EXISTS meal_orders_status_check;
ALTER TABLE meal_orders ADD CONSTRAINT meal_orders_status_check
  CHECK (status IN ('a_preparer', 'pret', 'en_livraison', 'livre', 'incident', 'saute'));

-- 2. Journal des repas : le client photographie ou décrit ce qu'il mange, Annick commente.
CREATE TABLE meal_logs (
  id           serial PRIMARY KEY,
  client_id    int NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  eaten_on     date NOT NULL,
  slot         text NOT NULL CHECK (slot IN ('petit-dejeuner', 'dejeuner', 'diner', 'collation')),
  photo        text,
  note         text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  seen_at      timestamptz,          -- vu par Annick
  comment      text,                 -- réponse d'Annick, visible par le client
  commented_at timestamptz
);
CREATE INDEX meal_logs_client_idx ON meal_logs (client_id, eaten_on DESC, created_at DESC);
