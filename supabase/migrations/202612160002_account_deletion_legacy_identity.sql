BEGIN;

CREATE OR REPLACE FUNCTION public.guard_customer_firebase_uid_mutation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
BEGIN
  IF auth.role() IN ('anon', 'authenticated') THEN
    IF TG_OP = 'INSERT'
       AND NEW.firebase_uid IS NOT NULL THEN
      RAISE EXCEPTION 'Legacy Firebase identity can only be assigned by a trusted operator'
        USING ERRCODE = '42501';
    END IF;

    IF TG_OP = 'UPDATE'
       AND NEW.firebase_uid IS DISTINCT FROM OLD.firebase_uid THEN
      RAISE EXCEPTION 'Legacy Firebase identity cannot be changed by a customer'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.guard_customer_firebase_uid_mutation()
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.guard_customer_firebase_uid_mutation()
  TO service_role;

DROP TRIGGER IF EXISTS users_guard_legacy_firebase_identity ON public.users;
CREATE TRIGGER users_guard_legacy_firebase_identity
  BEFORE INSERT OR UPDATE ON public.users
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_customer_firebase_uid_mutation();

COMMIT;
