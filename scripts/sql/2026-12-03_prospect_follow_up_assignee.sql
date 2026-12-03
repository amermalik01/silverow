-- =============================================================================
-- Prospect follow-ups: "Assigned To"
--   Lets a follow-up be handed to another employee. Each history row stores
--   the assignee at that point, so the history shows (re)assignments.
-- Safe to re-run. The app also adds these columns automatically on first use.
-- =============================================================================

ALTER TABLE public.prospect_follow_ups
    ADD COLUMN IF NOT EXISTS assigned_to uuid,
    ADD COLUMN IF NOT EXISTS assigned_to_name varchar(200);

CREATE INDEX IF NOT EXISTS prospect_follow_ups_assigned_idx
    ON public.prospect_follow_ups (company_id, assigned_to);
