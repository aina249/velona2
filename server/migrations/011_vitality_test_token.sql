-- Test de vitalité : jeton secret remis au seul visiteur qui a passé le test.
-- Il est exigé pour y ajouter un contact ou le rattacher à un compte (le numéro du test ne suffit plus).
-- Seule son empreinte SHA-256 est stockée.
ALTER TABLE vitality_tests ADD COLUMN token_hash text;
