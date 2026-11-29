-- Mot de passe oublié : lien à usage unique envoyé par e-mail.
-- Seule l'empreinte SHA-256 du jeton est stockée : une fuite de la base ne permet pas de réinitialiser un compte.
CREATE TABLE password_resets (
  token_hash text PRIMARY KEY,
  user_id    int NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  used_at    timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX password_resets_user_idx ON password_resets (user_id);
CREATE INDEX password_resets_expiry_idx ON password_resets (expires_at);
