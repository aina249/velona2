-- Report de rendez-vous : nombre de reports (limité côté client) et horaire précédent (historique, e-mails)
ALTER TABLE appointments ADD COLUMN reschedule_count int NOT NULL DEFAULT 0;
ALTER TABLE appointments ADD COLUMN rescheduled_from timestamptz;
