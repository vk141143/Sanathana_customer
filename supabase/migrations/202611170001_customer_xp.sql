-- Manual review bundle: shared Admin XP contract, customer integration follows below.
-- Never run alongside Admin 025-027; this installs the same objects, not duplicate storage.
BEGIN;

-- Source: 025_sadhana_xp_storage.sql
-- REVIEW ONLY: additive shared XP persistence. Run only after the catalog audit.
-- No legacy tables are changed. No reward rules are activated by this migration.
create schema sadhana_xp;
revoke all on schema sadhana_xp from public, anon, authenticated, service_role;

create table sadhana_xp.configurations (
  id uuid primary key default gen_random_uuid(),
  version bigint generated always as identity unique,
  status text not null default 'draft' check (status in ('draft','published')),
  document jsonb not null check (jsonb_typeof(document) = 'object'),
  effective_at timestamptz not null,
  created_by uuid not null references public.admin_users(id),
  created_at timestamptz not null default now(),
  published_by uuid references public.admin_users(id),
  published_at timestamptz,
  check ((status='published') = (published_by is not null and published_at is not null))
);
create unique index xp_configuration_effective on sadhana_xp.configurations(effective_at) where status='published';
create table sadhana_xp.control (
  id integer primary key check (id=1), revision bigint not null default 0,
  awards_enabled boolean not null default false
);
insert into sadhana_xp.control(id) values(1);
create table sadhana_xp.admin_audit (
  id uuid primary key default gen_random_uuid(), admin_id uuid not null references public.admin_users(id),
  action text not null, configuration_id uuid references sadhana_xp.configurations(id),
  detail jsonb not null default '{}', created_at timestamptz not null default now()
);
create table sadhana_xp.accounts (
  customer_id uuid primary key references public.users(id),
  timezone text not null, history_start date not null,
  reconciliation_reference text not null check(length(btrim(reconciliation_reference)) between 1 and 500),
  balance bigint not null default 0 check(balance between 0 and 9007199254740991),
  highest_level integer not null default 1 check(highest_level between 1 and 10),
  created_at timestamptz not null default now()
);
-- Trusted attestations, NOT another session catalogue. A source adapter must verify
-- Firebase auth + persisted ownership + server measurement provenance before calling.
create table sadhana_xp.evidence (
  id uuid primary key default gen_random_uuid(), customer_id uuid not null references public.users(id),
  source_kind text not null check(source_kind in ('meditation_session','chant_session','sadhana_session')),
  source_id uuid not null, practice_id uuid not null references public.sadhana_practices(id),
  category text not null check(category in ('meditation','japa','mantra','gratitude','scripture_reading')),
  method text not null check(method in ('duration','repetitions','listening','entries','reading')),
  measured numeric not null check(measured>=0 and measured<='9007199254740991'),
  target numeric not null check(target>0 and target<='9007199254740991'),
  reading_units jsonb not null default '[]' check(jsonb_typeof(reading_units)='array' and jsonb_array_length(reading_units)<=1000),
  verifier_version text not null check(length(btrim(verifier_version)) between 1 and 100),
  verified_at timestamptz not null default now(),
  unique(customer_id,source_kind,source_id)
);
create table sadhana_xp.ledger (
  id uuid primary key default gen_random_uuid(), customer_id uuid not null references public.users(id),
  kind text not null check(kind in ('award','opening','adjustment')),
  category text check(category in ('meditation','japa','mantra','gratitude','scripture_reading')),
  evidence_id uuid unique references sadhana_xp.evidence(id),
  configuration_id uuid references sadhana_xp.configurations(id),
  xp_amount bigint not null check(xp_amount between -9007199254740991 and 9007199254740991),
  timezone text not null, local_date date not null, created_at timestamptz not null default now(),
  adjustment_key uuid unique, balance_before bigint, balance_after bigint,
  reference text, adjustment_of uuid references sadhana_xp.ledger(id), admin_id uuid references public.admin_users(id),
  check ((kind='award' and category is not null and evidence_id is not null and configuration_id is not null and xp_amount>=0 and adjustment_of is null and admin_id is null and reference is null)
    or (kind='opening' and category is null and evidence_id is null and configuration_id is null and xp_amount>=0 and reference is not null and adjustment_of is null and admin_id is null)
    or (kind='adjustment' and category is null and evidence_id is null and configuration_id is null and xp_amount<>0 and length(btrim(reference))>=10 and adjustment_of is not null and admin_id is not null and adjustment_key is not null and balance_before is not null and balance_after=balance_before+xp_amount))
);
create unique index xp_one_opening on sadhana_xp.ledger(customer_id) where kind='opening';
create index xp_customer_history on sadhana_xp.ledger(customer_id,created_at desc,id);
create index xp_activity_history on sadhana_xp.ledger(category,local_date) where kind='award';
-- Request aliases point to the original immutable result; rejected attempts do not
-- consume retry keys. A transaction can therefore retry once prerequisites are fixed.
create table sadhana_xp.requests (
  customer_id uuid not null references public.users(id), idempotency_key uuid not null,
  evidence_id uuid not null references sadhana_xp.evidence(id), ledger_id uuid not null references sadhana_xp.ledger(id),
  response jsonb not null, created_at timestamptz not null default now(), primary key(customer_id,idempotency_key)
);
create table sadhana_xp.attempts (
  id uuid primary key default gen_random_uuid(), customer_id uuid not null references public.users(id),
  idempotency_key uuid, source_id uuid, status text not null check(status in ('rejected','failed')),
  code text not null, created_at timestamptz not null default now()
);
create index xp_attempts_customer_time on sadhana_xp.attempts(customer_id,created_at desc);
-- Verse claims are used for BOTH chapter and verse completion. This conservative
-- non-overlap rule prevents chapter/verse double rewards until a bonus rule is approved.
create table sadhana_xp.reading_claims (
  customer_id uuid not null references public.users(id), sloka_id uuid not null references public.slokas(id),
  scripture_id uuid not null references public.scriptures(id), chapter_id uuid not null references public.chapters(id),
  ledger_id uuid not null references sadhana_xp.ledger(id), primary key(customer_id,sloka_id)
);
create index xp_reading_scripture on sadhana_xp.reading_claims(scripture_id,customer_id);
create table sadhana_xp.daily (
  customer_id uuid not null references public.users(id), local_date date not null,
  meditation boolean not null default false, japa boolean not null default false,
  mantra boolean not null default false, gratitude boolean not null default false,
  scripture_reading boolean not null default false,
  completion integer not null check(completion between 0 and 100),
  complete boolean not null, formula_version integer not null default 1 check(formula_version=1),
  check(completion=(case when meditation then 35 else 0 end)+(case when japa then 35 else 0 end)+(case when mantra then 20 else 0 end)+(case when gratitude then 10 else 0 end)),
  check(complete=(completion>=60)),
  primary key(customer_id,local_date)
);
create table sadhana_xp.unlocks (
  id uuid primary key default gen_random_uuid(), customer_id uuid not null references public.users(id),
  code text not null check(length(code) between 1 and 100),
  configuration_id uuid not null references sadhana_xp.configurations(id), definition jsonb not null,
  xp_at_unlock bigint not null check(xp_at_unlock>=0), consistency_at_unlock integer not null check(consistency_at_unlock>=0),
  average_at_unlock numeric not null check(average_at_unlock between 0 and 100),
  created_at timestamptz not null default now(), unique(customer_id,code)
);

create table sadhana_xp.completions (
  evidence_id uuid primary key references sadhana_xp.evidence(id),
  customer_id uuid not null references public.users(id), category text not null,
  timezone text not null, local_date date not null, recorded_at timestamptz not null default now()
);
create table sadhana_xp.reconciliations (
  id uuid primary key default gen_random_uuid(), customer_id uuid not null references public.users(id),
  report jsonb not null, opening_xp bigint not null check(opening_xp between 0 and 9007199254740991),
  highest_level integer not null check(highest_level between 1 and 10),
  reference text not null check(length(btrim(reference))>=20),
  approved_by uuid not null references public.admin_users(id), cutoff timestamptz not null default now()
);

