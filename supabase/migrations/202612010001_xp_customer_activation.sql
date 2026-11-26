-- ============================================================
-- XP CUSTOMER ACTIVATION — MANUAL REVIEW MIGRATION
-- DO NOT EXECUTE AUTOMATICALLY.
-- Review every step. Execute manually in Supabase SQL editor.
-- This migration does NOT create new tables or change existing data.
-- It only activates the already-deployed XP system for new customers.
-- ============================================================

-- STEP 1: Verify the sadhana_xp schema is deployed.
-- Expected: returns 1
SELECT count(*) FROM information_schema.schemata WHERE schema_name = 'sadhana_xp';

-- STEP 2: Verify the control row exists and awards are currently disabled.
-- Expected: awards_enabled = false
SELECT awards_enabled, revision FROM sadhana_xp.control WHERE id = 1;

-- STEP 3: Verify no published configuration exists yet.
-- Expected: 0 rows (or review existing ones)
SELECT id, version, effective_at, published_at
FROM sadhana_xp.configurations
WHERE status = 'published'
ORDER BY effective_at DESC;

-- STEP 4: Verify at least one super_admin exists.
-- Expected: at least 1 row
SELECT id, email, role FROM public.admin_users WHERE role = 'super_admin' AND is_active = true;

-- ============================================================
-- PUBLISHING THE XP CONFIGURATION
-- This must be done by a logged-in super_admin via the
-- authenticated Supabase client (not service_role).
-- The document below matches the existing progressConfig.ts values exactly.
-- ============================================================

-- STEP 5: Draft the configuration (run as authenticated super_admin).
-- Replace <ADMIN_UUID> with the actual admin_users.id from step 4.
-- The effective_at must be in the future when you publish.
-- This is a reference document — execute via the admin interface or
-- a one-time script using the admin's Supabase session token.

/*
SELECT public.draft_sadhana_xp_configuration(
  '{
    "weights": {"meditation": 35, "japa": 35, "mantra": 20, "gratitude": 10},
    "completionThreshold": 60,
    "averageWindowDays": 30,
    "minimumXp": 1,
    "rules": {
      "meditation": {
        "active": true,
        "amount": 10,
        "maxPerDay": 1,
        "repeatPolicy": "never",
        "minimumRatio": 1,
        "verifierVersion": "v1-meditation-2026"
      },
      "japa": {
        "active": true,
        "amount": 10,
        "maxPerDay": 1,
        "repeatPolicy": "never",
        "minimumRatio": 1,
        "verifierVersion": "v1-japa-2026"
      },
      "mantra": {
        "active": false,
        "amount": 6,
        "maxPerDay": 1,
        "repeatPolicy": "never",
        "minimumRatio": 0.8,
        "verifierVersion": "pending"
      },
      "gratitude": {
        "active": false,
        "amount": 3,
        "maxPerDay": 1,
        "repeatPolicy": "never",
        "minimumRatio": 1,
        "verifierVersion": "pending"
      },
      "scripture_reading": {
        "active": false,
        "amount": 0,
        "maxPerDay": 1,
        "repeatPolicy": "never",
        "minimumRatio": 1,
        "verifierVersion": "pending"
      }
    },
    "levels": [
      {"level": 1, "name": "Temple Entrance",  "requiredXp": 0,      "multiplier": 1.0, "consistencyDays": 0, "averagePercent": 0},
      {"level": 2, "name": "Sacred Garden",    "requiredXp": 100,    "multiplier": 0.9, "consistencyDays": 0, "averagePercent": 0},
      {"level": 3, "name": "Lotus Courtyard",  "requiredXp": 300,    "multiplier": 0.8, "consistencyDays": 0, "averagePercent": 0},
      {"level": 4, "name": "Temple Hall",      "requiredXp": 700,    "multiplier": 0.7, "consistencyDays": 0, "averagePercent": 0},
      {"level": 5, "name": "Sacred Mandapam",  "requiredXp": 1500,   "multiplier": 0.6, "consistencyDays": 0, "averagePercent": 0},
      {"level": 6, "name": "Inner Corridor",   "requiredXp": 3000,   "multiplier": 0.5, "consistencyDays": 0, "averagePercent": 0},
      {"level": 7, "name": "Divine Sanctum",   "requiredXp": 6000,   "multiplier": 0.4, "consistencyDays": 0, "averagePercent": 0},
      {"level": 8, "name": "Garbhagriha",      "requiredXp": 12000,  "multiplier": 0.3, "consistencyDays": 0, "averagePercent": 0},
      {"level": 9, "name": "Divine Light",     "requiredXp": 25000,  "multiplier": 0.2, "consistencyDays": 0, "averagePercent": 0},
      {"level": 10,"name": "Eternal Seeker",   "requiredXp": 100000, "multiplier": 0.1, "consistencyDays": 0, "averagePercent": 0}
    ],
    "achievements": []
  }'::jsonb,
  now() + interval '5 minutes'
);
*/

