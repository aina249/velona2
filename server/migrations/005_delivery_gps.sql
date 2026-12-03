-- Point GPS exact de livraison, choisi par le client et affiché au livreur sur une carte Google Maps.
ALTER TABLE meal_subscriptions ADD COLUMN delivery_lat double precision;
ALTER TABLE meal_subscriptions ADD COLUMN delivery_lng double precision;
ALTER TABLE meal_orders ADD COLUMN delivery_lat double precision;
ALTER TABLE meal_orders ADD COLUMN delivery_lng double precision;