create function sadhana_xp.immutable() returns trigger language plpgsql
set search_path=pg_catalog as $$ begin raise exception 'XP audit records are append-only' using errcode='55000'; end $$;
create function sadhana_xp.guard_configuration() returns trigger language plpgsql
set search_path=pg_catalog as $$
begin
  if tg_op='DELETE' then raise exception 'Configuration history cannot be deleted'; end if;
  if old.status<>'draft' or new.status<>'published' or new.document is distinct from old.document
    or new.id<>old.id or new.version<>old.version or new.effective_at<>old.effective_at
    or new.created_by<>old.created_by or new.created_at<>old.created_at then
    raise exception 'Create a new immutable draft version instead';
  end if;
  return new;
end $$;
create function sadhana_xp.guard_account_identity() returns trigger language plpgsql set search_path=pg_catalog as $$
begin
  if new.customer_id<>old.customer_id or new.timezone<>old.timezone or new.history_start<>old.history_start
    or new.reconciliation_reference<>old.reconciliation_reference or new.created_at<>old.created_at
    or new.highest_level<old.highest_level then raise exception 'Historical identity, timezone and earned level cannot be rewritten'; end if;
  return new;
end $$;
create trigger xp_account_identity before update on sadhana_xp.accounts for each row execute function sadhana_xp.guard_account_identity();
create trigger xp_config_immutable before update or delete on sadhana_xp.configurations for each row execute function sadhana_xp.guard_configuration();
do $$ declare t text; begin
  foreach t in array array['completions','reconciliations','configurations','control','admin_audit','accounts','evidence','ledger','requests','attempts','reading_claims','daily','unlocks'] loop
    execute format('alter table sadhana_xp.%I enable row level security',t);
    execute format('revoke all on sadhana_xp.%I from public,anon,authenticated,service_role',t);
  end loop;
  foreach t in array array['completions','reconciliations','admin_audit','evidence','ledger','requests','attempts','reading_claims','unlocks'] loop
    execute format('create trigger xp_append_only before update or delete on sadhana_xp.%I for each row execute function sadhana_xp.immutable()',t);
  end loop;
end $$;
revoke all on all sequences in schema sadhana_xp from public,anon,authenticated,service_role;
revoke all on all functions in schema sadhana_xp from public,anon,authenticated,service_role;
-- Intentional deny-all RLS: no browser table grants/policies. Access is through
-- scoped SECURITY DEFINER RPCs only. Service_role also gets no direct new-table DML.

-- Source: 026_sadhana_xp_operations.sql
-- REVIEW ONLY. Depends on 025. No functions replace existing application functions.
create function sadhana_xp.admin_actor(p_write boolean default false,p_publish boolean default false)
returns uuid language plpgsql stable security definer set search_path=pg_catalog as $$
declare a public.admin_users%rowtype;
begin
  -- Same existing ADMIN mapping as requireAdmin, against verified Supabase Auth.
  -- Customer identity NEVER uses this email mapping.
  select ad.* into a from public.admin_users ad join auth.users au on lower(au.email)=ad.email
    where au.id=auth.uid() and au.email_confirmed_at is not null and ad.is_active;
  if a.id is null or a.role not in ('viewer','editor','super_admin')
    or (p_write and a.role not in ('editor','super_admin')) or (p_publish and a.role<>'super_admin') then
    raise exception 'Approved administrator required' using errcode='42501';
  end if;
  return a.id;
end $$;

create function sadhana_xp.validate_config(d jsonb) returns void language plpgsql set search_path=pg_catalog as $$
declare c text; r jsonb; l jsonb; i integer:=0; thresholds bigint[]:=array[0,100,300,700,1500,3000,6000,12000,25000,100000];
  names text[]:=array['Temple Entrance','Sacred Garden','Lotus Courtyard','Temple Hall','Sacred Mandapam','Inner Corridor','Divine Sanctum','Garbhagriha','Divine Light','Eternal Seeker'];
  codes text[]:='{}';
begin
  if d is null or jsonb_typeof(d)<>'object' or jsonb_typeof(d->'rules') is distinct from 'object'
    or jsonb_typeof(d->'levels') is distinct from 'array' or jsonb_array_length(d->'levels')<>10
    or jsonb_typeof(d->'achievements') is distinct from 'array'
    or (d->>'averageWindowDays') is null or (d->>'averageWindowDays')::integer not between 1 and 366
    or (d->>'minimumXp') is null or (d->>'minimumXp')::integer not between 0 and 100000
    or d->'weights' is distinct from '{"meditation":35,"japa":35,"mantra":20,"gratitude":10}'::jsonb
    or d->'completionThreshold' is distinct from '60'::jsonb then
    raise exception 'Incomplete configuration or changed unapproved daily formula';
  end if;
  foreach c in array array['meditation','japa','mantra','gratitude','scripture_reading'] loop
    r:=d->'rules'->c;
    if r is null or jsonb_typeof(r->'active') is distinct from 'boolean' then raise exception 'Five explicit activity rules required'; end if;
    if (r->>'active')::boolean then
      if r->>'amount' is null or (r->>'amount')::integer not between 0 and 100000
        or r->>'maxPerDay' is null or (r->>'maxPerDay')::integer not between 1 and 1000
        or r->>'repeatPolicy' is distinct from 'never'
        or coalesce(length(r->>'verifierVersion'),0) not between 1 and 100
        or r->>'minimumRatio' is null or (r->>'minimumRatio')::numeric not between 0.01 and 1 then raise exception 'Active rule is not fully approved'; end if;
      if c='scripture_reading' then raise exception 'Trusted reading verifier unavailable: Scripture XP must remain inactive'; end if;
      if c='scripture_reading' and coalesce(r->>'readingUnit','') not in ('verse','chapter') then raise exception 'Only verified verse/chapter rules are supported; milestone/streak rules remain drafts'; end if;
      if c='mantra' and (r->>'minimumRatio')::numeric<>0.8 then raise exception 'Preserve the approved mantra listening threshold'; end if;
      if c in ('japa','gratitude','scripture_reading') and (r->>'minimumRatio')::numeric<>1 then raise exception 'Full verified completion is required'; end if;
    end if;
  end loop;
  for l in select value from jsonb_array_elements(d->'levels') loop
    i:=i+1;
    if (l->>'level')::integer is distinct from i or (l->>'name') is distinct from names[i]
      or (l->>'requiredXp')::bigint is distinct from thresholds[i]
      or l->>'consistencyDays' is null or (l->>'consistencyDays')::integer not between 0 and 10000
      or l->>'averagePercent' is null or (l->>'averagePercent')::numeric not between 0 and 100
      or l->>'multiplier' is null or (l->>'multiplier')::numeric not between 0 and 1 then raise exception 'Ten complete approved level requirements are required'; end if;
  end loop;
  for l in select value from jsonb_array_elements(d->'achievements') loop
    if coalesce(l->>'code','') !~ '^[a-z0-9][a-z0-9_-]{0,99}$' or (l->>'code')=any(codes)
      or coalesce(length(l->>'name'),0) not between 1 and 120 or jsonb_typeof(l->'active') is distinct from 'boolean'
      or l->>'requiredLevel' is null or (l->>'requiredLevel')::integer not between 1 and 10
      or l->>'requiredXp' is null or (l->>'requiredXp')::bigint not between 0 and 9007199254740991
      or l->>'consistencyDays' is null or (l->>'consistencyDays')::integer not between 0 and 10000
      or l->>'averagePercent' is null or (l->>'averagePercent')::numeric not between 0 and 100 then raise exception 'Invalid achievement definition'; end if;
    codes:=array_append(codes,l->>'code');
  end loop;
end $$;

