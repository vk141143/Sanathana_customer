-- V1-V7: manual verification, before functional tests. Read-only.
BEGIN TRANSACTION READ ONLY;

-- V1. Must be true; includes standalone indexes and INCLUDE columns.
SELECT EXISTS (
 SELECT 1 FROM pg_constraint c JOIN pg_attribute a ON a.attrelid=c.conrelid
 AND a.attname='firebase_uid' AND NOT a.attisdropped
 WHERE c.conrelid='public.sadhana_progress'::regclass
 AND c.contype='u' AND NOT c.condeferrable
 AND array_length(c.conkey,1)=1 AND c.conkey[1]=a.attnum
) OR EXISTS (
 SELECT 1 FROM pg_index i JOIN pg_attribute a ON a.attrelid=i.indrelid
 AND a.attname='firebase_uid' AND NOT a.attisdropped
 WHERE i.indrelid='public.sadhana_progress'::regclass
 AND i.indisunique AND i.indnkeyatts=1 AND i.indkey[0]=a.attnum
 AND i.indpred IS NULL AND i.indisvalid AND i.indisready
 AND NOT EXISTS (SELECT 1 FROM pg_constraint c
                 WHERE c.conindid=i.indexrelid AND c.condeferrable)
) AS qualifying_uniqueness_exists;

-- V2. Exactly these two zero-argument trigger functions; prosecdef=false.
SELECT p.oid::regprocedure AS signature,p.prosecdef,p.proowner::regrole AS owner,
       pg_get_functiondef(p.oid) AS definition
FROM pg_proc p WHERE p.oid IN
 (to_regprocedure('public.set_sadhana_progress_updated_at()'),
  to_regprocedure('public.guard_sadhana_xp_columns()'));

-- V3. Both named triggers enabled O, BEFORE UPDATE, FOR EACH ROW,
-- calling their matching zero-argument functions. Other triggers preserved.
SELECT t.tgname,t.tgenabled,pg_get_triggerdef(t.oid) AS definition
FROM pg_trigger t WHERE t.tgrelid='public.sadhana_progress'::regclass
AND NOT t.tgisinternal ORDER BY t.tgname;

-- V4. Compare with D5: shared function unchanged, unrelated attachments retained.
-- Its legacy trg_sadhana_progress_updated_at attachment may remain; unlike the
-- old instructions, its mere presence is not a failure or permission to drop it.
SELECT t.tgrelid::regclass AS relation,t.tgname,pg_get_functiondef(t.tgfoid) AS definition
FROM pg_trigger t WHERE t.tgfoid=to_regprocedure('public.set_updated_at()')
ORDER BY relation,t.tgname;

-- V5. With the supplied baseline, exactly two SELECT policies remain, roles public,
-- with firebase_uid = (auth.jwt() ->> 'sub'); no customer write policies.
SELECT tablename,policyname,cmd,roles,permissive,qual,with_check
FROM pg_policies WHERE schemaname='public'
AND tablename IN ('sadhana_progress','sadhana_practice_log')
ORDER BY tablename,policyname;
SELECT oid::regclass AS relation,relrowsecurity FROM pg_class
WHERE oid IN ('public.sadhana_progress'::regclass,'public.sadhana_practice_log'::regclass);

-- V6. Zero duplicate non-NULL owners. Fingerprints/counts must match D2
-- in the quiet window: no data-changing statements exist in the migration.
SELECT firebase_uid,count(*) FROM public.sadhana_progress
WHERE firebase_uid IS NOT NULL GROUP BY firebase_uid HAVING count(*)>1;
SELECT 'sadhana_progress' AS relation,count(*) AS rows,
       md5(coalesce(string_agg(to_jsonb(t)::text,E'\n' ORDER BY id),'')) AS fingerprint
FROM public.sadhana_progress t
UNION ALL
SELECT 'sadhana_practice_log',count(*),
       md5(coalesce(string_agg(to_jsonb(t)::text,E'\n' ORDER BY id),''))
FROM public.sadhana_practice_log t;

-- V7. Compare every existing RPC owner/ACL/security attribute with D7.
-- Finalizer must still be DEFINER, service=true, anon/authenticated=false.
-- Three lower-level helpers have service access revoked in the prior migration:
-- attest_sadhana_xp_source, record_sadhana_completion, award_sadhana_xp.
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
COMMIT;
