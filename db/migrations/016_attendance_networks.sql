-- db/migrations/016_attendance_networks.sql
-- 1. Approved networks for checking in and out: a list of { "name": "UK Office", "address": "203.0.113.10" }
--    (one address or a range such as 203.0.113.0/24). An empty list means people can check in from anywhere,
--    so nothing changes until HR adds one in Attendance → Settings.
-- 2. The IP address people clocked in and out from. Empty for days HR recorded, and for earlier days.
-- Safe to run more than once.

BEGIN;

ALTER TABLE hr_attendance_settings
  ADD COLUMN IF NOT EXISTS approved_networks jsonb NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE hr_attendance
  ADD COLUMN IF NOT EXISTS check_in_ip varchar(45),
  ADD COLUMN IF NOT EXISTS check_out_ip varchar(45);

COMMIT;