create function public.draft_sadhana_xp_configuration(p_document jsonb,p_effective_at timestamptz)
returns uuid language plpgsql security definer set search_path=pg_catalog as $$
declare a uuid; v uuid;
begin
  a:=sadhana_xp.admin_actor(true,false);
  if p_document is null or jsonb_typeof(p_document)<>'object' or pg_column_size(p_document)>100000 or p_effective_at is null then raise exception 'Invalid draft'; end if;
  -- Drafts may be incomplete; full validation is mandatory at publication.
  insert into sadhana_xp.configurations(document,effective_at,created_by) values(p_document,p_effective_at,a) returning id into v;
  insert into sadhana_xp.admin_audit(admin_id,action,configuration_id) values(a,'draft_created',v);
  return v;
end $$;
create function public.publish_sadhana_xp_configuration(p_version uuid,p_expected_revision bigint)
returns bigint language plpgsql security definer set search_path=pg_catalog as $$
declare a uuid; r bigint; cfg sadhana_xp.configurations%rowtype;
begin
  a:=sadhana_xp.admin_actor(true,true);
  select revision into r from sadhana_xp.control where id=1 for update;
  if r is distinct from p_expected_revision then raise exception 'Configuration changed; reload before publishing' using errcode='40001'; end if;
  select * into cfg from sadhana_xp.configurations where id=p_version for update;
  if cfg.id is null or cfg.status<>'draft' or cfg.effective_at<statement_timestamp() then raise exception 'Choose a draft and future effective instant'; end if;
  perform sadhana_xp.validate_config(cfg.document);
  update sadhana_xp.configurations set status='published',published_by=a,published_at=now() where id=p_version;
  update sadhana_xp.control set revision=revision+1 where id=1;
  insert into sadhana_xp.admin_audit(admin_id,action,configuration_id) values(a,'published',p_version);
  return r+1;
end $$;
create function public.set_sadhana_xp_enabled(p_enabled boolean,p_reason text)
returns void language plpgsql security definer set search_path=pg_catalog as $$
declare a uuid;
begin
  a:=sadhana_xp.admin_actor(true,true);
  if p_enabled is null or coalesce(length(btrim(p_reason)),0)<10 then raise exception 'An audited activation reason is required'; end if;
  update sadhana_xp.control set awards_enabled=p_enabled,revision=revision+1 where id=1;
  insert into sadhana_xp.admin_audit(admin_id,action,detail) values(a,'activation_changed',jsonb_build_object('enabled',p_enabled,'reason',p_reason));
end $$;

-- Read-only legacy snapshot. JSON preserves ambiguous totals instead of summing them.
create function sadhana_xp.reconciliation_report(p_customer uuid)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog as $$
declare uid text; result jsonb; rows jsonb; relation text;
begin
  select firebase_uid into strict uid from public.users where id=p_customer;
  result:=jsonb_build_object('customerId',p_customer,'historicalXp','UNRESOLVED',
    'highestPreviouslyEarnedLevel','REQUIRES_REVIEW','uncertainTotals',true,
    'warnings',jsonb_build_array('Snapshots and event XP may overlap: never sum automatically',
    'UUID-only milestones require independently proven identity mapping',
    'Legacy writers must be frozen before approval; timestamps are not proof of no prior reward'));
  foreach relation in array array['sadhana_progress','sadhana_practice_log','user_meditation_sessions'] loop
    if to_regclass('public.'||relation) is null then rows:=jsonb_build_object('unavailable',true);
    else
      execute format('select coalesce(jsonb_agg(to_jsonb(t)),''[]''::jsonb) from public.%I t where to_jsonb(t)->>''firebase_uid''=$1',relation) into rows using uid;
    end if;
    result:=result||jsonb_build_object(relation,rows);
  end loop;
  result:=result||jsonb_build_object(
    'historicalXpSnapshots',(select coalesce(jsonb_agg(jsonb_build_object('id',x->'id','currentXp',x->'current_xp','totalXp',x->'total_xp','todayXp',x->'today_xp','highestLevel',x->'highest_level','levelNumber',x->'level_number')),'[]') from jsonb_array_elements(case when jsonb_typeof(result->'sadhana_progress')='array' then result->'sadhana_progress' else '[]'::jsonb end) x),
    'previouslyRewardedMeditations',(select coalesce(jsonb_agg(x),'[]') from jsonb_array_elements(case when jsonb_typeof(result->'user_meditation_sessions')='array' then result->'user_meditation_sessions' else '[]'::jsonb end) x where coalesce((x->>'xp_awarded')::numeric,0)>0 or coalesce((x->>'sadhana_synced')::boolean,false)),
    'duplicateMeditationLogReferences',(select coalesce(jsonb_agg(to_jsonb(q)),'[]') from (select x->>'meditation_session_id' source_id,count(*) records from jsonb_array_elements(case when jsonb_typeof(result->'sadhana_practice_log')='array' then result->'sadhana_practice_log' else '[]'::jsonb end) x where x->>'meditation_session_id' is not null group by 1 having count(*)>1) q));
  select coalesce(jsonb_agg(to_jsonb(s)),'[]') into rows from public.chant_sessions s join public.chant_identities i on i.id=s.user_id where i.firebase_uid=uid;
  return result||jsonb_build_object('chant_sessions',rows,'unmappedAchievements','Manual identity audit required; no automatic migration',
    'potentialDuplicateRewards','Review repeated meditation_session_id, source IDs, dates/categories, xp_awarded and sadhana_synced in snapshot');
end $$;
create function public.review_sadhana_xp_history(p_customer uuid)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog as $$
begin perform sadhana_xp.admin_actor(true,true); return sadhana_xp.reconciliation_report(p_customer); end $$;
create function public.approve_sadhana_xp_reconciliation(p_customer uuid,p_expected_report jsonb,p_opening_xp bigint,p_highest_level integer,p_reference text)
returns uuid language plpgsql security definer set search_path=pg_catalog as $$
declare a uuid; r jsonb; v uuid; historical_level integer;
begin
  a:=sadhana_xp.admin_actor(true,true);
  perform 1 from public.users where id=p_customer for update;
  if exists(select 1 from sadhana_xp.accounts where customer_id=p_customer) then raise exception 'Already initialized'; end if;
  r:=sadhana_xp.reconciliation_report(p_customer);
  if r is distinct from p_expected_report then raise exception 'Legacy history changed: review again'; end if;
  select max(greatest(coalesce((x->>'highest_level')::integer,1),coalesce((x->>'level_number')::integer,1))) into historical_level
    from jsonb_array_elements(case when jsonb_typeof(r->'sadhana_progress')='array' then r->'sadhana_progress' else '[]'::jsonb end) x;
  if p_highest_level<coalesce(historical_level,1) then raise exception 'Previously earned level must be preserved'; end if;
  -- Approval is an explicit human adjudication, never an inferred historical sum.
  insert into sadhana_xp.reconciliations(customer_id,report,opening_xp,highest_level,reference,approved_by)
    values(p_customer,r,p_opening_xp,p_highest_level,p_reference,a) returning id into v;
  insert into sadhana_xp.admin_audit(admin_id,action,detail) values(a,'reconciliation_approved',jsonb_build_object('reviewId',v,'customerId',p_customer,'reference',p_reference));
  return v;
end $$;
revoke all on function public.review_sadhana_xp_history(uuid),public.approve_sadhana_xp_reconciliation(uuid,jsonb,bigint,integer,text) from public,anon,authenticated,service_role;
grant execute on function public.review_sadhana_xp_history(uuid),public.approve_sadhana_xp_reconciliation(uuid,jsonb,bigint,integer,text) to authenticated;

