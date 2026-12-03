-- Parcours client : prospect → client actif → ancien client.
-- Le statut n'est pas stocké : il découle du programme (actif si un programme est en cours).
-- Annick peut aussi ouvrir l'accès sans programme (manual_access).

-- Confirmation de l'adresse e-mail (exigée avant la première réservation)
ALTER TABLE users ADD COLUMN email_verified_at timestamptz;
-- Comptes existants : considérés comme confirmés (aucun client actuel n'est bloqué)
UPDATE users SET email_verified_at = created_at;

CREATE TABLE email_verifications (
  token_hash text PRIMARY KEY,
  user_id    int NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX email_verifications_user_idx ON email_verifications (user_id);

-- Accès complet ouvert par Annick sans programme (cas particuliers)
ALTER TABLE client_profiles ADD COLUMN manual_access boolean NOT NULL DEFAULT false;
