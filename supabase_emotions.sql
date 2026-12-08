-- EMOTIONS TABLE
create table if not exists public.emotions (
  id              uuid primary key default gen_random_uuid(),
  name            text not null,
  tagline         text,
  card_image_url   text,
  banner_image_url text,
  outside_image_url text,
  gita_sanskrit   text,
  gita_reference  text,
  gita_transliteration text,
  gita_translation text,
  gita_image_url  text,
  what_it_means   text,
  means_image_url text,
  example_text    text,
  example_image_url text,
  how_to_overcome jsonb default '[]'::jsonb,
  mantra_sanskrit text,
  mantra_transliteration text,
  mantra_meaning  text,
  mantra_image_url text,
  is_active       boolean default true,
  sort_order      int default 0,
  created_at      timestamptz default now()
);

alter table public.emotions enable row level security;

-- This bucket is public for reads; writes are restricted by storage.objects RLS.
insert into storage.buckets (id, name, public)
values ('emotions', 'emotions', true)
on conflict (id) do update set public = true;

-- Remove the permissive policies from earlier versions before installing the
-- scoped policies below. Drop these on every run so the script is idempotent.
drop policy if exists "emotions_public_read" on storage.objects;
drop policy if exists "emotions_anon_upload" on storage.objects;
drop policy if exists "emotions_anon_update" on storage.objects;
drop policy if exists "emotions_anon_delete" on storage.objects;
drop policy if exists "emotions_admin_insert" on storage.objects;
drop policy if exists "emotions_admin_update" on storage.objects;
drop policy if exists "emotions_admin_delete" on storage.objects;

drop policy if exists "emotions_anon_select" on public.emotions;
drop policy if exists "emotions_anon_insert" on public.emotions;
drop policy if exists "emotions_anon_update" on public.emotions;
drop policy if exists "emotions_anon_delete" on public.emotions;
drop policy if exists "emotions_public_select" on public.emotions;
drop policy if exists "emotions_admin_insert" on public.emotions;
drop policy if exists "emotions_admin_update" on public.emotions;
drop policy if exists "emotions_admin_delete" on public.emotions;

create policy "emotions_public_read"
  on storage.objects for select to anon, authenticated
  using (bucket_id = 'emotions');

create policy "emotions_public_select"
  on public.emotions for select to anon, authenticated
  using (is_active is true);

revoke insert, update, delete on public.emotions from public, anon, authenticated;
grant select on public.emotions to anon, authenticated;

-- The repository's verified admin gate binds a confirmed Supabase Auth user
-- to an active admin_users record and only permits editor/super_admin writes.
-- If that helper is not installed, retain public reads but grant no write access.
do $$
begin
  if to_regprocedure('sadhana_xp.admin_actor(boolean,boolean)') is not null then
    execute 'grant usage on schema sadhana_xp to authenticated';
    execute 'grant execute on function sadhana_xp.admin_actor(boolean,boolean) to authenticated';
    execute 'grant insert, update, delete on public.emotions to authenticated';

    execute $policy$
      create policy "emotions_admin_insert"
        on public.emotions for insert to authenticated
        with check (sadhana_xp.admin_actor(true, false) is not null)
    $policy$;
    execute $policy$
      create policy "emotions_admin_update"
        on public.emotions for update to authenticated
        using (sadhana_xp.admin_actor(true, false) is not null)
        with check (sadhana_xp.admin_actor(true, false) is not null)
    $policy$;
    execute $policy$
      create policy "emotions_admin_delete"
        on public.emotions for delete to authenticated
        using (sadhana_xp.admin_actor(true, false) is not null)
    $policy$;

    execute $policy$
      create policy "emotions_admin_insert"
        on storage.objects for insert to authenticated
        with check (
          bucket_id = 'emotions'
          and sadhana_xp.admin_actor(true, false) is not null
        )
    $policy$;
    execute $policy$
      create policy "emotions_admin_update"
        on storage.objects for update to authenticated
        using (
          bucket_id = 'emotions'
          and sadhana_xp.admin_actor(true, false) is not null
        )
        with check (
          bucket_id = 'emotions'
          and sadhana_xp.admin_actor(true, false) is not null
        )
    $policy$;
    execute $policy$
      create policy "emotions_admin_delete"
        on storage.objects for delete to authenticated
        using (
          bucket_id = 'emotions'
          and sadhana_xp.admin_actor(true, false) is not null
        )
    $policy$;
  end if;
end
$$;