-- Service role only. UID/timezone/history values MUST come from the trusted
-- verifier/reconciliation workflow, never directly from a browser request.
create function public.initialize_sadhana_xp_customer(p_firebase_uid text,p_timezone text,p_opening_xp bigint,p_highest_level integer,p_reconciliation_reference text)
returns uuid language plpgsql security definer set search_path=pg_catalog as $$
declare c uuid; approved sadhana_xp.reconciliations%rowtype;
begin
  select id into c from public.users where firebase_uid=p_firebase_uid;
  if c is null then raise exception 'Verified customer not found'; end if;
  if not exists(select 1 from pg_timezone_names where name=p_timezone) or p_opening_xp is null or p_opening_xp not between 0 and 9007199254740991 or p_highest_level is null or p_highest_level not between 1 and 10 then raise exception 'Invalid reconciliation'; end if;
  select * into approved from sadhana_xp.reconciliations where customer_id=c and id::text=p_reconciliation_reference;
  if approved.id is null or approved.opening_xp<>p_opening_xp or approved.highest_level<>p_highest_level then raise exception 'Explicit approved reconciliation required'; end if;
  if approved.report is distinct from sadhana_xp.reconciliation_report(c) then raise exception 'Legacy history changed after approval'; end if;
  -- Fail on repeat initialization; opening balances can never be overwritten.
  insert into sadhana_xp.accounts(customer_id,timezone,history_start,reconciliation_reference,balance,highest_level)
    values(c,p_timezone,(now() at time zone p_timezone)::date,p_reconciliation_reference,p_opening_xp,p_highest_level);
  insert into sadhana_xp.ledger(customer_id,kind,xp_amount,timezone,local_date,reference)
    values(c,'opening',p_opening_xp,p_timezone,(now() at time zone p_timezone)::date,p_reconciliation_reference);
  return c;
end $$;

create function public.attest_sadhana_xp_source(p_firebase_uid text,p_source_kind text,p_source_id uuid,p_practice_id uuid,
  p_category text,p_method text,p_measured numeric,p_target numeric,p_reading_units jsonb,p_verifier_version text)
returns uuid language plpgsql security definer set search_path=pg_catalog as $$
declare c uuid; source_ok boolean:=false; e uuid; previous sadhana_xp.evidence%rowtype;
begin
  select id into c from public.users where firebase_uid=p_firebase_uid;
  if c is null or not exists(select 1 from sadhana_xp.accounts where customer_id=c) then raise exception 'Reconciled customer required'; end if;
  if p_category='scripture_reading' then raise exception 'Trusted reading completion infrastructure unavailable'; end if;
  perform 1 from sadhana_xp.accounts where customer_id=c for update;
  select * into previous from sadhana_xp.evidence where customer_id=c and source_kind=p_source_kind and source_id=p_source_id;
  if previous.id is not null then
    if previous.practice_id is distinct from p_practice_id or previous.category is distinct from p_category
      or previous.method is distinct from p_method or previous.measured is distinct from p_measured
      or previous.target is distinct from p_target or previous.reading_units is distinct from p_reading_units
      or previous.verifier_version is distinct from p_verifier_version then raise exception 'Attestation replay conflict'; end if;
    return previous.id;
  end if;
  if not exists(select 1 from public.sadhana_practices where id=p_practice_id and category=p_category and is_active and archived_at is null) then raise exception 'Practice unavailable'; end if;
  if p_source_kind='meditation_session' and p_category='meditation' and p_method='duration' then
    select exists(select 1 from public.user_meditation_sessions where id=p_source_id and firebase_uid=p_firebase_uid
      and status='completed' and completed_at is not null and xp_awarded=0 and not sadhana_synced
      and planned_duration_seconds=p_target and elapsed_duration_seconds>=p_measured) into source_ok;
  elsif p_source_kind='chant_session' and p_category='japa' and p_method='repetitions' then
    select exists(select 1 from public.chant_sessions s join public.chant_identities i on i.id=s.user_id
      where s.id=p_source_id and i.firebase_uid=p_firebase_uid and s.status='completed' and s.completed_at is not null
      and s.target_count=p_target and s.current_count>=p_measured) into source_ok;
  elsif p_source_kind='sadhana_session' and p_category in ('japa','mantra','gratitude','scripture_reading') then
    if to_regclass('public.customer_sadhana_practice_sessions') is not null then
      execute 'select exists(select 1 from public.customer_sadhana_practice_sessions where id=$1 and firebase_uid=$2 and practice_id=$3 and category=$4 and status=''completed'' and completed_at is not null)'
        into source_ok using p_source_id,p_firebase_uid,p_practice_id,p_category;
    end if;
  end if;
  if source_ok then
    -- Never import pre-cutover sessions as new awards. Source completion timestamps alone are insufficient.
    if p_source_kind='meditation_session' then select completed_at>(select created_at from sadhana_xp.accounts where customer_id=c) into source_ok from public.user_meditation_sessions where id=p_source_id;
    elsif p_source_kind='chant_session' then select completed_at>(select created_at from sadhana_xp.accounts where customer_id=c) into source_ok from public.chant_sessions where id=p_source_id;
    else execute 'select completed_at>$2 from public.customer_sadhana_practice_sessions where id=$1' into source_ok using p_source_id,(select created_at from sadhana_xp.accounts where customer_id=c); end if;
  end if;
  if not coalesce(source_ok,false) then raise exception 'Source ownership/completion not verified or already rewarded'; end if;
  -- For general sessions, caller must independently verify server evidence. Checking
  -- this client-writable source row is necessary for ownership, NOT sufficient proof.
  if p_method is distinct from (case p_category when 'meditation' then 'duration' when 'japa' then 'repetitions' when 'mantra' then 'listening' when 'gratitude' then 'entries' else 'reading' end)
    or (p_category<>'scripture_reading' and p_reading_units is distinct from '[]'::jsonb)
    or (p_category='scripture_reading' and (p_reading_units is null or jsonb_array_length(p_reading_units)=0)) then raise exception 'Invalid source attestation'; end if;
  if p_category in ('japa','gratitude') and (p_measured<>trunc(p_measured) or p_target<>trunc(p_target)) then raise exception 'Integer count evidence required'; end if;
  if p_category='scripture_reading' and jsonb_array_length(p_reading_units)<>1 then raise exception 'One verified reading unit per source event is required'; end if;
  insert into sadhana_xp.evidence(customer_id,source_kind,source_id,practice_id,category,method,measured,target,reading_units,verifier_version)
    values(c,p_source_kind,p_source_id,p_practice_id,p_category,p_method,p_measured,p_target,p_reading_units,p_verifier_version) returning id into e;
  return e;
end $$;

create function sadhana_xp.progress(p_customer uuid,p_config jsonb,p_today date)
returns jsonb language plpgsql stable set search_path=pg_catalog as $$
declare a sadhana_xp.accounts%rowtype; cursor_day date; streak integer:=0; avg_percent numeric; level_no integer; end_day date;
begin
  select * into strict a from sadhana_xp.accounts where customer_id=p_customer;
  if exists(select 1 from sadhana_xp.daily where customer_id=p_customer and local_date=p_today and complete) then end_day:=p_today; else end_day:=p_today-1; end if;
  cursor_day:=end_day;
  while exists(select 1 from sadhana_xp.daily where customer_id=p_customer and local_date=cursor_day and complete) loop streak:=streak+1; cursor_day:=cursor_day-1; end loop;
  select coalesce(avg(coalesce(d.completion,0)),0) into avg_percent
    from generate_series(0,(p_config->>'averageWindowDays')::integer-1) n
    left join sadhana_xp.daily d on d.customer_id=p_customer and d.local_date=end_day-n
    where end_day-n>=a.history_start;
  select greatest(a.highest_level,coalesce(max((l->>'level')::integer),1)) into level_no
    from jsonb_array_elements(p_config->'levels') l where (l->>'requiredXp')::bigint<=a.balance
      and (l->>'consistencyDays')::integer<=streak and (l->>'averagePercent')::numeric<=avg_percent;
  return jsonb_build_object('lifetimeXp',a.balance,'currentLevel',level_no,'consistencyDays',streak,'averageCompletionPercent',avg_percent,
    'historyStartDate',a.history_start,'timezone',a.timezone,'levels',p_config->'levels');
end $$;

create function public.award_sadhana_xp(p_firebase_uid text,p_evidence_id uuid,p_idempotency_key uuid)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare c uuid; a sadhana_xp.accounts%rowtype; e sadhana_xp.evidence%rowtype; cfg sadhana_xp.configurations%rowtype;
  old_request sadhana_xp.requests%rowtype; old_event uuid; r jsonb; result jsonb; projection jsonb; xp bigint; event_id uuid;
  today date; used integer; unit jsonb; verses uuid[]:='{}'; ids uuid[]; v uuid; ch uuid; expected integer;
  item jsonb; failure_code text; error_code text;
