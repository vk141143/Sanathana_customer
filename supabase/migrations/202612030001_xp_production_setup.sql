-- ============================================================
-- SANATANA XP — PRODUCTION SETUP SQL
-- Run this file manually in the Supabase SQL editor.
-- Prerequisites: 202611170001_customer_xp.sql already executed.
-- DO NOT run automatically or in CI.
-- ============================================================

-- ============================================================
-- PART 1: NEW CUSTOMER AUTO-INITIALIZATION (executable)
-- Service-role only. Firebase UID resolved server-side.
-- Returns 'initialized' or 'existing'. Raises
-- LEGACY_XP_REQUIRES_RECONCILIATION for customers with prior XP.
-- ============================================================

CREATE OR REPLACE FUNCTION public.initialize_new_sadhana_xp_customer(
  p_firebase_uid TEXT,
  p_timezone     TEXT
) RETURNS TEXT
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog
AS $$
DECLARE
  c          UUID;
  legacy_xp  NUMERIC;
  legacy_lvl INTEGER;
BEGIN
  SELECT id INTO c FROM public.users WHERE firebase_uid = p_firebase_uid;
  IF c IS NULL THEN
    RAISE EXCEPTION 'Customer not found for Firebase UID';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_timezone_names WHERE name = p_timezone) THEN
    RAISE EXCEPTION 'Invalid timezone';
  END IF;
  IF EXISTS (SELECT 1 FROM sadhana_xp.accounts WHERE customer_id = c) THEN
    RETURN 'existing';
  END IF;
  SELECT
    COALESCE(MAX(GREATEST(COALESCE(total_xp, 0), COALESCE(current_xp, 0))), 0),
    COALESCE(MAX(GREATEST(COALESCE(highest_level, 1), COALESCE(level_number, 1))), 1)
  INTO legacy_xp, legacy_lvl
  FROM public.sadhana_progress
  WHERE firebase_uid = p_firebase_uid;
  IF legacy_xp > 0 OR legacy_lvl > 1 THEN
    RAISE EXCEPTION 'LEGACY_XP_REQUIRES_RECONCILIATION';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext(c::TEXT));
  IF EXISTS (SELECT 1 FROM sadhana_xp.accounts WHERE customer_id = c) THEN
    RETURN 'existing';
  END IF;
  INSERT INTO sadhana_xp.accounts (
    customer_id, timezone, history_start,
    reconciliation_reference, balance, highest_level
  ) VALUES (
    c, p_timezone, (NOW() AT TIME ZONE p_timezone)::DATE,
    'auto-initialized: new customer, zero opening XP', 0, 1
  );
  INSERT INTO sadhana_xp.ledger (
    customer_id, kind, xp_amount, timezone, local_date, reference
  ) VALUES (
    c, 'opening', 0, p_timezone,
    (NOW() AT TIME ZONE p_timezone)::DATE,
    'auto-initialized: new customer, zero opening XP'
  );
  RETURN 'initialized';
END;
$$;

REVOKE ALL ON FUNCTION public.initialize_new_sadhana_xp_customer(TEXT, TEXT)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.initialize_new_sadhana_xp_customer(TEXT, TEXT)
  TO service_role;

