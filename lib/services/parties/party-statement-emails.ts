// lib/services/parties/party-statement-emails.ts
//
// Adds the notification recipient columns (up to 5 emails, used for
// E-Invoice, E-Reminder and E-Statement) to `parties` the first time a party
// is saved (once per server process), so saving works even if
// scripts/sql/2026-12-03_party_e_statement_emails.sql has not been run.

import { pool } from "@/lib/db";

let ready: Promise<void> | null = null;

export function ensurePartyStatementEmailColumns(): Promise<void> {
  if (!ready) {
    ready = pool
      .query(
        `
        ALTER TABLE public.parties
          ADD COLUMN IF NOT EXISTS e_statement_email_1 varchar(255),
          ADD COLUMN IF NOT EXISTS e_statement_email_2 varchar(255),
          ADD COLUMN IF NOT EXISTS e_statement_email_3 varchar(255),
          ADD COLUMN IF NOT EXISTS e_statement_email_4 varchar(255),
          ADD COLUMN IF NOT EXISTS e_statement_email_5 varchar(255)
        `,
      )
      .then(() => undefined)
      .catch((error) => {
        ready = null;
        throw error;
      });
  }
  return ready;
}
