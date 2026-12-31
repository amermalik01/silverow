BEGIN;

-- Notifications are self-service: every signed-in person reads their own.
-- The module row keeps the bell discoverable in setup screens that list modules.
INSERT INTO ref_modules (name, display_name, parent_module, default_prefix, is_sequence_required)
VALUES ('notifications', 'Notifications', NULL, 'NTF', false)
ON CONFLICT (name) DO NOTHING;

-- One row per recipient per event. Denormalised on purpose: a notification is a
-- point-in-time message, so it keeps its own title/body even if the source record changes.
CREATE TABLE IF NOT EXISTS notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  employee_id uuid REFERENCES employees(id) ON DELETE SET NULL,
  event_type varchar(60) NOT NULL,
  category varchar(30) NOT NULL DEFAULT 'general',
  title varchar(200) NOT NULL,
  body text,
  url text,
  entity_type varchar(60),
  entity_id uuid,
  actor_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  actor_name varchar(150),
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  read_at timestamptz,
  push_state varchar(20) NOT NULL DEFAULT 'pending',
  pushed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT notifications_push_state_check
    CHECK (push_state IN ('pending', 'sent', 'skipped', 'failed')),
  CONSTRAINT notifications_category_check
    CHECK (category IN ('general', 'approval', 'hr', 'sales', 'purchase', 'inventory', 'finance', 'support', 'system'))
);

-- The bell's two queries: newest first for one user, and the unread count.
CREATE INDEX IF NOT EXISTS notifications_user_created_idx
  ON notifications (company_id, user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS notifications_user_unread_idx
  ON notifications (company_id, user_id, created_at DESC)
  WHERE read_at IS NULL;

CREATE INDEX IF NOT EXISTS notifications_entity_idx
  ON notifications (company_id, entity_type, entity_id);

-- FCM registration tokens. A person may have several (laptop, phone, second browser),
-- and a token belongs to a device+user pair, so it is unique on its own.
CREATE TABLE IF NOT EXISTS notification_devices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token text NOT NULL,
  platform varchar(20) NOT NULL DEFAULT 'web',
  user_agent text,
  enabled boolean NOT NULL DEFAULT true,
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT notification_devices_token_key UNIQUE (token),
  CONSTRAINT notification_devices_platform_check
    CHECK (platform IN ('web', 'android', 'ios'))
);

CREATE INDEX IF NOT EXISTS notification_devices_user_idx
  ON notification_devices (company_id, user_id)
  WHERE enabled;

-- Per-user mute switches, keyed by category. A missing row means "send it".
CREATE TABLE IF NOT EXISTS notification_preferences (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category varchar(30) NOT NULL,
  in_app boolean NOT NULL DEFAULT true,
  push boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT notification_preferences_user_category_key UNIQUE (user_id, category)
);

COMMIT;
