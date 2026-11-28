-- Visio intégrée (Daily) : salle privée créée à la première ouverture d'un rendez-vous en visio.
-- Aucun jeton n'est stocké : ils sont générés à chaque entrée dans la salle.
ALTER TABLE appointments ADD COLUMN video_room text;
ALTER TABLE appointments ADD COLUMN video_url text;
