-- db/migrations/012_support_tickets.sql
-- Support Tickets: its own Support area (sidebar, Roles & Permissions tab) and the fields
-- the new ticket screens need.
--
--   support.view                 the Support area itself
--   support_ticket.view/create/edit/delete   (already there, moved from CRM to Support)
--
-- support_tickets already exists (legacy screen, never built). It is extended, not replaced,
-- so tickets already in it keep working. Legacy columns reused by the new form:
--   general_description = description, telephone = phone, batch_frame_no = serial no,
--   link_to_so = order no, assign_person_id / assign_person = assigned user.
-- Ticket numbers come from the support_ticket number series (Setup > Sequences), default ST-0001.
-- Nothing is deleted. Safe to run more than once.

BEGIN;

/* ----------------------------------------------------------------
   Permissions: Support area with Tickets under it
---------------------------------------------------------------- */

INSERT INTO ref_modules (name, display_name, parent_module, is_sequence_required)
VALUES ('support', 'Support', NULL, false)
ON CONFLICT (name) DO NOTHING;

INSERT INTO ref_modules (name, display_name, parent_module, default_prefix, is_sequence_required)
VALUES ('support_ticket', 'Support Tickets', 'support', 'ST-', true)
ON CONFLICT (name) DO UPDATE
SET parent_module = 'support', display_name = 'Support Tickets', default_prefix = 'ST-';

INSERT INTO auth_permissions (module, action, code, display_name)
SELECT p.module, p.action::auth_permission_action_enum, p.module || '.' || p.action,
       m.display_name || ' ' || initcap(p.action)
FROM (VALUES
  ('support', 'view'),
  ('support_ticket', 'view'), ('support_ticket', 'create'),
  ('support_ticket', 'edit'), ('support_ticket', 'delete')
) AS p(module, action)
JOIN ref_modules m ON m.name = p.module
ON CONFLICT (module, action) DO UPDATE SET display_name = EXCLUDED.display_name;

-- Number series still on the old untouched default ('ST' gave ST0001) now give ST-0001.
-- A prefix a company changed itself is left alone.
UPDATE sequences
SET prefix = 'ST-', display_name = 'Support Tickets'
WHERE module = 'support_ticket' AND prefix = 'ST' AND suffix IS NULL;

/* ----------------------------------------------------------------
   Ticket fields
---------------------------------------------------------------- */

ALTER TABLE support_tickets
  ADD COLUMN IF NOT EXISTS subject varchar(255),
  ADD COLUMN IF NOT EXISTS ticket_type varchar(20) NOT NULL DEFAULT 'General',
  ADD COLUMN IF NOT EXISTS category varchar(60),
  ADD COLUMN IF NOT EXISTS priority varchar(10) NOT NULL DEFAULT 'Medium',
  ADD COLUMN IF NOT EXISTS department varchar(60),
  ADD COLUMN IF NOT EXISTS source varchar(30) NOT NULL DEFAULT 'Manual',
  ADD COLUMN IF NOT EXISTS product_name varchar(255),
  ADD COLUMN IF NOT EXISTS next_action varchar(255),
  ADD COLUMN IF NOT EXISTS due_date date;

UPDATE support_tickets
SET subject = COALESCE(NULLIF(btrim(left(general_description, 255)), ''), 'Ticket ' || ticket_no)
WHERE subject IS NULL OR btrim(subject) = '';

ALTER TABLE support_tickets
  ALTER COLUMN subject SET NOT NULL,
  -- A ticket from an email may not match a customer yet.
  ALTER COLUMN customer_no DROP NOT NULL;

ALTER TABLE support_tickets DROP CONSTRAINT IF EXISTS support_tickets_status_check;
ALTER TABLE support_tickets
  ADD CONSTRAINT support_tickets_status_check CHECK (status IN (
    'Open', 'In Progress', 'Awaiting Parts', 'Waiting', 'Waiting Return', 'Repair', 'Resolved', 'Closed'
  ));

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'support_tickets_subject_check') THEN
    ALTER TABLE support_tickets
      ADD CONSTRAINT support_tickets_subject_check CHECK (btrim(subject) <> '');
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'support_tickets_type_check') THEN
    ALTER TABLE support_tickets
      ADD CONSTRAINT support_tickets_type_check CHECK (ticket_type IN ('Warranty', 'Service', 'General'));
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'support_tickets_priority_check') THEN
    ALTER TABLE support_tickets
      ADD CONSTRAINT support_tickets_priority_check CHECK (priority IN ('Low', 'Medium', 'High'));
  END IF;

  -- Assigned to = a user. Only linked when every existing value already is one.
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'support_tickets_assignee_fk') THEN
    IF EXISTS (
      SELECT 1 FROM support_tickets t
      WHERE t.assign_person_id IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM users u WHERE u.id = t.assign_person_id)
    ) THEN
      RAISE NOTICE 'support_tickets.assign_person_id has values that are not users, left unlinked';
    ELSE
      ALTER TABLE support_tickets
        ADD CONSTRAINT support_tickets_assignee_fk
        FOREIGN KEY (assign_person_id) REFERENCES users(id) ON DELETE SET NULL;
    END IF;
  END IF;
END $$;

-- Product and order come from the system: links to items and sales orders.
-- product_name / link_to_so keep the name and number as they were when picked.
ALTER TABLE support_tickets
  ADD COLUMN IF NOT EXISTS item_id uuid,
  ADD COLUMN IF NOT EXISTS sales_order_id uuid;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'support_tickets_item_fk') THEN
    ALTER TABLE support_tickets
      ADD CONSTRAINT support_tickets_item_fk
      FOREIGN KEY (item_id) REFERENCES items(id) ON DELETE SET NULL;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'support_tickets_sales_order_fk') THEN
    ALTER TABLE support_tickets
      ADD CONSTRAINT support_tickets_sales_order_fk
      FOREIGN KEY (sales_order_id) REFERENCES sales_orders(id) ON DELETE SET NULL;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_support_tickets_assignee ON support_tickets (company_id, assign_person_id);
CREATE INDEX IF NOT EXISTS idx_support_tickets_type ON support_tickets (company_id, ticket_type);

COMMIT;
