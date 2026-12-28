-- db/migrations/004_hr_leave.sql
-- Leave management: tightens hr_leave_types / hr_leave_requests, adds per-company
-- working hours (hr_leave_settings) for half-day and short (hourly) leave, lets a
-- request count chosen days off (e.g. weekends) as leave (counted_off_days), drops
-- the unused legacy hr_leaves table and seeds starter leave types.
-- Safe to run more than once.

BEGIN;

/* ----------------------------------------------------------------
   Legacy table (superseded by hr_leave_requests), dropped only while empty
---------------------------------------------------------------- */

DO $$
BEGIN
  IF to_regclass('public.hr_leaves') IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM hr_leaves) THEN
      DROP TABLE hr_leaves;
    ELSE
      RAISE NOTICE 'hr_leaves has data, left in place';
    END IF;
  END IF;
END $$;

/* ----------------------------------------------------------------
   Leave types
---------------------------------------------------------------- */

UPDATE hr_leave_types SET days_allowed = 0 WHERE days_allowed IS NULL;
UPDATE hr_leave_types SET is_paid = true WHERE is_paid IS NULL;
UPDATE hr_leave_types SET status = 'active' WHERE status IS NULL OR status NOT IN ('active', 'inactive');
UPDATE hr_leave_types
SET code = left(upper(regexp_replace(name, '[^A-Za-z0-9]+', '_', 'g')), 20)
WHERE code IS NULL OR btrim(code) = '';

ALTER TABLE hr_leave_types
  ALTER COLUMN code SET NOT NULL,
  ALTER COLUMN days_allowed SET NOT NULL,
  ALTER COLUMN is_paid SET NOT NULL,
  ALTER COLUMN status SET NOT NULL,
  ALTER COLUMN created_at TYPE timestamptz,
  ALTER COLUMN created_at SET DEFAULT now(),
  ALTER COLUMN created_at SET NOT NULL,
  ADD COLUMN IF NOT EXISTS color varchar(20) NOT NULL DEFAULT 'emerald',
  ADD COLUMN IF NOT EXISTS description text,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'hr_leave_types_company_fk') THEN
    ALTER TABLE hr_leave_types
      ADD CONSTRAINT hr_leave_types_company_fk
      FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'hr_leave_types_status_check') THEN
    ALTER TABLE hr_leave_types
      ADD CONSTRAINT hr_leave_types_status_check CHECK (status IN ('active', 'inactive'));
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'hr_leave_types_days_check') THEN
    ALTER TABLE hr_leave_types
      ADD CONSTRAINT hr_leave_types_days_check CHECK (days_allowed BETWEEN 0 AND 366);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'hr_leave_types_color_check') THEN
    ALTER TABLE hr_leave_types
      ADD CONSTRAINT hr_leave_types_color_check
      CHECK (color IN ('emerald', 'sky', 'amber', 'rose', 'violet', 'teal', 'orange', 'slate'));
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS hr_leave_types_company_name_key
  ON hr_leave_types (company_id, lower(name));

CREATE UNIQUE INDEX IF NOT EXISTS hr_leave_types_company_code_key
  ON hr_leave_types (company_id, upper(code));

/* ----------------------------------------------------------------
   Leave requests
---------------------------------------------------------------- */

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'hr_leave_requests' AND column_name = 'approved_by'
  ) THEN
    ALTER TABLE hr_leave_requests RENAME COLUMN approved_by TO decided_by;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'hr_leave_requests' AND column_name = 'approved_at'
  ) THEN
    ALTER TABLE hr_leave_requests RENAME COLUMN approved_at TO decided_at;
  END IF;
END $$;

UPDATE hr_leave_requests SET status = 'pending' WHERE status IS NULL;
UPDATE hr_leave_requests SET total_days = (end_date - start_date) + 1 WHERE total_days IS NULL;
UPDATE hr_leave_requests SET leave_no = get_next_sequence(company_id, 'hr_leave') WHERE leave_no IS NULL;

