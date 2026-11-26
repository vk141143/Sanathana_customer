-- D1-D8: manual pre-migration inspection. Read-only; save results privately.
BEGIN TRANSACTION READ ONLY;

-- D1. Required tables, columns, defaults and identity types.
-- Both firebase_uid columns: text. Both user_id columns: uuid.
-- Progress user_id must be nullable for the finalizer's Firebase-only INSERT.
SELECT table_name, column_name, data_type, is_nullable, column_default
FROM information_schema.columns
WHERE table_schema='public'
  AND table_name IN ('sadhana_progress','sadhana_practice_log')
ORDER BY table_name, ordinal_position;
SELECT c.oid::regclass AS relation, c.relowner::regrole AS owner,
       c.relrowsecurity, c.relforcerowsecurity, c.relacl
FROM pg_class c WHERE c.oid IN
  (to_regclass('public.sadhana_progress'),to_regclass('public.sadhana_practice_log'));

-- D2. Non-NULL duplicates block uniqueness; NULL legacy rows are permitted
-- by ordinary UNIQUE and remain invisible through Firebase ownership policies.
SELECT firebase_uid, count(*) FROM public.sadhana_progress
WHERE firebase_uid IS NOT NULL GROUP BY firebase_uid HAVING count(*)>1;
SELECT count(*) AS legacy_null_uid_rows FROM public.sadhana_progress WHERE firebase_uid IS NULL;
-- Save a baseline during a quiet window; compare with V6 before functional tests.
SELECT 'sadhana_progress' AS relation, count(*) AS rows,
       md5(coalesce(string_agg(to_jsonb(t)::text,E'\n' ORDER BY id),'')) AS fingerprint
FROM public.sadhana_progress t
UNION ALL
SELECT 'sadhana_practice_log', count(*),
       md5(coalesce(string_agg(to_jsonb(t)::text,E'\n' ORDER BY id),''))
FROM public.sadhana_practice_log t;

-- D3. Exact qualification used by section 1, plus all index definitions.
SELECT c.conname, c.condeferrable, pg_get_constraintdef(c.oid) AS definition,
       (c.contype='u' AND NOT c.condeferrable AND array_length(c.conkey,1)=1
        AND c.conkey[1]=a.attnum) AS qualifies
FROM pg_constraint c
JOIN pg_attribute a ON a.attrelid=c.conrelid AND a.attname='firebase_uid' AND NOT a.attisdropped
WHERE c.conrelid='public.sadhana_progress'::regclass;
SELECT i.indexrelid::regclass AS index_name, pg_get_indexdef(i.indexrelid) AS definition,
       (i.indisunique AND i.indnkeyatts=1 AND i.indkey[0]=a.attnum
        AND i.indpred IS NULL AND i.indisvalid AND i.indisready
        AND NOT EXISTS (SELECT 1 FROM pg_constraint c
                        WHERE c.conindid=i.indexrelid AND c.condeferrable)) AS qualifies
FROM pg_index i JOIN pg_attribute a ON a.attrelid=i.indrelid
  AND a.attname='firebase_uid' AND NOT a.attisdropped
WHERE i.indrelid='public.sadhana_progress'::regclass;
-- If nothing qualifies, this name must be available. Stop on a conflicting object.
SELECT to_regclass('public.sadhana_progress_firebase_uid_key') AS reserved_index_name;

-- D4. Compare all rows against the five supplied live policies.
-- Stop on unexpected policies and review; migration never deletes them automatically.
SELECT tablename, policyname, cmd, roles, permissive, qual, with_check
FROM pg_policies WHERE schemaname='public'
AND tablename IN ('sadhana_progress','sadhana_practice_log')
ORDER BY tablename, policyname;

-- D5. Inspect every existing trigger and function before replacement.
-- Only sadhana_progress_updated_at and xp_balance_guard are replaced.
-- A legacy trg_sadhana_progress_updated_at is preserved; inspect its definition.
SELECT t.tgrelid::regclass AS relation,t.tgname,t.tgenabled,
       pg_get_triggerdef(t.oid) AS trigger_definition,
       pg_get_functiondef(t.tgfoid) AS function_definition
FROM pg_trigger t WHERE NOT t.tgisinternal AND t.tgrelid IN
 ('public.sadhana_progress'::regclass,'public.sadhana_practice_log'::regclass)
ORDER BY relation,t.tgname;

-- D6. SQL Editor cannot establish the claims of an actual HTTP request.
-- Follow the separate manual D6 RPC setup/call/cleanup in the runbook.
SELECT current_setting('request.jwt.claims',true) AS editor_context_only;

-- D7. Exact signatures, live owner, effective grants (includes PUBLIC/inheritance),
-- security mode and full source. Save to compare with V7.
-- Finalizer: SECURITY DEFINER; service=true; anon/authenticated=false.
-- Owner/superuser privileges are expected, not an unintended customer grant.
SELECT p.oid::regprocedure AS signature,p.proowner::regrole AS owner,
       r.rolsuper,r.rolbypassrls,p.prosecdef,p.proconfig,p.proacl,
       has_function_privilege('anon',p.oid,'EXECUTE') AS anon_execute,
       has_function_privilege('authenticated',p.oid,'EXECUTE') AS authenticated_execute,
       has_function_privilege('service_role',p.oid,'EXECUTE') AS service_execute,
       pg_get_functiondef(p.oid) AS definition
FROM pg_proc p JOIN pg_roles r ON r.oid=p.proowner
JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname IN ('public','sadhana_xp') AND p.prokind='f'
AND (p.proname LIKE '%sadhana%' OR n.nspname='sadhana_xp')
ORDER BY p.oid::regprocedure::text;
SELECT to_regprocedure('public.finalize_customer_sadhana_xp(text,text,uuid,uuid,text,text,numeric,numeric,text,uuid)') AS required_finalizer;

-- D8. Review callable routines, INCLUDING INVOKER routines and indirect calls.
-- No source-text search proves safety. Inspect dynamic SQL, set_config, SET,
-- helpers, proconfig, arbitrary SQL execution and write-capable DEFINER paths.
-- Include any additional PostgREST-exposed schemas in this review.
SELECT p.oid::regprocedure AS signature,p.prosecdef,p.proconfig,
       pg_get_functiondef(p.oid) AS definition
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname NOT IN ('pg_catalog','information_schema')
AND n.nspname NOT LIKE 'pg_toast%' AND p.prokind IN ('f','p')
AND (has_function_privilege('anon',p.oid,'EXECUTE')
  OR has_function_privilege('authenticated',p.oid,'EXECUTE'))
ORDER BY p.oid::regprocedure::text;
COMMIT;