begin
  select id into c from public.users where firebase_uid=p_firebase_uid;
  if c is null or p_evidence_id is null or p_idempotency_key is null then raise exception 'Verified identity and request required' using errcode='22023'; end if;
  select * into a from sadhana_xp.accounts where customer_id=c for update;
  if a.customer_id is null then raise exception 'Historical reconciliation required'; end if;
  -- Same customer lock serializes aliases, category caps, content claims and balances.
  select * into old_request from sadhana_xp.requests where customer_id=c and idempotency_key=p_idempotency_key;
  if old_request.customer_id is not null then
    if old_request.evidence_id<>p_evidence_id then error_code:='IDEMPOTENCY_CONFLICT';
    else return old_request.response || '{"replayed":true}'::jsonb; end if;
  end if;
  if error_code is null then
    select * into e from sadhana_xp.evidence where id=p_evidence_id and customer_id=c;
    if e.id is null then error_code:='SOURCE_NOT_FOUND';
    elsif not exists(select 1 from sadhana_xp.completions where evidence_id=e.id and customer_id=c) then error_code:='COMPLETION_REQUIRED'; end if;
  end if;
  if error_code is null then
    select id into old_event from sadhana_xp.ledger where evidence_id=e.id;
    if old_event is not null then
      select response into result from sadhana_xp.requests where ledger_id=old_event limit 1;
      insert into sadhana_xp.requests values(c,p_idempotency_key,e.id,old_event,result,now());
      return result || '{"replayed":true}'::jsonb;
    end if;
    select * into cfg from sadhana_xp.configurations where status='published' and effective_at<=now() order by effective_at desc limit 1;
    if not (select awards_enabled from sadhana_xp.control where id=1) then error_code:='AWARDS_DISABLED';
    elsif cfg.id is null then error_code:='CONFIGURATION_UNAVAILABLE';
    else
      r:=cfg.document->'rules'->e.category;
      if not (r->>'active')::boolean then error_code:='RULE_INACTIVE';
      elsif r->>'verifierVersion' is distinct from e.verifier_version then error_code:='SOURCE_VERIFIER_UNAPPROVED';
      elsif e.measured/e.target<(r->>'minimumRatio')::numeric then error_code:='NOT_ELIGIBLE'; end if;
    end if;
  end if;
  if error_code is not null then
    insert into sadhana_xp.attempts(customer_id,idempotency_key,source_id,status,code) values(c,p_idempotency_key,p_evidence_id,'rejected',error_code);
    return jsonb_build_object('status','rejected','code',error_code);
  end if;
  select local_date into today from sadhana_xp.completions where evidence_id=e.id;
  -- Inner exception block rolls back all attempted writes but retains a safe audit
  -- row outside that subtransaction. Network/outer transaction aborts require backend logs.
  begin
    if e.category='scripture_reading' then
      for unit in select value from jsonb_array_elements(e.reading_units) loop
        if unit->>'kind' is distinct from r->>'readingUnit' then raise exception 'READING_UNIT_UNAPPROVED' using errcode='P0001'; end if;
        ch:=(unit->>'chapterId')::uuid;
        if unit->>'kind'='verse' then
          select array_agg(s.id) into ids from public.slokas s join public.chapters h on h.id=s.chapter_id join public.scriptures b on b.id=h.scripture_id
            where s.id=(unit->>'verseId')::uuid and h.id=ch and s.status='Published' and h.status='Published' and b.status='Published';
        else
          select array_agg(s.id) into ids from public.slokas s join public.chapters h on h.id=s.chapter_id join public.scriptures b on b.id=h.scripture_id
            where h.id=ch and s.status='Published' and h.status='Published' and b.status='Published';
          select sloka_count into expected from public.chapters where id=ch;
          if cardinality(ids) is distinct from expected then raise exception 'READING_SCOPE_INCOMPLETE'; end if;
        end if;
        if coalesce(cardinality(ids),0)=0 then raise exception 'READING_SCOPE_INVALID'; end if;
        verses:=verses||ids;
      end loop;
      if cardinality(verses)<>(select count(distinct x) from unnest(verses) x)
        or exists(select 1 from sadhana_xp.reading_claims where customer_id=c and sloka_id=any(verses)) then raise exception 'READING_ALREADY_RECORDED'; end if;
    end if;
    projection:=sadhana_xp.progress(c,cfg.document,today);
    select count(*) into used from sadhana_xp.ledger where customer_id=c and kind='award' and category=e.category and local_date=today and xp_amount>0;
    xp:=case when used>=(r->>'maxPerDay')::integer or (r->>'amount')::integer=0 then 0
      else greatest((cfg.document->>'minimumXp')::integer,round((r->>'amount')::numeric * (cfg.document->'levels'->((projection->>'currentLevel')::integer-1)->>'multiplier')::numeric)::bigint) end;
    insert into sadhana_xp.ledger(customer_id,kind,category,evidence_id,configuration_id,xp_amount,timezone,local_date)
      values(c,'award',e.category,e.id,cfg.id,xp,a.timezone,today) returning id into event_id;
    if e.category='scripture_reading' then
      insert into sadhana_xp.reading_claims(customer_id,sloka_id,scripture_id,chapter_id,ledger_id)
        select c,s.id,h.scripture_id,h.id,event_id from public.slokas s join public.chapters h on h.id=s.chapter_id where s.id=any(verses);
    end if;
    update sadhana_xp.accounts set balance=balance+xp where customer_id=c;
    projection:=sadhana_xp.progress(c,cfg.document,today);
    update sadhana_xp.accounts set highest_level=(projection->>'currentLevel')::integer where customer_id=c;
    for item in select value from jsonb_array_elements(cfg.document->'achievements') loop
      if (item->>'active')::boolean and (item->>'requiredLevel')::integer<=(projection->>'currentLevel')::integer
        and (item->>'requiredXp')::bigint<=(projection->>'lifetimeXp')::bigint
        and (item->>'consistencyDays')::integer<=(projection->>'consistencyDays')::integer
        and (item->>'averagePercent')::numeric<=(projection->>'averageCompletionPercent')::numeric then
        insert into sadhana_xp.unlocks(customer_id,code,configuration_id,definition,xp_at_unlock,consistency_at_unlock,average_at_unlock)
          values(c,item->>'code',cfg.id,item,(projection->>'lifetimeXp')::bigint,(projection->>'consistencyDays')::integer,(projection->>'averageCompletionPercent')::numeric) on conflict(customer_id,code) do nothing;
      end if;
    end loop;
    result:=jsonb_build_object('status','confirmed','transactionId',event_id,'xpAwarded',xp,'lifetimeXp',projection->'lifetimeXp',
      'configurationVersion',cfg.version,'localDate',today,'timezone',a.timezone,'progress',projection,'replayed',false);
    insert into sadhana_xp.requests(customer_id,idempotency_key,evidence_id,ledger_id,response) values(c,p_idempotency_key,e.id,event_id,result);
    return result;
  exception when others then
    failure_code:=case when sqlerrm in ('READING_ALREADY_RECORDED','READING_UNIT_UNAPPROVED','READING_SCOPE_INVALID','READING_SCOPE_INCOMPLETE') then sqlerrm else 'AWARD_TRANSACTION_FAILED' end;
    insert into sadhana_xp.attempts(customer_id,idempotency_key,source_id,status,code) values(c,p_idempotency_key,e.id,case when failure_code='AWARD_TRANSACTION_FAILED' then 'failed' else 'rejected' end,failure_code);
    return jsonb_build_object('status',case when failure_code='AWARD_TRANSACTION_FAILED' then 'failed' else 'rejected' end,'code',failure_code);
  end;
end $$;