ALTER TABLE hr_leave_requests
  ALTER COLUMN leave_no SET NOT NULL,
  ALTER COLUMN total_days TYPE numeric(6, 2),
  ALTER COLUMN total_days SET NOT NULL,
  ALTER COLUMN status SET NOT NULL,
  ALTER COLUMN decided_at TYPE timestamptz,
  ALTER COLUMN created_at TYPE timestamptz,
  ALTER COLUMN created_at SET DEFAULT now(),
  ALTER COLUMN created_at SET NOT NULL,
  ADD COLUMN IF NOT EXISTS duration_type varchar(20) NOT NULL DEFAULT 'full',
  ADD COLUMN IF NOT EXISTS start_time time,
  ADD COLUMN IF NOT EXISTS end_time time,
  ADD COLUMN IF NOT EXISTS counted_off_days date[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS decision_note text,
  ADD COLUMN IF NOT EXISTS created_by uuid,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'hr_leave_requests' AND column_name = 'half_day'
  ) THEN
    UPDATE hr_leave_requests SET duration_type = 'first_half' WHERE half_day;
    ALTER TABLE hr_leave_requests DROP CONSTRAINT IF EXISTS hr_leave_requests_half_day_check;
    ALTER TABLE hr_leave_requests DROP COLUMN half_day;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'hr_leave_requests_company_fk') THEN
    ALTER TABLE hr_leave_requests
      ADD CONSTRAINT hr_leave_requests_company_fk
      FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'hr_leave_requests_employee_fk') THEN
    ALTER TABLE hr_leave_requests
      ADD CONSTRAINT hr_leave_requests_employee_fk
      FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'hr_leave_requests_type_fk') THEN
    ALTER TABLE hr_leave_requests
      ADD CONSTRAINT hr_leave_requests_type_fk
      FOREIGN KEY (leave_type_id) REFERENCES hr_leave_types(id) ON DELETE RESTRICT;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'hr_leave_requests_decided_by_fk') THEN
    ALTER TABLE hr_leave_requests
      ADD CONSTRAINT hr_leave_requests_decided_by_fk
      FOREIGN KEY (decided_by) REFERENCES users(id) ON DELETE SET NULL;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'hr_leave_requests_created_by_fk') THEN
    ALTER TABLE hr_leave_requests
      ADD CONSTRAINT hr_leave_requests_created_by_fk
      FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'hr_leave_requests_status_check') THEN
    ALTER TABLE hr_leave_requests
      ADD CONSTRAINT hr_leave_requests_status_check
      CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled'));
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'hr_leave_requests_dates_check') THEN
    ALTER TABLE hr_leave_requests
      ADD CONSTRAINT hr_leave_requests_dates_check CHECK (end_date >= start_date);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'hr_leave_requests_days_check') THEN
    ALTER TABLE hr_leave_requests
      ADD CONSTRAINT hr_leave_requests_days_check CHECK (total_days > 0);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'hr_leave_requests_duration_check') THEN
    ALTER TABLE hr_leave_requests
      ADD CONSTRAINT hr_leave_requests_duration_check
      CHECK (duration_type IN ('full', 'first_half', 'second_half', 'hours'));
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'hr_leave_requests_part_day_check') THEN
    ALTER TABLE hr_leave_requests
      ADD CONSTRAINT hr_leave_requests_part_day_check
      CHECK (duration_type = 'full' OR start_date = end_date);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'hr_leave_requests_off_days_check') THEN
    ALTER TABLE hr_leave_requests
      ADD CONSTRAINT hr_leave_requests_off_days_check
      CHECK (duration_type = 'full' OR cardinality(counted_off_days) = 0);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'hr_leave_requests_times_check') THEN
    ALTER TABLE hr_leave_requests
      ADD CONSTRAINT hr_leave_requests_times_check
      CHECK (
        (duration_type = 'hours' AND start_time IS NOT NULL AND end_time IS NOT NULL AND end_time > start_time)
        OR (duration_type <> 'hours' AND start_time IS NULL AND end_time IS NULL)
      );
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS hr_leave_requests_company_no_key
  ON hr_leave_requests (company_id, leave_no);

CREATE INDEX IF NOT EXISTS hr_leave_requests_employee_dates_idx
  ON hr_leave_requests (company_id, employee_id, start_date);

CREATE INDEX IF NOT EXISTS hr_leave_requests_status_dates_idx
  ON hr_leave_requests (company_id, status, start_date);

/* ----------------------------------------------------------------
   Working hours per company (half days split the day in the middle,
   short leave is booked in hours inside these times).
   working_days uses ISO weekdays: 1 = Monday ... 7 = Sunday.
---------------------------------------------------------------- */

CREATE TABLE IF NOT EXISTS hr_leave_settings (
  company_id uuid PRIMARY KEY REFERENCES companies(id) ON DELETE CASCADE,
  work_start time NOT NULL DEFAULT '09:00',
  work_end time NOT NULL DEFAULT '17:00',
  working_days smallint[] NOT NULL DEFAULT '{1,2,3,4,5}',
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT hr_leave_settings_hours_check CHECK (work_end > work_start),
  CONSTRAINT hr_leave_settings_days_check
    CHECK (cardinality(working_days) > 0 AND working_days <@ '{1,2,3,4,5,6,7}'::smallint[])
);

INSERT INTO hr_leave_settings (company_id)
SELECT id FROM companies
ON CONFLICT (company_id) DO NOTHING;

/* ----------------------------------------------------------------
   Starter leave types for every company
---------------------------------------------------------------- */

INSERT INTO hr_leave_types (company_id, code, name, days_allowed, is_paid, status, color, description)
SELECT c.id, t.code, t.name, t.days_allowed, t.is_paid, 'active', t.color, t.description
FROM companies c
CROSS JOIN (VALUES
  ('ANNUAL', 'Annual Leave', 28, true, 'emerald',
   'Paid holiday. Uses each employee''s holiday entitlement when it is set on their HR record.'),
  ('SICK', 'Sick Leave', 10, true, 'rose', 'Time off because of illness or injury.'),
  ('COMPASSIONATE', 'Compassionate Leave', 5, true, 'violet', 'Bereavement or a serious family emergency.'),
  ('UNPAID', 'Unpaid Leave', 0, false, 'slate', 'Time off without pay. No yearly limit.')
) AS t(code, name, days_allowed, is_paid, color, description)
WHERE NOT EXISTS (
  SELECT 1 FROM hr_leave_types x
  WHERE x.company_id = c.id
    AND (lower(x.name) = lower(t.name) OR upper(x.code) = t.code)
);

COMMIT;
