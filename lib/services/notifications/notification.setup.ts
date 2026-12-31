// lib/services/notifications/notification.setup.ts
// Mirrors ensureApprovalSetup: keeps a fresh database usable before
// db/migrations/020_notifications.sql has been run by hand.

import { pool } from "@/lib/db";

let ready: Promise<void> | null = null;

async function run(): Promise<void> {
  await pool.query(`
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
    )
  `);

  await pool.query(`
    CREATE INDEX IF NOT EXISTS notifications_user_created_idx
      ON notifications (company_id, user_id, created_at DESC)
  `);

  await pool.query(`
    CREATE INDEX IF NOT EXISTS notifications_user_unread_idx
      ON notifications (company_id, user_id, created_at DESC)
      WHERE read_at IS NULL
  `);

  await pool.query(`
    CREATE INDEX IF NOT EXISTS notifications_entity_idx
      ON notifications (company_id, entity_type, entity_id)
  `);

  await pool.query(`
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
    )
  `);

  await pool.query(`
    CREATE INDEX IF NOT EXISTS notification_devices_user_idx
      ON notification_devices (company_id, user_id)
      WHERE enabled
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS notification_preferences (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
      user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      category varchar(30) NOT NULL,
      in_app boolean NOT NULL DEFAULT true,
      push boolean NOT NULL DEFAULT true,
      updated_at timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT notification_preferences_user_category_key UNIQUE (user_id, category)
    )
  `);

  try {
    await pool.query(`
      INSERT INTO ref_modules (name, display_name, parent_module, default_prefix, is_sequence_required)
      VALUES ('notifications', 'Notifications', NULL, 'NTF', false)
      ON CONFLICT (name) DO NOTHING
    `);
  } catch (err) {
    console.warn("[notifications] could not seed module:", err);
  }
}

export function ensureNotificationSetup(): Promise<void> {
  if (!ready) {
    ready = run().catch((err) => {
      ready = null;
      throw err;
    });
  }
  return ready;
}
