BEGIN;

CREATE TABLE IF NOT EXISTS public.user_device_tokens (
  id            uuid        NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id       uuid        NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  token         text        NOT NULL UNIQUE,
  platform      text        NOT NULL CHECK (platform = 'android'),
  is_active     boolean     NOT NULL DEFAULT true,
  registered_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at  timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS user_device_tokens_active_user_idx
  ON public.user_device_tokens (user_id)
  WHERE is_active = true;

ALTER TABLE public.user_device_tokens ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.user_device_tokens FROM public, anon, authenticated;
GRANT ALL ON public.user_device_tokens TO service_role;

CREATE TABLE IF NOT EXISTS public.notifications (
  id               uuid        NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  title            text        NOT NULL DEFAULT '',
  body             text        NOT NULL DEFAULT '',
  target_type      text        NOT NULL DEFAULT 'all' CHECK (target_type IN ('all', 'individual')),
  target_user_ids  uuid[]               DEFAULT '{}',
  sent_at          timestamptz          DEFAULT now(),
  created_at       timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.notifications
  ADD COLUMN IF NOT EXISTS image_url text,
  ADD COLUMN IF NOT EXISTS destination text,
  ADD COLUMN IF NOT EXISTS status text,
  ADD COLUMN IF NOT EXISTS accepted_count integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS failure_count integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS idempotency_key uuid;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.notifications'::regclass
      AND conname = 'notifications_mobile_status_check'
  ) THEN
    ALTER TABLE public.notifications
      ADD CONSTRAINT notifications_mobile_status_check
      CHECK (status IS NULL OR status IN ('sending', 'accepted', 'partial', 'failed'));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.notifications'::regclass
      AND conname = 'notifications_mobile_destination_check'
  ) THEN
    ALTER TABLE public.notifications
      ADD CONSTRAINT notifications_mobile_destination_check
      CHECK (destination IS NULL OR destination IN ('home', 'library', 'music', 'festivals', 'sadhana', 'explore'));
  END IF;
END
$$;

CREATE UNIQUE INDEX IF NOT EXISTS notifications_mobile_idempotency_key_idx
  ON public.notifications (idempotency_key)
  WHERE idempotency_key IS NOT NULL;

COMMIT;
