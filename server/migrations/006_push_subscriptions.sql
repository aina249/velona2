-- Notifications push : un abonnement par appareil (navigateur ou appli installée).
-- Les clés p256dh / auth sont publiques côté navigateur ; elles servent à chiffrer le contenu pour cet appareil.
CREATE TABLE push_subscriptions (
  id           serial PRIMARY KEY,
  user_id      int NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  endpoint     text NOT NULL UNIQUE,
  p256dh       text NOT NULL,
  auth         text NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz
);
CREATE INDEX push_subscriptions_user_idx ON push_subscriptions (user_id);

-- Rappel « votre visio commence » (envoyé une seule fois, quelques minutes avant)
ALTER TABLE appointments ADD COLUMN visio_push_sent boolean NOT NULL DEFAULT false;
