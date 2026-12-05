-- Photo de chaque plat de la bibliothèque (nom du fichier dans uploads/, comme les photos du journal).
-- Ce n'est pas une donnée de santé : client, cuisine et Annick peuvent la voir.
ALTER TABLE meals ADD COLUMN IF NOT EXISTS photo text;
