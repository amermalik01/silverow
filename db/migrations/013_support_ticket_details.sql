-- 013_support_ticket_details.sql
-- What the ticket page's tabs keep: communication, participants, follow-up,
-- parts & services used, warranty dates and claims, and an activity log for History.
-- Safe to run again.

BEGIN;

-- ── Ticket: follow-up, warranty dates, parts & service notes ──────────────────
ALTER TABLE support_tickets
  ADD COLUMN IF NOT EXISTS follow_up_date date,
  ADD COLUMN IF NOT EXISTS follow_up_reminder varchar(30),
  ADD COLUMN IF NOT EXISTS purchase_date date,
  ADD COLUMN IF NOT EXISTS warranty_until date,
  ADD COLUMN IF NOT EXISTS parts_notes text;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'support_tickets_reminder_check') THEN
    ALTER TABLE support_tickets
      ADD CONSTRAINT support_tickets_reminder_check CHECK (
        follow_up_reminder IS NULL
        OR follow_up_reminder IN ('None', 'On the day', '1 day before', '2 days before', '1 week before')
      );
  END IF;
END $$;

-- ── Communication: emails, replies, calls, notes, WhatsApp ────────────────────
CREATE TABLE IF NOT EXISTS support_ticket_communications (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id     uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  ticket_id      uuid NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
  channel        varchar(20) NOT NULL CHECK (channel IN ('Email', 'Note', 'Call', 'WhatsApp')),
  direction      varchar(20) NOT NULL CHECK (direction IN ('Inbound', 'Outbound', 'Internal')),
  subject        varchar(255),
  body           text NOT NULL CHECK (btrim(body) <> ''),
  contact_name   varchar(255),
  contact_address varchar(255),
  call_minutes   integer CHECK (call_minutes IS NULL OR call_minutes BETWEEN 0 AND 1440),
  occurred_at    timestamptz NOT NULL DEFAULT now(),
  created_by     uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at     timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_support_comms_ticket
  ON support_ticket_communications (company_id, ticket_id, occurred_at DESC);

-- ── Participants: people following a ticket (customer and owner come from the ticket) ──
CREATE TABLE IF NOT EXISTS support_ticket_participants (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id  uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  ticket_id   uuid NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role        varchar(20) NOT NULL DEFAULT 'Follower' CHECK (role IN ('Follower')),
  created_by  uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (ticket_id, user_id)
);

-- ── Parts used ────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS support_ticket_parts (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id   uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  ticket_id    uuid NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
  line_no      integer NOT NULL,
  item_id      uuid REFERENCES items(id) ON DELETE SET NULL,
  item_code    varchar(100) NOT NULL,
  description  varchar(255) NOT NULL,
  quantity     numeric(12, 2) NOT NULL CHECK (quantity > 0),
  unit_cost    numeric(14, 2) NOT NULL CHECK (unit_cost >= 0),
  allocation   varchar(30) NOT NULL CHECK (allocation IN ('Warranty', 'Customer Charge', 'Goodwill', 'Other')),
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_support_parts_ticket ON support_ticket_parts (company_id, ticket_id, line_no);

-- ── Services / labour ─────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS support_ticket_services (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id    uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  ticket_id     uuid NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
  line_no       integer NOT NULL,
  service_name  varchar(150) NOT NULL CHECK (btrim(service_name) <> ''),
  description   varchar(255),
  hours         numeric(8, 2) NOT NULL CHECK (hours > 0),
  rate          numeric(14, 2) NOT NULL CHECK (rate >= 0),
  allocation    varchar(30) NOT NULL CHECK (allocation IN ('Warranty', 'Customer Charge', 'Goodwill', 'Other')),
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_support_services_ticket ON support_ticket_services (company_id, ticket_id, line_no);

-- ── Warranty claims (to the supplier / manufacturer) ──────────────────────────
CREATE TABLE IF NOT EXISTS support_warranty_claims (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id      uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  ticket_id       uuid NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
  claim_no        varchar(50) NOT NULL,
  supplier_id     uuid REFERENCES parties(id) ON DELETE SET NULL,
  supplier_name   varchar(255) NOT NULL,
  claim_type      varchar(30) NOT NULL CHECK (claim_type IN ('Parts Replacement', 'Repair', 'Full Replacement', 'Refund')),
  status          varchar(20) NOT NULL DEFAULT 'Draft'
                  CHECK (status IN ('Draft', 'Submitted', 'Approved', 'Rejected', 'Credited')),
  amount          numeric(14, 2) NOT NULL DEFAULT 0 CHECK (amount >= 0),
  submitted_date  date,
  reference       varchar(100),
  notes           text,
  created_by      uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_by      uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, claim_no)
);

CREATE INDEX IF NOT EXISTS idx_support_claims_ticket ON support_warranty_claims (company_id, ticket_id);

-- ── Activity log for History (status changes stay in support_ticket_status_history) ──
CREATE TABLE IF NOT EXISTS support_ticket_events (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id  uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  ticket_id   uuid NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
  kind        varchar(20) NOT NULL CHECK (kind IN ('parts', 'warranty', 'edit', 'other')),
  title       varchar(150) NOT NULL,
  detail      text,
  created_by  uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_support_events_ticket ON support_ticket_events (company_id, ticket_id, created_at DESC);

-- ── Number series for warranty claims: WC-0001 ────────────────────────────────
INSERT INTO ref_modules (name, display_name, parent_module, default_prefix, is_sequence_required)
VALUES ('support_warranty_claim', 'Warranty Claims', 'support', 'WC-', true)
ON CONFLICT (name) DO NOTHING;

COMMIT;
