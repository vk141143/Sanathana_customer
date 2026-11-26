-- Manual, read-only catalog inspection. This file has NOT been executed.
-- Needed before direct browser reads can replace protected serverless history.
BEGIN TRANSACTION READ ONLY;

SELECT c.oid::regclass AS relation, c.relrowsecurity, c.relforcerowsecurity,
       has_table_privilege('authenticated',c.oid,'SELECT') AS authenticated_select,
       has_table_privilege('anon',c.oid,'SELECT') AS anon_select
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='public' AND c.relname IN
 ('chant_identities','chant_sessions','user_chant_favourites','chant_daily_stats',
  'user_meditation_sessions','user_meditation_preferences','user_meditation_reflections',
  'sadhana_progress')
ORDER BY c.relname;

SELECT tablename,policyname,roles,cmd,permissive,qual,with_check
FROM pg_policies WHERE schemaname='public' AND tablename IN
 ('chant_identities','chant_sessions','user_chant_favourites',
  'user_meditation_sessions','user_meditation_preferences','user_meditation_reflections',
  'sadhana_progress')
ORDER BY tablename,policyname;

-- Resolve differences between the Meditation API contract and checked-in DDL.
SELECT table_name,column_name,data_type,is_nullable
FROM information_schema.columns WHERE table_schema='public' AND table_name IN
 ('chant_identities','chant_sessions','user_chant_favourites','chant_daily_stats',
  'user_meditation_sessions','user_meditation_preferences','user_meditation_reflections',
  'sadhana_progress')
ORDER BY table_name,ordinal_position;

SELECT p.oid::regprocedure AS signature,p.prosecdef,
       has_function_privilege('authenticated',p.oid,'EXECUTE') AS authenticated_execute,
       has_function_privilege('anon',p.oid,'EXECUTE') AS anon_execute
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='public' AND p.proname='chant_customer_totals';

COMMIT;