create function sadhana_xp.refresh_progress(c uuid,today date) returns void
language plpgsql set search_path=pg_catalog as $$
declare cfg sadhana_xp.configurations%rowtype; projection jsonb; item jsonb;
begin
  select * into cfg from sadhana_xp.configurations where status='published' and effective_at<=now() order by effective_at desc limit 1;
  if cfg.id is null then return; end if;
    projection:=sadhana_xp.progress(c,cfg.document,today);
    update sadhana_xp.accounts set highest_level=(projection->>'currentLevel')::integer where customer_id=c;
    for item in select value from jsonb_array_elements(cfg.document->'achievements') loop
      if (item->>'active')::boolean and (item->>'requiredLevel')::integer<=(projection->>'currentLevel')::integer
        and (item->>'requiredXp')::bigint<=(projection->>'lifetimeXp')::bigint
        and (item->>'consistencyDays')::integer<=(projection->>'consistencyDays')::integer
        and (item->>'averagePercent')::numeric<=(projection->>'averageCompletionPercent')::numeric then
        insert into sadhana_xp.unlocks(customer_id,code,configuration_id,definition,xp_at_unlock,consistency_at_unlock,average_at_unlock)
          values(c,item->>'code',cfg.id,item,(projection->>'lifetimeXp')::bigint,(projection->>'consistencyDays')::integer,(projection->>'averageCompletionPercent')::numeric) on conflict(customer_id,code) do nothing;
      end if;
    end loop;
end $$;

create function public.record_sadhana_completion(p_firebase_uid text,p_evidence_id uuid)
returns void language plpgsql security definer set search_path=pg_catalog as $$
declare c uuid; a sadhana_xp.accounts%rowtype; e sadhana_xp.evidence%rowtype; day date;
begin
  select id into c from public.users where firebase_uid=p_firebase_uid;
  select * into strict a from sadhana_xp.accounts where customer_id=c for update;
  select * into strict e from sadhana_xp.evidence where id=p_evidence_id and customer_id=c;
  if e.category='scripture_reading' then raise exception 'Trusted reading completion infrastructure unavailable'; end if;
  if e.measured/e.target < (case when e.category='mantra' then 0.8 else 1 end) then raise exception 'Verified practice incomplete'; end if;
  if exists(select 1 from sadhana_xp.completions where evidence_id=e.id) then return; end if;
  day:=(e.verified_at at time zone a.timezone)::date;
  insert into sadhana_xp.completions values(e.id,c,e.category,a.timezone,day,now());
  insert into sadhana_xp.daily(customer_id,local_date,completion,complete) values(c,day,0,false) on conflict do nothing;
  -- Compute all columns in one update so formula constraints hold at every statement.
  update sadhana_xp.daily d set meditation=q.m,japa=q.j,mantra=q.n,gratitude=q.g,
    completion=q.score,complete=q.score>=60
  from (select m,j,n,g,35*m::int+35*j::int+20*n::int+10*g::int score from
    (select bool_or(category='meditation') m,bool_or(category='japa') j,
      bool_or(category='mantra') n,bool_or(category='gratitude') g
     from sadhana_xp.completions where customer_id=c and local_date=day) flags) q
  where d.customer_id=c and d.local_date=day;
  perform sadhana_xp.refresh_progress(c,day);
end $$;

create function public.adjust_sadhana_xp(p_transaction uuid,p_delta bigint,p_reason text,p_idempotency_key uuid)
returns uuid language plpgsql security definer set search_path=pg_catalog as $$
declare a uuid; c uuid; z text; v uuid; before_balance bigint; prior sadhana_xp.ledger%rowtype;
begin
  a:=sadhana_xp.admin_actor(true,true);
  if p_idempotency_key is null or p_delta is null or p_delta=0 or coalesce(length(btrim(p_reason)),0)<20 then raise exception 'Unique key and meaningful correction reason required'; end if;
  select customer_id into c from sadhana_xp.ledger where id=p_transaction;
  if c is null then raise exception 'Valid target transaction required'; end if;
  select timezone,balance into strict z,before_balance from sadhana_xp.accounts where customer_id=c for update;
  select * into prior from sadhana_xp.ledger where adjustment_key=p_idempotency_key;
  if prior.id is not null then
    if prior.adjustment_of is distinct from p_transaction or prior.xp_amount<>p_delta or prior.reference<>p_reason or prior.admin_id<>a then raise exception 'Adjustment idempotency conflict'; end if;
    return prior.id;
  end if;
  insert into sadhana_xp.ledger(customer_id,kind,xp_amount,timezone,local_date,reference,adjustment_of,admin_id,adjustment_key,balance_before,balance_after)
    values(c,'adjustment',p_delta,z,(now() at time zone z)::date,p_reason,p_transaction,a,p_idempotency_key,before_balance,before_balance+p_delta) returning id into v;
  update sadhana_xp.accounts set balance=balance+p_delta where customer_id=c;
  insert into sadhana_xp.admin_audit(admin_id,action,detail) values(a,'xp_adjustment',jsonb_build_object('transactionId',v,'targetTransaction',p_transaction,'reason',p_reason,'beforeBalance',before_balance,'afterBalance',before_balance+p_delta,'idempotencyKey',p_idempotency_key));
  return v;
end $$;

