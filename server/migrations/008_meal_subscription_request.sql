-- Formule repas : le client fait une demande, Annick la valide avant toute livraison.
-- « demande » : choisie par le client, pas encore validée (aucune commande n'est générée).
ALTER TABLE meal_subscriptions DROP CONSTRAINT IF EXISTS meal_subscriptions_status_check;
ALTER TABLE meal_subscriptions ADD CONSTRAINT meal_subscriptions_status_check
  CHECK (status IN ('demande', 'actif', 'pause', 'arrete'));