/*
============================================================
PART 2: PUBLISH XP CONFIGURATION
Run each step manually as an authenticated super_admin.
============================================================

-- Verify no published config exists:
SELECT id, version, effective_at FROM sadhana_xp.configurations WHERE status = 'published';

-- Verify super_admin exists (copy the id):
SELECT id, email FROM public.admin_users WHERE role = 'super_admin' AND is_active = true;

-- Draft the configuration (returns a UUID for STEP 4):
SELECT public.draft_sadhana_xp_configuration(
  '{
    "weights": {"meditation": 35, "japa": 35, "mantra": 20, "gratitude": 10},
    "completionThreshold": 60,
    "averageWindowDays": 30,
    "minimumXp": 1,
    "rules": {
      "meditation":        {"active": true,  "amount": 10, "maxPerDay": 1, "repeatPolicy": "never", "minimumRatio": 1,   "verifierVersion": "v1-meditation-2026"},
      "japa":              {"active": true,  "amount": 10, "maxPerDay": 1, "repeatPolicy": "never", "minimumRatio": 1,   "verifierVersion": "v1-japa-2026"},
      "mantra":            {"active": false, "amount": 6,  "maxPerDay": 1, "repeatPolicy": "never", "minimumRatio": 0.8, "verifierVersion": "pending"},
      "gratitude":         {"active": false, "amount": 3,  "maxPerDay": 1, "repeatPolicy": "never", "minimumRatio": 1,   "verifierVersion": "pending"},
      "scripture_reading": {"active": false, "amount": 0,  "maxPerDay": 1, "repeatPolicy": "never", "minimumRatio": 1,   "verifierVersion": "pending"}
    },
    "levels": [
      {"level": 1,  "name": "Temple Entrance",  "requiredXp": 0,      "multiplier": 1.0, "consistencyDays": 0, "averagePercent": 0},
      {"level": 2,  "name": "Sacred Garden",    "requiredXp": 100,    "multiplier": 0.9, "consistencyDays": 0, "averagePercent": 0},
      {"level": 3,  "name": "Lotus Courtyard",  "requiredXp": 300,    "multiplier": 0.8, "consistencyDays": 0, "averagePercent": 0},
      {"level": 4,  "name": "Temple Hall",      "requiredXp": 700,    "multiplier": 0.7, "consistencyDays": 0, "averagePercent": 0},
      {"level": 5,  "name": "Sacred Mandapam",  "requiredXp": 1500,   "multiplier": 0.6, "consistencyDays": 0, "averagePercent": 0},
      {"level": 6,  "name": "Inner Corridor",   "requiredXp": 3000,   "multiplier": 0.5, "consistencyDays": 0, "averagePercent": 0},
      {"level": 7,  "name": "Divine Sanctum",   "requiredXp": 6000,   "multiplier": 0.4, "consistencyDays": 0, "averagePercent": 0},
      {"level": 8,  "name": "Garbhagriha",      "requiredXp": 12000,  "multiplier": 0.3, "consistencyDays": 0, "averagePercent": 0},
      {"level": 9,  "name": "Divine Light",     "requiredXp": 25000,  "multiplier": 0.2, "consistencyDays": 0, "averagePercent": 0},
      {"level": 10, "name": "Eternal Seeker",   "requiredXp": 100000, "multiplier": 0.1, "consistencyDays": 0, "averagePercent": 0}
    ],
    "achievements": []
  }'::JSONB,
  NOW() + INTERVAL '5 minutes'
);

-- Publish (replace <DRAFT_UUID>; revision is 0 if never toggled):
SELECT public.publish_sadhana_xp_configuration('<DRAFT_UUID>'::UUID, 0);

-- Enable awards:
SELECT public.set_sadhana_xp_enabled(
  true,
  'Initial activation of Meditation and Japa XP after deployment verification.'
);

-- Verify (expected: awards_enabled=true, revision=2):
SELECT awards_enabled, revision FROM sadhana_xp.control WHERE id = 1;

============================================================
PART 3: PRACTICE MAPPING QUERIES
Run in Supabase SQL editor to get UUIDs for deploymentApprovals.
============================================================

-- Meditation mappings (user_meditation_sessions.practice_id -> sadhana_practices.id):
SELECT mp.id AS meditation_practice_id, mp.name AS meditation_practice_name,
       sp.id AS sadhana_practice_id,    sp.name AS sadhana_practice_name
FROM public.meditation_practices mp
CROSS JOIN public.sadhana_practices sp
WHERE sp.category = 'meditation' AND sp.is_active = true AND sp.archived_at IS NULL
ORDER BY mp.name;

-- Japa mappings (chant_sessions.chant_id -> sadhana_practices.id):
SELECT c.id AS chant_id, c.title AS chant_title,
       sp.id AS sadhana_practice_id, sp.name AS sadhana_practice_name
FROM public.chants c
CROSS JOIN public.sadhana_practices sp
WHERE sp.category = 'japa' AND sp.is_active = true AND sp.archived_at IS NULL
  AND c.status = 'published'
ORDER BY c.title;

============================================================
PART 4: DEPLOYMENT APPROVALS TEMPLATE
Fill in UUIDs from Part 3 and set in server/sadhanaXp/adapters.ts.
verifierVersion must exactly match the published config rules.
============================================================

export const deploymentApprovals: Approvals = Object.freeze({
  meditation: {
    verifierVersion: 'v1-meditation-2026',
    catalogAuditReference: 'sadhana_practices.id verified against meditation category',
    identityAuditReference: 'user_meditation_sessions.firebase_uid verified against public.users',
    reconciliationReference: 'Legacy xp_awarded=0 and sadhana_synced=false guard confirmed',
    cutover: '2026-12-01T00:00:00Z',
    practiceMappings: {
      '<meditation_practice_uuid>': '<sadhana_practice_uuid>',
    },
  },
  japa: {
    verifierVersion: 'v1-japa-2026',
    catalogAuditReference: 'sadhana_practices.id verified against japa category',
    identityAuditReference: 'chant_sessions.user_id via chant_identities.firebase_uid verified',
    reconciliationReference: 'No prior japa XP awards in legacy sadhana_practice_log confirmed',
    cutover: '2026-12-01T00:00:00Z',
    practiceMappings: {
      '<chant_uuid>': '<sadhana_practice_uuid>',
    },
  },
});

============================================================
PART 5: ENVIRONMENT VARIABLES
============================================================

Netlify Functions tab (never prefix with VITE_):
  SADHANA_XP_API_ENABLED=true
  SUPABASE_URL=https://<project>.supabase.co
  SUPABASE_SERVICE_ROLE_KEY=<service-role-key>
  SUPABASE_ANON_KEY=<anon-key>
  FIREBASE_PROJECT_ID=<your-firebase-project-id>

Netlify Build tab (available to frontend bundle):
  VITE_CUSTOMER_XP_ENABLED=true
  VITE_SUPABASE_URL=https://<project>.supabase.co
  VITE_SUPABASE_ANON_KEY=<anon-key>
  VITE_FIREBASE_API_KEY=...
  VITE_FIREBASE_AUTH_DOMAIN=...
  VITE_FIREBASE_PROJECT_ID=...

Local .env.local:
  SADHANA_XP_API_ENABLED=true
  VITE_CUSTOMER_XP_ENABLED=true
  SUPABASE_URL=https://<project>.supabase.co
  SUPABASE_SERVICE_ROLE_KEY=<service-role-key>
  SUPABASE_ANON_KEY=<anon-key>
  FIREBASE_PROJECT_ID=<your-firebase-project-id>
  VITE_SUPABASE_URL=https://<project>.supabase.co
  VITE_SUPABASE_ANON_KEY=<anon-key>
  VITE_FIREBASE_API_KEY=...
  VITE_FIREBASE_AUTH_DOMAIN=...
  VITE_FIREBASE_PROJECT_ID=...
*/
