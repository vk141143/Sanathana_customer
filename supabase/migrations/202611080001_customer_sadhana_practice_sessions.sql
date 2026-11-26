begin;

create table public.customer_sadhana_practice_sessions (
  id uuid primary key default gen_random_uuid(),
  firebase_uid text not null references public.users(firebase_uid) on delete cascade,
  practice_id uuid not null references public.sadhana_practices(id) on delete restrict,
  category text not null check (category in ('japa', 'mantra', 'gratitude', 'scripture_reading')),
  client_session_key uuid not null,
  status text not null default 'in_progress'
    check (status in ('in_progress', 'completed', 'abandoned')),
  started_at timestamptz not null default now(),
  completed_at timestamptz,
  elapsed_seconds integer not null default 0 check (elapsed_seconds >= 0),
  repetition_count integer not null default 0 check (repetition_count >= 0),
  mala_count integer not null default 0 check (mala_count >= 0),
  submitted_entries integer not null default 0 check (submitted_entries >= 0),
  reflection_entries text[] not null default '{}'
    check (cardinality(reflection_entries) <= 100),
  audio_progress_seconds integer not null default 0 check (audio_progress_seconds >= 0),
  audio_completed boolean not null default false,
  manually_completed boolean not null default false,
  scripture_reference jsonb,
  reading_progress jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (firebase_uid, client_session_key),
  check ((status = 'completed') = (completed_at is not null)),
  check (
    (category = 'scripture_reading' and
      (scripture_reference is null or jsonb_typeof(scripture_reference) = 'object') and
      (reading_progress is null or jsonb_typeof(reading_progress) = 'object'))
    or (category <> 'scripture_reading' and scripture_reference is null and reading_progress is null)
  ),
  check (
    category = 'gratitude' or
    (submitted_entries = 0 and cardinality(reflection_entries) = 0)
  )
);

create index customer_sadhana_session_history
  on public.customer_sadhana_practice_sessions(firebase_uid, practice_id, started_at desc);

create unique index customer_sadhana_one_open_session
  on public.customer_sadhana_practice_sessions(firebase_uid, practice_id)
  where status = 'in_progress';

alter table public.customer_sadhana_practice_sessions enable row level security;
revoke all on public.customer_sadhana_practice_sessions from public, anon, authenticated;
grant select, insert, update on public.customer_sadhana_practice_sessions to authenticated;

create policy customer_sadhana_sessions_select_own
  on public.customer_sadhana_practice_sessions
  for select to authenticated
  using (firebase_uid = (auth.jwt() ->> 'sub'));

create policy customer_sadhana_sessions_insert_own
  on public.customer_sadhana_practice_sessions
  for insert to authenticated
  with check (firebase_uid = (auth.jwt() ->> 'sub'));

create policy customer_sadhana_sessions_update_own
  on public.customer_sadhana_practice_sessions
  for update to authenticated
  using (firebase_uid = (auth.jwt() ->> 'sub'))
  with check (firebase_uid = (auth.jwt() ->> 'sub'));

create function public.guard_customer_sadhana_practice_session()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  practice_category text;
  practice_is_active boolean;
  practice_archived_at timestamptz;
begin
  if tg_op = 'UPDATE' then
    if new.firebase_uid is distinct from old.firebase_uid
      or new.practice_id is distinct from old.practice_id
      or new.category is distinct from old.category
      or new.client_session_key is distinct from old.client_session_key
      or new.started_at is distinct from old.started_at then
      raise exception 'Practice session identity cannot be changed';
    end if;
    if old.status <> 'in_progress' then
      raise exception 'Closed practice sessions cannot be changed';
    end if;
  else
    select category, is_active, archived_at
      into practice_category, practice_is_active, practice_archived_at
      from public.sadhana_practices
      where id = new.practice_id;
    if not found or practice_category <> new.category
      or not practice_is_active or practice_archived_at is not null then
      raise exception 'Practice is unavailable for new sessions';
    end if;
  end if;

  if exists (
    select 1 from unnest(new.reflection_entries) as entry
    where char_length(entry) > 2000
  ) then
    raise exception 'Reflection entries must be 2000 characters or fewer';
  end if;

  new.updated_at := now();
  return new;
end;
$$;

create trigger customer_sadhana_session_guard
  before insert or update on public.customer_sadhana_practice_sessions
  for each row execute function public.guard_customer_sadhana_practice_session();

revoke all on function public.guard_customer_sadhana_practice_session() from public, anon, authenticated;
grant execute on function public.guard_customer_sadhana_practice_session() to service_role;

commit;