revoke all on all functions in schema sadhana_xp from public,anon,authenticated,service_role;
revoke all on function public.draft_sadhana_xp_configuration(jsonb,timestamptz),public.publish_sadhana_xp_configuration(uuid,bigint),public.set_sadhana_xp_enabled(boolean,text),public.adjust_sadhana_xp(uuid,bigint,text,uuid) from public,anon,authenticated,service_role;
grant execute on function public.draft_sadhana_xp_configuration(jsonb,timestamptz),public.publish_sadhana_xp_configuration(uuid,bigint),public.set_sadhana_xp_enabled(boolean,text),public.adjust_sadhana_xp(uuid,bigint,text,uuid) to authenticated;
revoke all on function public.record_sadhana_completion(text,uuid),public.initialize_sadhana_xp_customer(text,text,bigint,integer,text),public.attest_sadhana_xp_source(text,text,uuid,uuid,text,text,numeric,numeric,jsonb,text),public.award_sadhana_xp(text,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.record_sadhana_completion(text,uuid),public.initialize_sadhana_xp_customer(text,text,bigint,integer,text),public.attest_sadhana_xp_source(text,text,uuid,uuid,text,text,numeric,numeric,jsonb,text),public.award_sadhana_xp(text,uuid,uuid) to service_role;

-- Source: 027_sadhana_xp_reads.sql
-- REVIEW ONLY. All new reads are scoped RPCs; no reflection columns are queried.
create function sadhana_xp.customer_report(p_customer uuid,p_from date,p_through date,p_category text,p_page integer)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog as $$
declare a sadhana_xp.accounts%rowtype; cfg sadhana_xp.configurations%rowtype; today date; result jsonb;
begin
  if p_from is null or p_through is null or p_from>p_through or p_through-p_from>366 or p_page is null or p_page not between 1 and 10000
    or (p_category is not null and p_category not in ('meditation','japa','mantra','gratitude','scripture_reading')) then raise exception 'Invalid report filters'; end if;
  select * into a from sadhana_xp.accounts where customer_id=p_customer;
  if a.customer_id is null then return jsonb_build_object('available',false,'reason','Customer history is not reconciled'); end if;
  today:=(now() at time zone a.timezone)::date;
  select * into cfg from sadhana_xp.configurations where status='published' and effective_at<=now() order by effective_at desc limit 1;
  select jsonb_build_object('available',true,'customerId',p_customer,'timezone',a.timezone,'asOf',now(),
    'lifetimeXp',a.balance,'historyStartDate',a.history_start,'highestEarnedLevel',a.highest_level,
    'currentLevel',sadhana_xp.progress(p_customer,coalesce(cfg.document,'{"averageWindowDays":30,"levels":[]}'::jsonb),today)->'currentLevel',
    'progress',sadhana_xp.progress(p_customer,coalesce(cfg.document,'{"averageWindowDays":30,"levels":[]}'::jsonb),today),
    'todayXp',coalesce(sum(xp_amount) filter(where local_date=today),0),
    'weekXp',coalesce(sum(xp_amount) filter(where local_date>=date_trunc('week',today::timestamp)::date and local_date<=today),0),
    'monthXp',coalesce(sum(xp_amount) filter(where local_date>=date_trunc('month',today::timestamp)::date and local_date<=today),0)) into result
    from sadhana_xp.ledger where customer_id=p_customer and kind='award' and (p_category is null or category=p_category);
  return result || jsonb_build_object(
    'activityXp',(select coalesce(jsonb_agg(jsonb_build_object('category',cat,'xp',coalesce(xp,0)) order by cat),'[]')
      from unnest(array['meditation','japa','mantra','gratitude','scripture_reading']) cat
      left join (select category,sum(xp_amount) xp from sadhana_xp.ledger where customer_id=p_customer and kind='award'
        and local_date between p_from and p_through group by category) q on q.category=cat where p_category is null or cat=p_category),
    'transactions',(select coalesce(jsonb_agg(to_jsonb(q) order by q.created_at desc,q.id),'[]') from (
      select l.*,e.source_kind,e.source_id,(select min(r.idempotency_key::text) from sadhana_xp.requests r where r.ledger_id=l.id) idempotency_key
      from sadhana_xp.ledger l left join sadhana_xp.evidence e on e.id=l.evidence_id where l.customer_id=p_customer
      and l.local_date between p_from and p_through and (p_category is null or l.category=p_category)
      order by l.created_at desc,l.id limit 25 offset (p_page-1)*25) q),
    'transactionCount',(select count(*) from sadhana_xp.ledger where customer_id=p_customer and local_date between p_from and p_through and (p_category is null or category=p_category)),
    'scriptureXp',(select coalesce(jsonb_agg(to_jsonb(q)),'[]') from (
      select scripture_id,sum(xp_amount) xp from (
        select distinct r.scripture_id,l.id,l.xp_amount from sadhana_xp.reading_claims r join sadhana_xp.ledger l on l.id=r.ledger_id
        where l.customer_id=p_customer and l.local_date between p_from and p_through
          and (p_category is null or p_category='scripture_reading')) x group by scripture_id) q),
    'achievements',(select coalesce(jsonb_agg(to_jsonb(u) order by u.created_at,u.id),'[]') from sadhana_xp.unlocks u where customer_id=p_customer),
    'attempts',(select coalesce(jsonb_agg(to_jsonb(q) order by q.created_at desc,q.id),'[]') from (
      select t.* from sadhana_xp.attempts t left join sadhana_xp.evidence e on e.id=t.source_id where t.customer_id=p_customer
        and (t.created_at at time zone a.timezone)::date between p_from and p_through and (p_category is null or e.category=p_category)
      order by t.created_at desc,t.id limit 25 offset (p_page-1)*25) q),
    'daily',(select coalesce(jsonb_agg(to_jsonb(d) order by d.local_date),'[]') from sadhana_xp.daily d where customer_id=p_customer and local_date between p_from and p_through)
  );
end $$;
create function public.read_customer_sadhana_xp(p_verified_firebase_uid text,p_from date,p_through date,p_category text default null,p_page integer default 1)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog as $$
declare c uuid;
begin
  select id into c from public.users where firebase_uid=p_verified_firebase_uid;
  if c is null then raise exception 'Verified customer not found'; end if;
  return sadhana_xp.customer_report(c,p_from,p_through,p_category,p_page);
end $$;
create function public.admin_read_customer_sadhana_xp(p_firebase_uid text,p_from date,p_through date,p_category text default null,p_page integer default 1)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog as $$
begin
  perform sadhana_xp.admin_actor();
  return public.read_customer_sadhana_xp(p_firebase_uid,p_from,p_through,p_category,p_page);
end $$;
create function public.admin_sadhana_xp_analytics(p_from date,p_through date,p_category text default null,p_firebase_uid text default null)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog as $$
declare c uuid;
begin
  perform sadhana_xp.admin_actor();
  if p_from is null or p_through is null or p_from>p_through or p_through-p_from>366
    or (p_category is not null and p_category not in ('meditation','japa','mantra','gratitude','scripture_reading')) then raise exception 'Invalid analytics filters'; end if;
  if p_firebase_uid is not null then
    select id into c from public.users where firebase_uid=p_firebase_uid;
    if c is null then raise exception 'Customer not found'; end if;
  end if;
  return (with filtered as (
    select * from sadhana_xp.ledger where kind='award' and local_date between p_from and p_through
      and (p_category is null or category=p_category) and (c is null or customer_id=c)
  ) select jsonb_build_object('asOf',now(),'dateBasis','persisted customer local date',
    'distributedXp',coalesce(sum(xp_amount),0),
    'activities',(select coalesce(jsonb_agg(to_jsonb(q)),'[]') from (select category,sum(xp_amount) xp from filtered group by category) q),
    'daily',(select coalesce(jsonb_agg(to_jsonb(q) order by q.period),'[]') from (select local_date period,sum(xp_amount) xp from filtered group by 1) q),
    'weekly',(select coalesce(jsonb_agg(to_jsonb(q) order by q.period),'[]') from (select date_trunc('week',local_date::timestamp)::date period,sum(xp_amount) xp from filtered group by 1) q),
    'monthly',(select coalesce(jsonb_agg(to_jsonb(q) order by q.period),'[]') from (select date_trunc('month',local_date::timestamp)::date period,sum(xp_amount) xp from filtered group by 1) q),
    'topCustomers',(select coalesce(jsonb_agg(to_jsonb(q) order by q.xp desc,q.customer_id),'[]') from (select customer_id,sum(xp_amount) xp from filtered group by customer_id order by xp desc,customer_id limit 100) q),
    'levels',(select coalesce(jsonb_agg(to_jsonb(q)),'[]') from (select highest_level,count(*) customers from sadhana_xp.accounts where c is null or customer_id=c group by highest_level) q),
    'attemptCounts',(select coalesce(jsonb_agg(to_jsonb(q)),'[]') from (
      select t.status,t.code,count(*) attempts from sadhana_xp.attempts t join sadhana_xp.accounts a on a.customer_id=t.customer_id
      left join sadhana_xp.evidence e on e.id=t.source_id
      where (t.created_at at time zone a.timezone)::date between p_from and p_through and (c is null or t.customer_id=c)
      and (p_category is null or e.category=p_category) group by t.status,t.code) q)
  ) from filtered);
end $$;
create function public.admin_read_sadhana_xp_configuration()
returns jsonb language plpgsql stable security definer set search_path=pg_catalog as $$
begin
  perform sadhana_xp.admin_actor();
  return jsonb_build_object('control',(select to_jsonb(c) from sadhana_xp.control c where id=1),
    'versions',(select coalesce(jsonb_agg(to_jsonb(c) order by version desc),'[]') from sadhana_xp.configurations c),
    'audit',(select coalesce(jsonb_agg(to_jsonb(a) order by created_at desc,id),'[]') from sadhana_xp.admin_audit a));
end $$;
create function public.read_active_sadhana_xp_configuration()
returns jsonb language sql stable security definer set search_path=pg_catalog as $$
  select jsonb_build_object('version',version,'id',id,'effectiveAt',effective_at,'document',document)
    from sadhana_xp.configurations where status='published' and effective_at<=now() order by effective_at desc limit 1
$$;
revoke all on all functions in schema sadhana_xp from public,anon,authenticated,service_role;
revoke all on function public.read_customer_sadhana_xp(text,date,date,text,integer),public.read_active_sadhana_xp_configuration() from public,anon,authenticated,service_role;
grant execute on function public.read_customer_sadhana_xp(text,date,date,text,integer),public.read_active_sadhana_xp_configuration() to service_role;
revoke all on function public.admin_read_customer_sadhana_xp(text,date,date,text,integer),public.admin_sadhana_xp_analytics(date,date,text,text),public.admin_read_sadhana_xp_configuration() from public,anon,authenticated,service_role;
grant execute on function public.admin_read_customer_sadhana_xp(text,date,date,text,integer),public.admin_sadhana_xp_analytics(date,date,text,text),public.admin_read_sadhana_xp_configuration() to authenticated;


-- Customer extension. No public.users grants or policies are changed.
-- Existing Admin 025-027 installations need this extension reviewed separately;
-- the full bundle intentionally fails on existing objects instead of overwriting them.
create function public.read_customer_xp_summary(p_firebase_uid text)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog as $$
declare c uuid; a sadhana_xp.accounts%rowtype; cfg sadhana_xp.configurations%rowtype;
  day date; projection jsonb; current_level jsonb; next_level jsonb; d sadhana_xp.daily%rowtype;
  streaks jsonb; level_no integer;
begin
  select id into strict c from public.users where firebase_uid=p_firebase_uid;
  select * into a from sadhana_xp.accounts where customer_id=c;
  if a.customer_id is null then return jsonb_build_object('available',false,'reason','Your saved XP history is awaiting reconciliation.'); end if;
  select * into cfg from sadhana_xp.configurations where status='published' and effective_at<=now() order by effective_at desc limit 1;
  if cfg.id is null then return jsonb_build_object('available',false,'reason','XP configuration has not been published yet.'); end if;
  day:=(now() at time zone a.timezone)::date;
  projection:=sadhana_xp.progress(c,cfg.document,day);
  level_no:=(projection->>'currentLevel')::integer;
  current_level:=cfg.document->'levels'->(level_no-1);
  next_level:=cfg.document->'levels'->level_no;
  select * into d from sadhana_xp.daily where customer_id=c and local_date=day;
  -- Gaps form islands. Current streak survives an unfinished today, but not a missed yesterday.
  with kinds as (select unnest(array['meditation','japa','mantra','gratitude','sadhana']) category),
  dates as (
    select k.category,x.local_date, x.local_date-row_number() over(partition by k.category order by x.local_date)::integer island
    from kinds k join sadhana_xp.daily x on x.customer_id=c and x.local_date<=day
      and case when k.category='sadhana' then x.complete else (to_jsonb(x)->>k.category)::boolean end
  ), runs as (select category,count(*) n,max(local_date) last_day from dates group by category,island)
  select jsonb_agg(jsonb_build_object('category',k.category,'current',coalesce(q.current,0),'longest',coalesce(q.longest,0)) order by k.category)
    into streaks from kinds k left join (select category,max(n) longest,max(n) filter(where last_day>=day-1) current from runs group by category) q using(category);
  return jsonb_build_object('available',true,'customerId',c,'asOf',now(),'timezone',a.timezone,'totalXp',a.balance,
    'level',jsonb_build_object('number',level_no,'name',current_level->>'name','nextName',next_level->>'name',
      'remainingXp',greatest(0,coalesce((next_level->>'requiredXp')::bigint,a.balance)-a.balance),
      'progressPercent',case when next_level is null then 100 else greatest(0,least(100,round(100.0*(a.balance-(current_level->>'requiredXp')::bigint)/nullif((next_level->>'requiredXp')::bigint-(current_level->>'requiredXp')::bigint,0)))) end),
    'daily',jsonb_build_object('date',day,'completionPercent',coalesce(d.completion,0),'complete',coalesce(d.complete,false),
      'meditation',coalesce(d.meditation,false),'japa',coalesce(d.japa,false),'mantra',coalesce(d.mantra,false),'gratitude',coalesce(d.gratitude,false)),
    'streaks',streaks,
    'achievements',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'name',definition->>'name','unlockedAt',created_at) order by created_at desc),'[]') from sadhana_xp.unlocks where customer_id=c),
    'recent',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'category',category,'kind',kind,'xp',xp_amount,'createdAt',created_at) order by created_at desc,id),'[]') from (select * from sadhana_xp.ledger where customer_id=c order by created_at desc,id limit 20) recent));