-- STEP 6: Publish the drafted configuration (run as authenticated super_admin).
-- Replace <DRAFT_UUID> with the id returned by step 5.
-- Replace <CURRENT_REVISION> with the revision from step 2 (usually 0).
/*
SELECT public.publish_sadhana_xp_configuration(
  '<DRAFT_UUID>'::uuid,
  <CURRENT_REVISION>
);
*/

-- STEP 7: Enable awards (run as authenticated super_admin).
-- The reason must be at least 10 characters.
/*
SELECT public.set_sadhana_xp_enabled(
  true,
  'Initial activation of customer XP for Meditation and Japa practices after deployment verification.'
);
*/

-- STEP 8: Verify awards are now enabled.
-- Expected: awards_enabled = true, revision = 2
SELECT awards_enabled, revision FROM sadhana_xp.control WHERE id = 1;

-- ============================================================
-- CUSTOMER ACCOUNT INITIALIZATION
-- Every customer needs a sadhana_xp.accounts row before they
-- can earn XP. This requires:
-- 1. Admin reviews the customer's legacy history.
-- 2. Admin approves a reconciliation with an opening XP balance.
-- 3. Server calls initialize_sadhana_xp_customer.
--
-- For NEW customers with no legacy XP history, the opening
-- balance is 0 and the reconciliation is straightforward.
-- ============================================================

-- STEP 9: Review a customer's legacy history (run as authenticated super_admin).
-- Replace <CUSTOMER_UUID> with the public.users.id of the customer.
/*
SELECT public.review_sadhana_xp_history('<CUSTOMER_UUID>'::uuid);
*/

-- STEP 10: Approve the reconciliation (run as authenticated super_admin).
-- p_expected_report must exactly match the output of step 9.
-- For a brand-new customer with no history, opening_xp = 0, highest_level = 1.
-- p_reference must be at least 20 characters.
/*
SELECT public.approve_sadhana_xp_reconciliation(
  '<CUSTOMER_UUID>'::uuid,
  <REPORT_FROM_STEP_9>,
  0,   -- opening_xp: 0 for new customers
  1,   -- highest_level: 1 for new customers
  'Initial reconciliation for new customer account — no prior XP history.'
);
*/

-- STEP 11: Initialize the customer account (run via service_role, e.g. from server).
-- p_reconciliation_reference is the UUID returned by step 10 as text.
-- p_timezone should be the customer's timezone (e.g. 'Asia/Kolkata').
/*
SELECT public.initialize_sadhana_xp_customer(
  '<FIREBASE_UID>',
  'Asia/Kolkata',
  0,   -- opening_xp
  1,   -- highest_level
  '<RECONCILIATION_UUID_FROM_STEP_10>'
);
*/

-- STEP 12: Verify the customer account was created.
-- Expected: 1 row with balance = 0
/*
SELECT customer_id, timezone, history_start, balance, highest_level, created_at
FROM sadhana_xp.accounts
WHERE customer_id = '<CUSTOMER_UUID>'::uuid;
*/

-- ============================================================
-- DEPLOYMENT APPROVALS FOR ADAPTERS
-- After the above steps, update server/sadhanaXp/adapters.ts
-- deploymentApprovals to enable Meditation and Japa.
-- See docs/xp-deployment-approvals.md for the exact values.
-- ============================================================
