-- Read-only metadata inspection. No customer rows, tokens or credentials.
-- Run through an authorized SQL console, not the browser anonymous client.
-- Review function definitions before sharing: custom functions might contain literals.
BEGIN TRANSACTION READ ONLY;

SELECT n.nspname AS schema_name, c.relname, c.relkind,
       c.relrowsecurity, c.relforcerowsecurity, c.relacl
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND
 (c.relname LIKE '%sadhana%' OR c.relname LIKE '%meditation%'
  OR c.relname LIKE 'chant_%' OR c.relname IN ('users','admin_users'))
ORDER BY c.relname;

SELECT table_name, column_name, data_type, udt_name, is_nullable, column_default
FROM information_schema.columns
WHERE table_schema = 'public' AND
 (table_name LIKE '%sadhana%' OR table_name LIKE '%meditation%'
  OR table_name LIKE 'chant_%' OR table_name IN ('users','admin_users'))
ORDER BY table_name, ordinal_position;

SELECT c.relname AS table_name, k.conname, k.contype, k.convalidated,
       pg_get_constraintdef(k.oid, true) AS definition
FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND
 (c.relname LIKE '%sadhana%' OR c.relname LIKE '%meditation%'
  OR c.relname LIKE 'chant_%' OR c.relname IN ('users','admin_users'))
ORDER BY c.relname, k.conname;

SELECT tablename, indexname, indexdef FROM pg_indexes
WHERE schemaname = 'public' AND
 (tablename LIKE '%sadhana%' OR tablename LIKE '%meditation%'
  OR tablename LIKE 'chant_%' OR tablename IN ('users','admin_users'))
ORDER BY tablename, indexname;

SELECT tablename, policyname, permissive, roles, cmd, qual, with_check
FROM pg_policies WHERE schemaname = 'public' AND
 (tablename LIKE '%sadhana%' OR tablename LIKE '%meditation%'
  OR tablename LIKE 'chant_%' OR tablename IN ('users','admin_users'))
ORDER BY tablename, policyname;

SELECT table_name, grantee, privilege_type FROM information_schema.table_privileges
WHERE table_schema = 'public' AND
 (table_name LIKE '%sadhana%' OR table_name LIKE '%meditation%'
  OR table_name LIKE 'chant_%' OR table_name IN ('users','admin_users'))
ORDER BY table_name, grantee, privilege_type;

SELECT table_name, column_name, grantee, privilege_type
FROM information_schema.column_privileges
WHERE table_schema = 'public' AND
 (table_name LIKE '%sadhana%' OR table_name LIKE '%meditation%'
  OR table_name LIKE 'chant_%' OR table_name IN ('users','admin_users'))
ORDER BY table_name, column_name, grantee, privilege_type;

SELECT c.relname AS table_name, t.tgname, t.tgenabled,
       pg_get_triggerdef(t.oid, true) AS trigger_definition,
       pg_get_functiondef(t.tgfoid) AS function_definition
FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE NOT t.tgisinternal AND n.nspname = 'public' AND
 (c.relname LIKE '%sadhana%' OR c.relname LIKE '%meditation%'
  OR c.relname LIKE 'chant_%' OR c.relname IN ('users','admin_users'))
ORDER BY c.relname, t.tgname;

SELECT p.oid::regprocedure AS signature, p.prosecdef AS security_definer,
       p.proconfig AS settings, p.proacl AS execution_acl,
       pg_get_functiondef(p.oid) AS definition
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public' AND p.prokind IN ('f','p') AND
 (p.proname LIKE '%sadhana%' OR p.proname LIKE '%meditation%'
  OR p.proname LIKE 'chant_%' OR p.proname LIKE '%admin%')
ORDER BY p.proname, p.oid;

SELECT to_regclass('supabase_migrations.schema_migrations') AS migration_history_table;
COMMIT;

-- Optional: run separately ONLY if the history table exists and access is authorized.
-- SELECT version FROM supabase_migrations.schema_migrations ORDER BY version;
-- Presence is useful deployment evidence; absence does not exclude manual SQL deployment.
