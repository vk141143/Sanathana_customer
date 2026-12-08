-- =============================================================================
-- GRATITUDE ENTRIES — DEDICATED TABLE
-- File: supabase/migrations/202612160001_gratitude_entries.sql
--
-- PURPOSE
-- =======
-- Creates public.gratitude_entries as the sole persistence store for the
-- Gratitude feature. Gratitude data is intentionally separated from
-- customer_sadhana_practice_sessions.
--
-- IDENTITY
-- ========
-- customer_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE
-- Active identity: public.users.id = auth.uid() (Supabase Auth UUID).
-- Firebase UID is not used. Email is not used.
--
-- ONE ENTRY PER CUSTOMER PER DAY
-- ================================
-- UNIQUE (customer_id, gratitude_date) enforces one reflection per day.
-- The service layer uses upsert (ON CONFLICT DO UPDATE) so re-saving the
-- same day overwrites rather than errors.
--
-- THREE REFLECTION FIELDS
-- ========================
-- Matches the three questions in GratitudeExperience.tsx:
--   entry_one   — "What are three things you are grateful for today?"
--   entry_two   — "Who made a positive difference in your life today?"
--   entry_three — "What is one thing you appreciate about yourself?"
-- All three are required (NOT NULL, non-empty CHECK).
--
-- ACCOUNT DELETION
-- ================
-- ON DELETE CASCADE on customer_id means deleting public.users automatically
-- removes all gratitude_entries for that customer. No RPC change needed.
--
-- SAFE TO RUN: IF NOT EXISTS guards. Does not touch any existing table.
-- =============================================================================

BEGIN;

-- ── Preflight ─────────────────────────────────────────────────────────────────
DO $$
BEGIN
  IF to_regclass('public.users') IS NULL THEN
    RAISE EXCEPTION 'public.users does not exist. Apply earlier migrations first.';
  END IF;
END;
$$;

-- ── Table ─────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.gratitude_entries (
  id             uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id    uuid        NOT NULL
                               REFERENCES public.users(id) ON DELETE CASCADE,
  gratitude_date date        NOT NULL,
  entry_one      text        NOT NULL
                               CHECK (char_length(trim(entry_one))   >= 1
                                  AND char_length(entry_one)         <= 500),
  entry_two      text        NOT NULL
                               CHECK (char_length(trim(entry_two))   >= 1
                                  AND char_length(entry_two)         <= 500),
  entry_three    text        NOT NULL
                               CHECK (char_length(trim(entry_three)) >= 1
                                  AND char_length(entry_three)       <= 500),
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT gratitude_entries_one_per_day
    UNIQUE (customer_id, gratitude_date)
);

-- ── updated_at trigger ────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.set_gratitude_entries_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS gratitude_entries_set_updated_at
  ON public.gratitude_entries;

CREATE TRIGGER gratitude_entries_set_updated_at
  BEFORE INSERT OR UPDATE ON public.gratitude_entries
  FOR EACH ROW EXECUTE FUNCTION public.set_gratitude_entries_updated_at();

REVOKE ALL ON FUNCTION public.set_gratitude_entries_updated_at()
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_gratitude_entries_updated_at()
  TO service_role;

-- ── Indexes ───────────────────────────────────────────────────────────────────
-- Primary lookup: today's entry for a customer.
CREATE INDEX IF NOT EXISTS gratitude_entries_customer_date_idx
  ON public.gratitude_entries (customer_id, gratitude_date DESC);

-- ── RLS ───────────────────────────────────────────────────────────────────────
ALTER TABLE public.gratitude_entries ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.gratitude_entries FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.gratitude_entries TO authenticated;

-- SELECT: own rows only.
CREATE POLICY gratitude_entries_select_own
  ON public.gratitude_entries
  FOR SELECT TO authenticated
  USING (customer_id = auth.uid());

-- INSERT: customer_id must equal the session user.
CREATE POLICY gratitude_entries_insert_own
  ON public.gratitude_entries
  FOR INSERT TO authenticated
  WITH CHECK (customer_id = auth.uid());

-- UPDATE: own rows only, customer_id cannot be changed.
CREATE POLICY gratitude_entries_update_own
  ON public.gratitude_entries
  FOR UPDATE TO authenticated
  USING  (customer_id = auth.uid())
  WITH CHECK (customer_id = auth.uid());

-- DELETE: own rows only (supports future "delete today's entry" UI).
CREATE POLICY gratitude_entries_delete_own
  ON public.gratitude_entries
  FOR DELETE TO authenticated
  USING (customer_id = auth.uid());

COMMIT;
