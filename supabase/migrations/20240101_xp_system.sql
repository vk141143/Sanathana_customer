-- ============================================================
-- SANATANA XP SYSTEM — MIGRATION
-- Run this once against your Supabase project.
-- Review carefully before applying. Do NOT apply over tables
-- that already have conflicting column definitions.
-- ============================================================

-- ── 1. Create sadhana_progress if it does not exist ─────────
CREATE TABLE IF NOT EXISTS public.sadhana_progress (
  id                          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id                     text NOT NULL UNIQUE,   -- Firebase UID (text, NOT Supabase UUID)

  -- XP & Level
  current_xp                  integer NOT NULL DEFAULT 0,
  level_number                integer NOT NULL DEFAULT 1,
  level_name                  text    NOT NULL DEFAULT 'Temple Entrance',

  -- Streak
  current_streak              integer NOT NULL DEFAULT 0,
  longest_streak              integer NOT NULL DEFAULT 0,
  last_completed_date         date,

  -- Today snapshot (reset each logical day)
  today_date                  date    NOT NULL DEFAULT CURRENT_DATE,
  today_xp                    integer NOT NULL DEFAULT 0,
  today_meditation_done       boolean NOT NULL DEFAULT false,
  today_japa_done             boolean NOT NULL DEFAULT false,
  today_mantra_done           boolean NOT NULL DEFAULT false,
  today_gratitude_done        boolean NOT NULL DEFAULT false,
  today_completion_percentage integer NOT NULL DEFAULT 0,
  today_perfect_day           boolean NOT NULL DEFAULT false,

  -- Backward-compat alias
  completion_percentage       integer NOT NULL DEFAULT 0,

  -- Lifetime totals
  total_xp                    integer NOT NULL DEFAULT 0,
  highest_level               integer NOT NULL DEFAULT 1,
  total_meditation_sessions   integer NOT NULL DEFAULT 0,
  total_meditation_minutes    integer NOT NULL DEFAULT 0,
  total_japa_count            integer NOT NULL DEFAULT 0,
  total_mantra_sessions       integer NOT NULL DEFAULT 0,
  total_audio_minutes         integer NOT NULL DEFAULT 0,
  total_gratitude_entries     integer NOT NULL DEFAULT 0,

  -- Streak freeze (reserved)
  available_freezes           integer NOT NULL DEFAULT 0,
  used_freezes                integer NOT NULL DEFAULT 0,
  last_freeze_date            date,

  -- Milestones
  milestones_achieved         integer[] NOT NULL DEFAULT '{}',

  created_at                  timestamptz NOT NULL DEFAULT now(),
  updated_at                  timestamptz NOT NULL DEFAULT now()
);

-- ── 2. Add any missing columns to an existing table ─────────
-- Safe to run even if columns already exist (ALTER TABLE ADD COLUMN IF NOT EXISTS).

ALTER TABLE public.sadhana_progress
  ADD COLUMN IF NOT EXISTS today_xp                    integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS today_meditation_done       boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS today_japa_done             boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS today_mantra_done           boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS today_gratitude_done        boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS today_completion_percentage integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS today_perfect_day           boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS today_date                  date    NOT NULL DEFAULT CURRENT_DATE,
  ADD COLUMN IF NOT EXISTS completion_percentage       integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS total_xp                    integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS highest_level               integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS total_meditation_sessions   integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS total_meditation_minutes    integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS total_japa_count            integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS total_mantra_sessions       integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS total_audio_minutes         integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS total_gratitude_entries     integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS available_freezes           integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS used_freezes                integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS last_freeze_date            date,
  ADD COLUMN IF NOT EXISTS milestones_achieved         integer[] NOT NULL DEFAULT '{}';

-- ── 3. Index for fast user lookups ──────────────────────────
CREATE INDEX IF NOT EXISTS sadhana_progress_user_id_idx
  ON public.sadhana_progress (user_id);

-- ── 4. Enable Row Level Security ────────────────────────────
ALTER TABLE public.sadhana_progress ENABLE ROW LEVEL SECURITY;

-- ── 5. RLS policies ─────────────────────────────────────────
-- NOTE: user_id stores the Firebase UID (a text string).
-- The frontend uses the Supabase anon key and passes the Firebase UID
-- directly as user_id. These policies allow a row only when the
-- requesting Supabase session's JWT sub matches the stored user_id.
--
-- If your project maps Firebase UIDs to Supabase UUIDs via a users
-- table, adjust the policy predicate accordingly.

-- Drop existing policies before recreating to avoid conflicts.
DROP POLICY IF EXISTS "sadhana_progress_select_own" ON public.sadhana_progress;
DROP POLICY IF EXISTS "sadhana_progress_insert_own" ON public.sadhana_progress;
DROP POLICY IF EXISTS "sadhana_progress_update_own" ON public.sadhana_progress;
DROP POLICY IF EXISTS "sadhana_progress_upsert_own" ON public.sadhana_progress;

-- Allow users to read their own row.
CREATE POLICY "sadhana_progress_select_own"
  ON public.sadhana_progress
  FOR SELECT
  USING (user_id = auth.uid()::text);

-- Allow users to insert their own row.
CREATE POLICY "sadhana_progress_insert_own"
  ON public.sadhana_progress
  FOR INSERT
  WITH CHECK (user_id = auth.uid()::text);

-- Allow users to update their own row.
CREATE POLICY "sadhana_progress_update_own"
  ON public.sadhana_progress
  FOR UPDATE
  USING (user_id = auth.uid()::text)
  WITH CHECK (user_id = auth.uid()::text);

-- ── 6. updated_at trigger ───────────────────────────────────
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS sadhana_progress_updated_at ON public.sadhana_progress;
CREATE TRIGGER sadhana_progress_updated_at
  BEFORE UPDATE ON public.sadhana_progress
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ── 7. sadhana_practice_log (optional history table) ────────
-- The engine currently writes only to sadhana_progress.
-- This table is reserved for future per-practice history rows.
CREATE TABLE IF NOT EXISTS public.sadhana_practice_log (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id               text NOT NULL,
  practice_type         text NOT NULL CHECK (practice_type IN ('meditation','japa','mantra','gratitude')),
  practice_name         text NOT NULL DEFAULT '',
  duration_minutes      integer,
  completion_percentage integer NOT NULL DEFAULT 100,
  xp_earned             integer NOT NULL DEFAULT 0,
  level_before          integer NOT NULL DEFAULT 1,
  level_after           integer NOT NULL DEFAULT 1,
  streak_before         integer NOT NULL DEFAULT 0,
  streak_after          integer NOT NULL DEFAULT 0,
  completed_date        date    NOT NULL DEFAULT CURRENT_DATE,
  completed_time        time    NOT NULL DEFAULT CURRENT_TIME,
  created_at            timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS sadhana_practice_log_user_date_idx
  ON public.sadhana_practice_log (user_id, completed_date DESC);

ALTER TABLE public.sadhana_practice_log ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "sadhana_practice_log_select_own" ON public.sadhana_practice_log;
DROP POLICY IF EXISTS "sadhana_practice_log_insert_own" ON public.sadhana_practice_log;

CREATE POLICY "sadhana_practice_log_select_own"
  ON public.sadhana_practice_log
  FOR SELECT USING (user_id = auth.uid()::text);

CREATE POLICY "sadhana_practice_log_insert_own"
  ON public.sadhana_practice_log
  FOR INSERT WITH CHECK (user_id = auth.uid()::text);

-- ── END OF MIGRATION ────────────────────────────────────────
