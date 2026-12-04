-- Réussites du client : chaque badge obtenu est enregistré une fois (il reste acquis même si, plus tard,
-- la série s'arrête ou le poids remonte). Les critères sont calculés dans lib/achievements.js à partir des
-- données réelles (check-ins, journal, programme, rendez-vous, notes, habitudes).
-- seen_at : la célébration a été montrée au client (une seule fois).
CREATE TABLE client_achievements (
  client_id   int NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code        text NOT NULL,
  unlocked_at timestamptz NOT NULL DEFAULT now(),
  seen_at     timestamptz,
  shared_at   timestamptz,
  PRIMARY KEY (client_id, code)
);
