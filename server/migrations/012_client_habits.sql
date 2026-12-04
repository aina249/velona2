-- Habitudes du client : 1 à 3 habitudes choisies par le client (suggérées par son test de vitalité),
-- cochées d'un toucher chaque jour. Le catalogue des habitudes est défini dans le code (routes/engagement.js).
CREATE TABLE client_habits (
  id          serial PRIMARY KEY,
  client_id   int NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code        text NOT NULL,
  active      boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (client_id, code)
);

CREATE TABLE habit_logs (
  habit_id    int NOT NULL REFERENCES client_habits(id) ON DELETE CASCADE,
  day         date NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (habit_id, day)
);