end $$;

-- Service-only, all-or-nothing orchestration. The caller has verified Firebase and
-- source measurement provenance. SQL independently rechecks persisted ownership.
create function public.finalize_customer_sadhana_xp(p_firebase_uid text,p_source_kind text,p_source_id uuid,
  p_practice_id uuid,p_category text,p_method text,p_measured numeric,p_target numeric,
  p_verifier_version text,p_idempotency_key uuid)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare c uuid; e uuid; result jsonb; a sadhana_xp.accounts%rowtype; d sadhana_xp.daily%rowtype;
  projection jsonb; level_name_value text; day date; n integer; streak integer; longest integer;
begin
  if p_category not in ('meditation','japa') or p_category is null then
    raise exception 'Trusted source verifier unavailable';
  end if;
  select id into strict c from public.users where firebase_uid=p_firebase_uid;
  select * into strict a from sadhana_xp.accounts where customer_id=c for update;
  -- Ambiguous legacy Firebase rows must be reconciled, never updated en masse.
  select count(*) into n from public.sadhana_progress where firebase_uid=p_firebase_uid;
  if n>1 then raise exception 'Duplicate legacy progress owners require reconciliation'; end if;
  e:=public.attest_sadhana_xp_source(p_firebase_uid,p_source_kind,p_source_id,p_practice_id,p_category,p_method,p_measured,p_target,'[]',p_verifier_version);
  perform public.record_sadhana_completion(p_firebase_uid,e);
  result:=public.award_sadhana_xp(p_firebase_uid,e,p_idempotency_key);
  if result->>'status' is distinct from 'confirmed' then
    -- Raising rolls evidence, daily state and awards back together.
    raise exception '%',coalesce(result->>'code','XP_AWARD_FAILED');
  end if;
  select * into strict a from sadhana_xp.accounts where customer_id=c;
  day:=(now() at time zone a.timezone)::date;
  select * into d from sadhana_xp.daily where customer_id=c and local_date=day;
  projection:=public.read_customer_xp_summary(p_firebase_uid);
  level_name_value:=projection->'level'->>'name';
  select (x->>'current')::integer,(x->>'longest')::integer into streak,longest from jsonb_array_elements(projection->'streaks') x where x->>'category'='sadhana';
  -- user_id is nullable in the supplied schema. Never put public.users.id into it.
  if n=0 then insert into public.sadhana_progress(firebase_uid) values(p_firebase_uid); end if;
  update public.sadhana_progress set current_xp=a.balance,total_xp=a.balance,level_number=a.highest_level,
    highest_level=greatest(highest_level,a.highest_level),level_name=level_name_value,
    today_date=day,today_meditation_done=coalesce(d.meditation,false),today_japa_done=coalesce(d.japa,false),
    today_mantra_done=coalesce(d.mantra,false),today_gratitude_done=coalesce(d.gratitude,false),
    completion_percentage=coalesce(d.completion,0),today_completion_percentage=coalesce(d.completion,0),today_perfect_day=coalesce(d.completion=100,false),
    today_xp=(select coalesce(sum(xp_amount),0) from sadhana_xp.ledger where customer_id=c and kind='award' and local_date=day),
    current_streak=streak,longest_streak=greatest(longest_streak,longest),
    last_completed_date=(select max(local_date) from sadhana_xp.daily where customer_id=c and complete),updated_at=now()
    where firebase_uid=p_firebase_uid;
  return result||jsonb_build_object('summary',projection);
end $$;
revoke all on function public.read_customer_xp_summary(text),public.finalize_customer_sadhana_xp(text,text,uuid,uuid,text,text,numeric,numeric,text,uuid) from public,anon,authenticated,service_role;
grant execute on function public.read_customer_xp_summary(text),public.finalize_customer_sadhana_xp(text,text,uuid,uuid,text,text,numeric,numeric,text,uuid) to service_role;
-- No split-write service API: the customer server must use the atomic wrapper.
revoke execute on function public.attest_sadhana_xp_source(text,text,uuid,uuid,text,text,numeric,numeric,jsonb,text),public.record_sadhana_completion(text,uuid),public.award_sadhana_xp(text,uuid,uuid) from service_role;
COMMIT;
