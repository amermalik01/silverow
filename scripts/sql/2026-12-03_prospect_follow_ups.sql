-- =============================================================================
-- Prospect follow-up history
--   One row is written every time a follow-up is scheduled / updated from the
--   Follow-up tab, so users can see who changed it, when, and the notes.
--   The latest row's notes are shown as the current follow-up notes.
-- Safe to re-run (IF NOT EXISTS guarded). The app also creates this table
-- automatically on first use if the script has not been run.
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.prospect_follow_ups (
    id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    company_id         uuid NOT NULL,
    prospect_id        uuid NOT NULL REFERENCES public.prospects(id) ON DELETE CASCADE,
    last_contacted_at  date,
    next_follow_up_at  date,
    reminder_enabled   boolean NOT NULL DEFAULT false,
    notes              text,
    created_by         uuid,
    created_by_name    varchar(150),
    created_at         timestamp without time zone NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS prospect_follow_ups_prospect_idx
    ON public.prospect_follow_ups (company_id, prospect_id, created_at DESC);
