-- db/migrations/005_hr_attendance.sql
-- Attendance: rebuilds the unused hr_attendance scaffold (only while it is empty)
-- as one record per employee per day, with check-in / check-out, break, and the
-- worked / late / early-leave / overtime minutes worked out from the company's
-- working hours (hr_leave_settings). Adds hr_attendance_settings for the late
-- grace period, the company's time zone and self check-in.
-- Records are never deleted: undoing a mark "voids" the row (voided_at) and redo
-- brings it back, so the day stays one row per employee.
-- Safe to run more than once.

BEGIN;

/* ----------------------------------------------------------------
   Legacy scaffold (never used), replaced only while it has no rows
---------------------------------------------------------------- */

DO $$
BEGIN
  IF to_regclass('public.hr_attendance') IS NOT NULL
     AND EXISTS (
       SELECT 1 FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'hr_attendance' AND column_name = 'attendance_status'
     ) THEN
    IF EXISTS (SELECT 1 FROM hr_attendance) THEN
      RAISE EXCEPTION 'hr_attendance has data in the old layout; migrate it by hand first';
    END IF;

    DROP TABLE hr_attendance;
  END IF;
END $$;

/* ----------------------------------------------------------------
   Daily attendance records
---------------------------------------------------------------- */

CREATE TABLE IF NOT EXISTS hr_attendance (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  attendance_no varchar(50) NOT NULL,
  employee_id uuid NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  attendance_date date NOT NULL,
  status varchar(20) NOT NULL DEFAULT 'present',
  check_in time,
  check_out time,
  break_minutes integer NOT NULL DEFAULT 0,
  worked_minutes integer NOT NULL DEFAULT 0,
  late_minutes integer NOT NULL DEFAULT 0,
  early_leave_minutes integer NOT NULL DEFAULT 0,
  overtime_minutes integer NOT NULL DEFAULT 0,
  source varchar(20) NOT NULL DEFAULT 'manual',
  remarks text,
  voided_at timestamptz,
  voided_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT hr_attendance_no_key UNIQUE (company_id, attendance_no),
  CONSTRAINT hr_attendance_day_key UNIQUE (company_id, employee_id, attendance_date),
  CONSTRAINT hr_attendance_status_check
    CHECK (status IN ('present', 'half_day', 'absent', 'leave', 'holiday')),
  CONSTRAINT hr_attendance_source_check CHECK (source IN ('manual', 'self')),
  -- Only people who came in have clock times; check-out needs a check-in and comes after it.
  CONSTRAINT hr_attendance_times_check CHECK (
    (status IN ('present', 'half_day') AND (check_out IS NULL OR (check_in IS NOT NULL AND check_out > check_in)))
    OR (status IN ('absent', 'leave', 'holiday') AND check_in IS NULL AND check_out IS NULL)
  ),
  CONSTRAINT hr_attendance_minutes_check CHECK (
    break_minutes BETWEEN 0 AND 1440
    AND worked_minutes BETWEEN 0 AND 1440
    AND late_minutes BETWEEN 0 AND 1440
    AND early_leave_minutes BETWEEN 0 AND 1440
    AND overtime_minutes BETWEEN 0 AND 1440
  )
);

ALTER TABLE hr_attendance
  ADD COLUMN IF NOT EXISTS voided_at timestamptz,
  ADD COLUMN IF NOT EXISTS voided_by uuid REFERENCES users(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS hr_attendance_company_date_idx ON hr_attendance (company_id, attendance_date);
CREATE INDEX IF NOT EXISTS hr_attendance_employee_date_idx ON hr_attendance (employee_id, attendance_date);

/* ----------------------------------------------------------------
   Attendance settings (working hours themselves live in hr_leave_settings)
---------------------------------------------------------------- */

CREATE TABLE IF NOT EXISTS hr_attendance_settings (
  company_id uuid PRIMARY KEY REFERENCES companies(id) ON DELETE CASCADE,
  late_after_minutes smallint NOT NULL DEFAULT 15,
  time_zone varchar(64) NOT NULL DEFAULT 'UTC',
  allow_self_check_in boolean NOT NULL DEFAULT true,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT hr_attendance_settings_late_check CHECK (late_after_minutes BETWEEN 0 AND 240),
  CONSTRAINT hr_attendance_settings_tz_check CHECK (btrim(time_zone) <> '')
);

INSERT INTO hr_attendance_settings (company_id)
SELECT id FROM companies
ON CONFLICT (company_id) DO NOTHING;

COMMIT;
