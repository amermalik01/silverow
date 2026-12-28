-- db/migrations/006_hr_attendance_requests.sql
-- Attendance change requests: anyone can ask HR to fix a day on their own attendance
-- (forgot to check in or out, wrong time, came in but shown absent). HR approves or
-- rejects in Attendance; approving writes the change to hr_attendance.
-- Nothing is deleted: a request someone takes back is kept as cancelled.
-- Safe to run more than once.

BEGIN;

/* Numbering: ATR0001, … (no permissions of its own, so it stays out of the role matrix). */
INSERT INTO ref_modules (name, display_name, parent_module, default_prefix)
VALUES ('hr_attendance_request', 'HR Attendance Change Request', 'hr_attendance', 'ATR')
ON CONFLICT (name) DO NOTHING;

CREATE TABLE IF NOT EXISTS hr_attendance_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  request_no varchar(50) NOT NULL,
  employee_id uuid NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  attendance_date date NOT NULL,

  -- What the person says happened.
  requested_status varchar(20) NOT NULL,
  requested_check_in time NOT NULL,
  requested_check_out time,

  -- What the day showed when they asked (null status = nothing recorded).
  original_status varchar(20),
  original_check_in time,
  original_check_out time,

  reason text NOT NULL,
  status varchar(20) NOT NULL DEFAULT 'pending',
  attendance_id uuid REFERENCES hr_attendance(id) ON DELETE SET NULL,
  decided_by uuid REFERENCES users(id) ON DELETE SET NULL,
  decided_at timestamptz,
  decision_note text,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT hr_attendance_requests_no_key UNIQUE (company_id, request_no),
  CONSTRAINT hr_attendance_requests_status_check
    CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled')),
  CONSTRAINT hr_attendance_requests_requested_status_check
    CHECK (requested_status IN ('present', 'half_day')),
  CONSTRAINT hr_attendance_requests_times_check
    CHECK (requested_check_out IS NULL OR requested_check_out > requested_check_in),
  CONSTRAINT hr_attendance_requests_reason_check CHECK (btrim(reason) <> '')
);

-- One open request per person per day.
CREATE UNIQUE INDEX IF NOT EXISTS hr_attendance_requests_pending_uq
  ON hr_attendance_requests (company_id, employee_id, attendance_date)
  WHERE status = 'pending';

CREATE INDEX IF NOT EXISTS hr_attendance_requests_company_status_idx
  ON hr_attendance_requests (company_id, status, attendance_date);

COMMIT;
