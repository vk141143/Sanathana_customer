-- WARNING: This schema is for context only and is not meant to be run.
-- Table order and constraints may not be valid for execution.

CREATE TABLE public.banner_images (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  image_url text NOT NULL,
  is_active boolean DEFAULT false,
  created_at timestamp with time zone DEFAULT now(),
  updated_at timestamp with time zone DEFAULT now(),
  CONSTRAINT banner_images_pkey PRIMARY KEY (id)
);
CREATE TABLE public.daily_quotes (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  sanskrit text NOT NULL,
  source text NOT NULL DEFAULT ''::text,
  is_active boolean DEFAULT false,
  created_at timestamp with time zone DEFAULT now(),
  updated_at timestamp with time zone DEFAULT now(),
  title text NOT NULL DEFAULT ''::text,
  CONSTRAINT daily_quotes_pkey PRIMARY KEY (id)
);
CREATE TABLE public.users (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  firebase_uid text UNIQUE,
  full_name text NOT NULL,
  email text NOT NULL UNIQUE,
  mobile text DEFAULT ''::text,
  avatar_url text DEFAULT ''::text,
  day_streak integer DEFAULT 0,
  books_read integer DEFAULT 0,
  events_count integer DEFAULT 0,
  chant_count integer DEFAULT 108,
  bookmarks ARRAY DEFAULT '{}'::text[],
  created_at timestamp with time zone DEFAULT now(),
  updated_at timestamp with time zone DEFAULT now(),
  password_hash text,
  email_verified boolean NOT NULL DEFAULT false,
  CONSTRAINT users_pkey PRIMARY KEY (id)
);
CREATE TABLE public.emotions (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  name text NOT NULL,
  tagline text,
  card_image_url text,
  banner_image_url text,
  outside_image_url text,
  gita_sanskrit text,
  gita_reference text,
  gita_transliteration text,
  gita_translation text,
  gita_image_url text,
  what_it_means text,
  means_image_url text,
  example_text text,
  example_image_url text,
  how_to_overcome jsonb DEFAULT '[]'::jsonb,
  mantra_sanskrit text,
  mantra_transliteration text,
  mantra_meaning text,
  mantra_image_url text,
  is_active boolean DEFAULT true,
  sort_order integer DEFAULT 0,
  created_at timestamp with time zone DEFAULT now(),
  CONSTRAINT emotions_pkey PRIMARY KEY (id)
);
CREATE TABLE public.sadhana_progress (
  id uuid NOT NULL DEFAULT uuid_generate_v4(),
  user_id uuid UNIQUE,
  current_xp integer NOT NULL DEFAULT 0,
  level_number smallint NOT NULL DEFAULT 1,
  level_name text NOT NULL DEFAULT 'Temple Entrance'::text,
  current_streak integer NOT NULL DEFAULT 0,
  longest_streak integer NOT NULL DEFAULT 0,
  last_completed_date date,
  today_date date NOT NULL DEFAULT CURRENT_DATE,
  today_meditation_done boolean NOT NULL DEFAULT false,
  today_japa_done boolean NOT NULL DEFAULT false,
  today_mantra_done boolean NOT NULL DEFAULT false,
  today_gratitude_done boolean NOT NULL DEFAULT false,
  completion_percentage smallint NOT NULL DEFAULT 0,
  total_meditation_sessions integer NOT NULL DEFAULT 0,
  total_meditation_minutes integer NOT NULL DEFAULT 0,
  total_japa_count integer NOT NULL DEFAULT 0,
  total_mantra_sessions integer NOT NULL DEFAULT 0,
  total_audio_minutes integer NOT NULL DEFAULT 0,
  total_gratitude_entries integer NOT NULL DEFAULT 0,
  milestones_achieved ARRAY NOT NULL DEFAULT '{}'::integer[],
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  firebase_uid text UNIQUE,
  today_xp integer NOT NULL DEFAULT 0,
  today_completion_percentage smallint NOT NULL DEFAULT 0,
  today_perfect_day boolean NOT NULL DEFAULT false,
  total_xp integer NOT NULL DEFAULT 0,
  highest_level smallint NOT NULL DEFAULT 1,
  available_freezes integer NOT NULL DEFAULT 0,
  used_freezes integer NOT NULL DEFAULT 0,
  last_freeze_date date,
  CONSTRAINT sadhana_progress_pkey PRIMARY KEY (id),
  CONSTRAINT sadhana_progress_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id),
  CONSTRAINT sadhana_progress_firebase_uid_fkey FOREIGN KEY (firebase_uid) REFERENCES public.users(firebase_uid)
);
CREATE TABLE public.sadhana_practice_log (
  id uuid NOT NULL DEFAULT uuid_generate_v4(),
  user_id uuid NOT NULL,
  practice_type text NOT NULL CHECK (practice_type = ANY (ARRAY['meditation'::text, 'japa'::text, 'mantra'::text, 'gratitude'::text])),
  xp_awarded integer NOT NULL DEFAULT 0,
  duration_minutes integer,
  japa_count integer,
  listen_ratio numeric,
  level_at_time smallint NOT NULL DEFAULT 1,
  logged_at timestamp with time zone NOT NULL DEFAULT now(),
  firebase_uid text,
  meditation_session_id uuid,
  CONSTRAINT sadhana_practice_log_pkey PRIMARY KEY (id),
  CONSTRAINT sadhana_practice_log_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id),
  CONSTRAINT sadhana_practice_log_firebase_uid_fkey FOREIGN KEY (firebase_uid) REFERENCES public.users(firebase_uid),
  CONSTRAINT sadhana_practice_log_meditation_session_fkey FOREIGN KEY (meditation_session_id) REFERENCES public.user_meditation_sessions(id)
);
CREATE TABLE public.sadhana_milestones (
  id uuid NOT NULL DEFAULT uuid_generate_v4(),
  user_id uuid NOT NULL,
  streak_days integer NOT NULL,
  achieved_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT sadhana_milestones_pkey PRIMARY KEY (id),
  CONSTRAINT sadhana_milestones_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id)
);
CREATE TABLE public.admin_users (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  full_name text NOT NULL DEFAULT ''::text,
  email text NOT NULL UNIQUE,
  mobile text DEFAULT ''::text,
  role text NOT NULL DEFAULT 'viewer'::text CHECK (role = ANY (ARRAY['super_admin'::text, 'editor'::text, 'viewer'::text])),
  password_hash text DEFAULT ''::text,
  is_active boolean NOT NULL DEFAULT false,
  created_at timestamp with time zone DEFAULT now(),
  updated_at timestamp with time zone DEFAULT now(),
  auth_user_id uuid,
  CONSTRAINT admin_users_pkey PRIMARY KEY (id),
  CONSTRAINT admin_users_auth_user_id_fkey FOREIGN KEY (auth_user_id) REFERENCES auth.users(id)
);
CREATE TABLE public.quote_schedules (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  title text NOT NULL DEFAULT ''::text,
  sloka text NOT NULL DEFAULT ''::text,
  source text DEFAULT ''::text,
  meaning text DEFAULT ''::text,
  language text DEFAULT 'Sanskrit'::text,
  image_url text DEFAULT ''::text,
  scheduled_date date NOT NULL,
  scheduled_time time without time zone NOT NULL,
  scheduled_datetime timestamp with time zone NOT NULL UNIQUE,
  day_name text NOT NULL,
  status text NOT NULL DEFAULT 'scheduled'::text CHECK (status = ANY (ARRAY['scheduled'::text, 'published'::text, 'expired'::text])),
  published_at timestamp with time zone,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT quote_schedules_pkey PRIMARY KEY (id)
);
CREATE TABLE public.notifications (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  title text NOT NULL DEFAULT ''::text,
  body text NOT NULL DEFAULT ''::text,
  target_type text NOT NULL DEFAULT 'all'::text CHECK (target_type = ANY (ARRAY['all'::text, 'individual'::text])),
  target_user_ids ARRAY DEFAULT '{}'::uuid[],
  sent_at timestamp with time zone DEFAULT now(),
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  image_url text,
  destination text CHECK (destination IS NULL OR (destination = ANY (ARRAY['home'::text, 'library'::text, 'music'::text, 'festivals'::text, 'sadhana'::text, 'explore'::text]))),
  status text CHECK (status IS NULL OR (status = ANY (ARRAY['sending'::text, 'accepted'::text, 'partial'::text, 'failed'::text]))),
  accepted_count integer NOT NULL DEFAULT 0,
  failure_count integer NOT NULL DEFAULT 0,
  idempotency_key uuid,
  CONSTRAINT notifications_pkey PRIMARY KEY (id)
);
CREATE TABLE public.albums (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  title text NOT NULL DEFAULT ''::text,
  artist text DEFAULT ''::text,
  description text DEFAULT ''::text,
  cover_url text DEFAULT ''::text,
  status text NOT NULL DEFAULT 'Draft'::text CHECK (status = ANY (ARRAY['Draft'::text, 'Premium'::text, 'Public'::text])),
  track_count integer NOT NULL DEFAULT 0,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  slug text NOT NULL,
  category text NOT NULL DEFAULT ''::text,
  cover_image_key text NOT NULL DEFAULT ''::text,
  display_order integer NOT NULL DEFAULT 0,
  is_featured boolean NOT NULL DEFAULT false,
  CONSTRAINT albums_pkey PRIMARY KEY (id)
);
CREATE TABLE public.audio_tracks (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  title text NOT NULL DEFAULT ''::text,
  artist text DEFAULT ''::text,
  album_id uuid,
  language text DEFAULT 'Sanskrit'::text,
  duration text DEFAULT '0:00'::text,
  is_premium boolean NOT NULL DEFAULT false,
  audio_url text DEFAULT ''::text,
  status text NOT NULL DEFAULT 'Active'::text CHECK (status = ANY (ARRAY['Active'::text, 'Draft'::text])),
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  source_youtube_url text,
  source_channel_name text,
  source_description text,
  track_type text NOT NULL DEFAULT 'other'::text CHECK (track_type = ANY (ARRAY['guided_meditation'::text, 'breathing'::text, 'instrumental_ambient'::text, 'mantra_meditation'::text, 'sleep_relaxation'::text, 'other'::text])),
  audio_file_key text NOT NULL DEFAULT ''::text,
  thumbnail_url text,
  thumbnail_key text,
  duration_seconds integer CHECK (duration_seconds IS NULL OR duration_seconds >= 0),
  display_order integer NOT NULL DEFAULT 0,
  short_description text NOT NULL DEFAULT ''::text,
  CONSTRAINT audio_tracks_pkey PRIMARY KEY (id),
  CONSTRAINT audio_tracks_album_id_fkey FOREIGN KEY (album_id) REFERENCES public.albums(id)
);
CREATE TABLE public.support_tickets (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  title text NOT NULL DEFAULT ''::text,
  description text NOT NULL DEFAULT ''::text,
  status text NOT NULL DEFAULT 'Open'::text CHECK (status = ANY (ARRAY['Open'::text, 'In Progress'::text, 'Resolved'::text, 'Closed'::text])),
  admin_reply text,
  user_name text NOT NULL DEFAULT ''::text,
  user_email text NOT NULL DEFAULT ''::text,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT support_tickets_pkey PRIMARY KEY (id)
);
CREATE TABLE public.festivals (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  name text NOT NULL DEFAULT ''::text,
  alternate_name text DEFAULT ''::text,
  festival_type text NOT NULL DEFAULT 'Major Festival'::text CHECK (festival_type = ANY (ARRAY['Major Festival'::text, 'Ekadashi'::text, 'Purnima'::text, 'Amavasya'::text, 'Jayanti'::text, 'Vrata'::text, 'Utsava'::text, 'Other'::text])),
  short_description text DEFAULT ''::text,
  description text DEFAULT ''::text,
  festival_date date,
  tithi text DEFAULT ''::text,
  paksha text DEFAULT ''::text CHECK (paksha = ANY (ARRAY[''::text, 'Shukla Paksha'::text, 'Krishna Paksha'::text])),
  tithi_start text DEFAULT ''::text,
  tithi_end text DEFAULT ''::text,
  nakshatra text DEFAULT ''::text,
  yoga text DEFAULT ''::text,
  karana text DEFAULT ''::text,
  story_url text DEFAULT ''::text,
  story_storage_key text DEFAULT ''::text,
  puja_url text DEFAULT ''::text,
  puja_storage_key text DEFAULT ''::text,
  status text NOT NULL DEFAULT 'Draft'::text CHECK (status = ANY (ARRAY['Draft'::text, 'Published'::text, 'Archived'::text])),
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  banner_url text NOT NULL DEFAULT ''::text,
  banner_storage_key text NOT NULL DEFAULT ''::text,
  nakshatra_start text NOT NULL DEFAULT ''::text,
  nakshatra_end text NOT NULL DEFAULT ''::text,
  story_audio_url text NOT NULL DEFAULT ''::text,
  story_audio_key text NOT NULL DEFAULT ''::text,
  story_video_url text NOT NULL DEFAULT ''::text,
  story_video_key text NOT NULL DEFAULT ''::text,
  slug text NOT NULL UNIQUE,
  primary_deity text DEFAULT ''::text,
  tradition text DEFAULT 'general'::text CHECK (tradition = ANY (ARRAY['vaishnava'::text, 'shaiva'::text, 'shakta'::text, 'smarta'::text, 'general'::text, 'other'::text])),
  cover_media_id uuid,
  is_active boolean NOT NULL DEFAULT true,
  associated_deities jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_by uuid,
  wizard_state jsonb NOT NULL DEFAULT '{}'::jsonb,
  CONSTRAINT festivals_pkey PRIMARY KEY (id),
  CONSTRAINT festivals_cover_media_id_fkey FOREIGN KEY (cover_media_id) REFERENCES public.festival_media(id)
);
CREATE TABLE public.festival_media (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  festival_id uuid NOT NULL,
  media_type text NOT NULL DEFAULT 'image'::text CHECK (media_type = ANY (ARRAY['image'::text, 'audio'::text, 'video'::text, 'story_json'::text, 'puja_json'::text, 'banner'::text, 'gallery'::text, 'notification'::text])),
  storage_key text NOT NULL DEFAULT ''::text,
  public_url text NOT NULL DEFAULT ''::text,
  file_name text DEFAULT ''::text,
  mime_type text DEFAULT ''::text,
  file_size bigint DEFAULT 0,
  display_order integer NOT NULL DEFAULT 0,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  occurrence_id uuid,
  title text DEFAULT ''::text,
  description text DEFAULT ''::text,
  language_code text DEFAULT ''::text,
  alt_text text DEFAULT ''::text,
  caption text DEFAULT ''::text,
  sort_order integer DEFAULT 0,
  is_cover boolean DEFAULT false,
  duration_seconds integer,
  created_by uuid,
  r2_key text DEFAULT ''::text,
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT festival_media_pkey PRIMARY KEY (id),
  CONSTRAINT festival_media_occurrence_id_fkey FOREIGN KEY (occurrence_id) REFERENCES public.festival_occurrences(id),
  CONSTRAINT festival_media_festival_id_fkey FOREIGN KEY (festival_id) REFERENCES public.festivals(id)
);
CREATE TABLE public.festival_settings (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  festival_id uuid NOT NULL UNIQUE,
  show_on_home boolean NOT NULL DEFAULT false,
  is_featured boolean NOT NULL DEFAULT false,
  priority integer NOT NULL DEFAULT 0,
  show_from date,
  show_until date,
  show_in_calendar boolean NOT NULL DEFAULT true,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT festival_settings_pkey PRIMARY KEY (id),
  CONSTRAINT festival_settings_festival_id_fkey FOREIGN KEY (festival_id) REFERENCES public.festivals(id)
);
CREATE TABLE public.content_categories (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  name text NOT NULL,
  slug text NOT NULL UNIQUE,
  type text NOT NULL DEFAULT 'Scripture'::text,
  description text NOT NULL DEFAULT ''::text,
  status text NOT NULL DEFAULT 'Draft'::text CHECK (status = ANY (ARRAY['Draft'::text, 'Published'::text, 'Archived'::text])),
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT content_categories_pkey PRIMARY KEY (id)
);
CREATE TABLE public.content_chapters (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  category_id uuid NOT NULL,
  chapter_number integer NOT NULL CHECK (chapter_number > 0),
  name text NOT NULL,
  description text NOT NULL DEFAULT ''::text,
  status text NOT NULL DEFAULT 'Draft'::text CHECK (status = ANY (ARRAY['Draft'::text, 'Published'::text, 'Archived'::text])),
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT content_chapters_pkey PRIMARY KEY (id),
  CONSTRAINT content_chapters_category_id_fkey FOREIGN KEY (category_id) REFERENCES public.content_categories(id)
);
CREATE TABLE public.content_verses (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  chapter_id uuid NOT NULL,
  verse_number integer NOT NULL CHECK (verse_number > 0),
  content_id text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'Draft'::text CHECK (status = ANY (ARRAY['Draft'::text, 'Published'::text, 'Archived'::text])),
  available_languages ARRAY NOT NULL DEFAULT '{}'::text[],
  core_r2_path text NOT NULL,
  language_r2_paths jsonb NOT NULL DEFAULT '{}'::jsonb,
  version integer NOT NULL DEFAULT 1,
  updated_by text,
  is_deleted boolean NOT NULL DEFAULT false,
  audio_status text NOT NULL DEFAULT 'not_generated'::text CHECK (audio_status = ANY (ARRAY['not_generated'::text, 'generating'::text, 'available'::text, 'stale'::text, 'failed'::text])),
  audio_r2_path text,
  audio_version integer,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT content_verses_pkey PRIMARY KEY (id),
  CONSTRAINT content_verses_chapter_id_fkey FOREIGN KEY (chapter_id) REFERENCES public.content_chapters(id)
);
CREATE TABLE public.scriptures (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  name text NOT NULL,
  description text NOT NULL DEFAULT ''::text,
  cover_image_url text NOT NULL DEFAULT ''::text,
  status text NOT NULL DEFAULT 'Draft'::text CHECK (status = ANY (ARRAY['Draft'::text, 'Published'::text, 'Archived'::text])),
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT scriptures_pkey PRIMARY KEY (id)
);
CREATE TABLE public.chapters (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  scripture_id uuid NOT NULL,
  chapter_number integer NOT NULL CHECK (chapter_number > 0),
  title text NOT NULL,
  subtitle text NOT NULL DEFAULT ''::text,
  description text NOT NULL DEFAULT ''::text,
  image_url text NOT NULL DEFAULT ''::text,
  sloka_count integer NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'Draft'::text CHECK (status = ANY (ARRAY['Draft'::text, 'Published'::text, 'Archived'::text])),
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT chapters_pkey PRIMARY KEY (id),
  CONSTRAINT chapters_scripture_id_fkey FOREIGN KEY (scripture_id) REFERENCES public.scriptures(id)
);
CREATE TABLE public.slokas (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  chapter_id uuid NOT NULL,
  verse_number integer NOT NULL CHECK (verse_number > 0),
  verse_id text NOT NULL,
  json_url text NOT NULL,
  status text NOT NULL DEFAULT 'Published'::text CHECK (status = ANY (ARRAY['Draft'::text, 'Published'::text, 'Archived'::text])),
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  audio_url text CHECK (audio_url IS NULL OR char_length(audio_url) <= 2048 AND audio_url ~* '^https://'::text),
  audio_r2_key text CHECK (audio_r2_key IS NULL OR char_length(audio_r2_key) <= 512),
  audio_r2_path text,
  audio_status text NOT NULL DEFAULT 'not_uploaded'::text,
  audio_duration_seconds numeric,
  audio_file_size_bytes bigint,
  audio_updated_at timestamp with time zone,
  CONSTRAINT slokas_pkey PRIMARY KEY (id),
  CONSTRAINT slokas_chapter_id_fkey FOREIGN KEY (chapter_id) REFERENCES public.chapters(id)
);
CREATE TABLE public.festival_occurrences (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  festival_id uuid NOT NULL,
  year integer NOT NULL,
  festival_date date NOT NULL,
  tithi_name text DEFAULT ''::text,
  paksha text DEFAULT ''::text CHECK (paksha = ANY (ARRAY[''::text, 'Shukla Paksha'::text, 'Krishna Paksha'::text])),
  nakshatra_name text DEFAULT ''::text,
  yoga_name text DEFAULT ''::text,
  shubha_muhurta_start timestamp with time zone,
  shubha_muhurta_end timestamp with time zone,
  puja_time_start timestamp with time zone,
  puja_time_end timestamp with time zone,
  rahu_kalam_start timestamp with time zone,
  rahu_kalam_end timestamp with time zone,
  yamagandam_start timestamp with time zone,
  yamagandam_end timestamp with time zone,
  gulika_kalam_start timestamp with time zone,
  gulika_kalam_end timestamp with time zone,
  fasting_enabled boolean NOT NULL DEFAULT false,
  fasting_type text DEFAULT ''::text,
  parana_required boolean NOT NULL DEFAULT false,
  parana_time timestamp with time zone,
  fasting_rules text DEFAULT ''::text,
  custom_timings jsonb NOT NULL DEFAULT '[]'::jsonb,
  status text NOT NULL DEFAULT 'draft'::text CHECK (status = ANY (ARRAY['draft'::text, 'review'::text, 'published'::text, 'archived'::text])),
  created_by uuid,
  updated_by uuid,
  published_by uuid,
  published_at timestamp with time zone,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT festival_occurrences_pkey PRIMARY KEY (id),
  CONSTRAINT festival_occurrences_festival_id_fkey FOREIGN KEY (festival_id) REFERENCES public.festivals(id)
);
CREATE TABLE public.festival_content (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  festival_id uuid NOT NULL,
  occurrence_id uuid,
  festival_description text DEFAULT ''::text,
  spiritual_significance text DEFAULT ''::text,
  festival_story jsonb DEFAULT '[]'::jsonb,
  scriptural_references jsonb DEFAULT '[]'::jsonb,
  puja_name text DEFAULT ''::text,
  puja_duration_minutes integer,
  puja_description text DEFAULT ''::text,
  puja_samagri jsonb DEFAULT '[]'::jsonb,
  puja_vidhi jsonb DEFAULT '[]'::jsonb,
  story_r2_key text DEFAULT ''::text,
  story_r2_url text DEFAULT ''::text,
  puja_r2_key text DEFAULT ''::text,
  puja_r2_url text DEFAULT ''::text,
  related_scriptures jsonb DEFAULT '[]'::jsonb,
  related_slokas jsonb DEFAULT '[]'::jsonb,
  related_mantras jsonb DEFAULT '[]'::jsonb,
  related_stotrams jsonb DEFAULT '[]'::jsonb,
  related_music jsonb DEFAULT '[]'::jsonb,
  related_stories jsonb DEFAULT '[]'::jsonb,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT festival_content_pkey PRIMARY KEY (id),
  CONSTRAINT festival_content_festival_id_fkey FOREIGN KEY (festival_id) REFERENCES public.festivals(id),
  CONSTRAINT festival_content_occurrence_id_fkey FOREIGN KEY (occurrence_id) REFERENCES public.festival_occurrences(id)
);
CREATE TABLE public.chant_identities (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  firebase_uid text NOT NULL UNIQUE,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT chant_identities_pkey PRIMARY KEY (id)
);
CREATE TABLE public.chant_admin_bindings (
  firebase_uid text NOT NULL,
  admin_id uuid NOT NULL,
  CONSTRAINT chant_admin_bindings_pkey PRIMARY KEY (firebase_uid),
  CONSTRAINT chant_admin_bindings_admin_id_fkey FOREIGN KEY (admin_id) REFERENCES public.admin_users(id)
);
CREATE TABLE public.chant_categories (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (length(TRIM(BOTH FROM name)) > 0),
  slug text NOT NULL UNIQUE,
  description text,
  icon_url text,
  cover_image_url text,
  sort_order integer NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'draft'::text CHECK (status = ANY (ARRAY['draft'::text, 'published'::text, 'archived'::text])),
  created_by uuid,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT chant_categories_pkey PRIMARY KEY (id),
  CONSTRAINT chant_categories_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.admin_users(id)
);
CREATE TABLE public.chants (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE,
  title text NOT NULL CHECK (length(TRIM(BOTH FROM title)) > 0),
  short_description text,
  category_id uuid,
  mantra_type text NOT NULL DEFAULT 'mantra'::text CHECK (mantra_type = ANY (ARRAY['mantra'::text, 'nama_japa'::text, 'stotram'::text])),
  original_text text,
  transliteration text,
  pronunciation_guide text,
  source_title text,
  source_reference text,
  copyright_status text,
  rights_notes text,
  default_repetition_target integer NOT NULL DEFAULT 108 CHECK (default_repetition_target >= 1 AND default_repetition_target <= 1000000),
  available_targets ARRAY NOT NULL DEFAULT '{11,27,54,108}'::integer[] CHECK (cardinality(available_targets) > 0 AND (0 < ALL (available_targets)) AND (1000000 >= ALL (available_targets)) AND array_position(available_targets, NULL::integer) IS NULL),
  is_beginner_friendly boolean NOT NULL DEFAULT false,
  sort_order integer NOT NULL DEFAULT 0,
  featured boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'draft'::text CHECK (status = ANY (ARRAY['draft'::text, 'published'::text, 'archived'::text])),
  cover_image_url text,
  cover_image_r2_key text,
  created_by uuid,
  updated_by uuid,
  published_at timestamp with time zone,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT chants_pkey PRIMARY KEY (id),
  CONSTRAINT chants_category_id_fkey FOREIGN KEY (category_id) REFERENCES public.chant_categories(id),
  CONSTRAINT chants_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.admin_users(id),
  CONSTRAINT chants_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES public.admin_users(id)
);
CREATE TABLE public.chant_translations (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  chant_id uuid NOT NULL,
  language_code text NOT NULL CHECK (language_code = ANY (ARRAY['te'::text, 'hi'::text, 'en'::text, 'kn'::text, 'ta'::text, 'ml'::text])),
  display_title text,
  transliteration text,
  pronunciation_guide text,
  meaning text,
  explanation text,
  life_context text,
  status text NOT NULL DEFAULT 'draft'::text CHECK (status = ANY (ARRAY['draft'::text, 'published'::text, 'archived'::text])),
  created_by uuid,
  updated_by uuid,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT chant_translations_pkey PRIMARY KEY (id),
  CONSTRAINT chant_translations_chant_id_fkey FOREIGN KEY (chant_id) REFERENCES public.chants(id),
  CONSTRAINT chant_translations_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.admin_users(id),
  CONSTRAINT chant_translations_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES public.admin_users(id)
);
CREATE TABLE public.chant_media (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  chant_id uuid NOT NULL,
  media_type text NOT NULL CHECK (media_type = ANY (ARRAY['audio'::text, 'pronunciation'::text, 'artwork'::text, 'ambience'::text])),
  language_code text CHECK (language_code = ANY (ARRAY['te'::text, 'hi'::text, 'en'::text, 'kn'::text, 'ta'::text, 'ml'::text])),
  title text,
  storage_provider text NOT NULL DEFAULT 'cloudflare_r2'::text,
  storage_key text NOT NULL,
  public_url text NOT NULL,
  duration_seconds integer CHECK (duration_seconds >= 0),
  mime_type text NOT NULL,
  file_size_bytes bigint NOT NULL CHECK (file_size_bytes >= 1 AND file_size_bytes <= 26214400),
  is_default boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'draft'::text CHECK (status = ANY (ARRAY['draft'::text, 'published'::text, 'archived'::text])),
  display_order integer NOT NULL DEFAULT 0,
  created_by uuid,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT chant_media_pkey PRIMARY KEY (id),
  CONSTRAINT chant_media_chant_id_fkey FOREIGN KEY (chant_id) REFERENCES public.chants(id),
  CONSTRAINT chant_media_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.admin_users(id)
);
CREATE TABLE public.user_chant_favourites (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  chant_id uuid NOT NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT user_chant_favourites_pkey PRIMARY KEY (id),
  CONSTRAINT user_chant_favourites_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.chant_identities(id),
  CONSTRAINT user_chant_favourites_chant_id_fkey FOREIGN KEY (chant_id) REFERENCES public.chants(id)
);
CREATE TABLE public.chant_sessions (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  chant_id uuid NOT NULL,
  status text NOT NULL DEFAULT 'active'::text CHECK (status = ANY (ARRAY['active'::text, 'paused'::text, 'completed'::text, 'abandoned'::text])),
  counting_mode text NOT NULL DEFAULT 'manual'::text CHECK (counting_mode = 'manual'::text),
  language_code text CHECK (language_code = ANY (ARRAY['te'::text, 'hi'::text, 'en'::text, 'kn'::text, 'ta'::text, 'ml'::text])),
  target_count integer NOT NULL CHECK (target_count >= 1 AND target_count <= 1000000),
  current_count integer NOT NULL DEFAULT 0 CHECK (current_count >= 0 AND current_count <= 10000000),
  completed_malas integer DEFAULT (current_count / 108),
  started_at timestamp with time zone NOT NULL DEFAULT now(),
  last_activity_at timestamp with time zone NOT NULL DEFAULT now(),
  paused_at timestamp with time zone,
  completed_at timestamp with time zone,
  duration_seconds integer NOT NULL DEFAULT 0 CHECK (duration_seconds >= 0),
  active_milliseconds bigint NOT NULL DEFAULT 0 CHECK (active_milliseconds >= 0),
  reflection text CHECK (length(reflection) <= 2000),
  client_session_key uuid NOT NULL,
  version integer NOT NULL DEFAULT 0,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT chant_sessions_pkey PRIMARY KEY (id),
  CONSTRAINT chant_sessions_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.chant_identities(id),
  CONSTRAINT chant_sessions_chant_id_fkey FOREIGN KEY (chant_id) REFERENCES public.chants(id)
);
CREATE TABLE public.sadhana_practices (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(btrim(name)) >= 1 AND char_length(btrim(name)) <= 120),
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'::text),
  description text NOT NULL DEFAULT ''::text CHECK (char_length(description) <= 1000),
  category text NOT NULL CHECK (category = ANY (ARRAY['meditation'::text, 'japa'::text, 'mantra'::text, 'gratitude'::text, 'scripture_reading'::text])),
  instructions text NOT NULL DEFAULT ''::text CHECK (char_length(instructions) <= 10000),
  target_count integer CHECK (target_count >= 1 AND target_count <= 100000),
  duration_minutes integer CHECK (duration_minutes >= 1 AND duration_minutes <= 1440),
  media_url text CHECK (media_url IS NULL OR char_length(media_url) <= 2048 AND media_url ~* '^https://'::text),
  display_order integer NOT NULL DEFAULT 0 CHECK (display_order >= 0 AND display_order <= 1000000),
  is_active boolean NOT NULL DEFAULT false,
  archived_at timestamp with time zone,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  media_type text CHECK (media_type = ANY (ARRAY['image'::text, 'audio'::text])),
  subtitle text CHECK (subtitle IS NULL OR char_length(btrim(subtitle)) >= 1 AND char_length(btrim(subtitle)) <= 200),
  difficulty text CHECK (difficulty IS NULL OR (difficulty = ANY (ARRAY['beginner'::text, 'intermediate'::text, 'advanced'::text]))),
  practice_mode text CHECK (practice_mode IS NULL OR (practice_mode = ANY (ARRAY['timer'::text, 'repetition'::text, 'guided_audio'::text, 'reflection'::text, 'scripture_reading'::text]))),
  target_type text CHECK (target_type IS NULL OR (target_type = ANY (ARRAY['none'::text, 'duration'::text, 'repetitions'::text, 'entries'::text, 'verses'::text, 'chapters'::text]))),
  target_unit text CHECK (target_unit IS NULL OR char_length(btrim(target_unit)) >= 1 AND char_length(btrim(target_unit)) <= 40),
  completion_rule text CHECK (completion_rule IS NULL OR (completion_rule = ANY (ARRAY['manual'::text, 'timer_elapsed'::text, 'repetitions_reached'::text, 'entries_submitted'::text, 'audio_completed'::text]))),
  time_of_day text CHECK (time_of_day IS NULL OR (time_of_day = ANY (ARRAY['morning'::text, 'afternoon'::text, 'evening'::text, 'anytime'::text]))),
  is_featured boolean NOT NULL DEFAULT false,
  benefits jsonb CHECK (benefits IS NULL OR jsonb_typeof(benefits) = 'array'::text AND jsonb_array_length(benefits) <= 20),
  tags jsonb CHECK (tags IS NULL OR jsonb_typeof(tags) = 'array'::text AND jsonb_array_length(tags) <= 30),
  category_config jsonb,
  cover_image_url text CHECK (cover_image_url IS NULL OR char_length(cover_image_url) <= 2048 AND cover_image_url ~* '^https://'::text),
  guided_audio_url text CHECK (guided_audio_url IS NULL OR char_length(guided_audio_url) <= 2048 AND guided_audio_url ~* '^https://'::text),
  ambient_audio_url text CHECK (ambient_audio_url IS NULL OR char_length(ambient_audio_url) <= 2048 AND ambient_audio_url ~* '^https://'::text),
  meditation_category_id uuid,
  CONSTRAINT sadhana_practices_pkey PRIMARY KEY (id)
);
CREATE TABLE public.meditation_categories (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  name text NOT NULL,
  slug text NOT NULL UNIQUE,
  description text DEFAULT ''::text,
  icon_url text,
  cover_image_url text,
  display_order integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT meditation_categories_pkey PRIMARY KEY (id)
);
CREATE TABLE public.meditation_stages (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  category_id uuid NOT NULL,
  name text NOT NULL,
  slug text NOT NULL,
  description text DEFAULT ''::text,
  stage_number integer NOT NULL DEFAULT 1,
  difficulty text NOT NULL DEFAULT 'beginner'::text CHECK (difficulty = ANY (ARRAY['beginner'::text, 'intermediate'::text, 'advanced'::text])),
  estimated_duration_minutes integer DEFAULT 5,
  cover_image_url text,
  is_active boolean NOT NULL DEFAULT true,
  display_order integer NOT NULL DEFAULT 0,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT meditation_stages_pkey PRIMARY KEY (id),
  CONSTRAINT meditation_stages_category_id_fkey FOREIGN KEY (category_id) REFERENCES public.meditation_categories(id)
);
CREATE TABLE public.meditation_practices (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  category_id uuid,
  stage_id uuid,
  name text NOT NULL,
  slug text NOT NULL UNIQUE,
  subtitle text DEFAULT ''::text,
  description text DEFAULT ''::text,
  instructions text DEFAULT ''::text,
  meditation_type text NOT NULL DEFAULT 'guided'::text CHECK (meditation_type = ANY (ARRAY['guided'::text, 'silent'::text, 'breathing'::text, 'mantra'::text, 'visualization'::text, 'mindfulness'::text, 'relaxation'::text, 'other'::text])),
  difficulty text NOT NULL DEFAULT 'beginner'::text CHECK (difficulty = ANY (ARRAY['beginner'::text, 'intermediate'::text, 'advanced'::text])),
  default_duration_seconds integer NOT NULL DEFAULT 300 CHECK (default_duration_seconds > 0),
  available_durations_seconds ARRAY DEFAULT ARRAY[60, 180, 300, 600, 900, 1200],
  requires_audio boolean NOT NULL DEFAULT false,
  has_ambient_audio boolean NOT NULL DEFAULT false,
  has_bell boolean NOT NULL DEFAULT true,
  allow_silent_mode boolean NOT NULL DEFAULT true,
  cover_image_url text,
  benefits jsonb NOT NULL DEFAULT '[]'::jsonb,
  tags jsonb NOT NULL DEFAULT '[]'::jsonb,
  is_featured boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  display_order integer NOT NULL DEFAULT 0,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  status text,
  short_description text NOT NULL DEFAULT ''::text,
  player_background_url text,
  experience_config jsonb CHECK (experience_config IS NULL OR jsonb_typeof(experience_config) = 'object'::text),
  chant_id uuid,
  start_bell_asset_id uuid,
  interval_bell_asset_id uuid,
  end_bell_asset_id uuid,
  preview_audio_asset_id uuid,
  breathing_audio_asset_id uuid,
  thumbnail_url text,
  CONSTRAINT meditation_practices_pkey PRIMARY KEY (id),
  CONSTRAINT meditation_practices_chant_id_fkey FOREIGN KEY (chant_id) REFERENCES public.chants(id),
  CONSTRAINT meditation_practices_start_bell_asset_id_fkey FOREIGN KEY (start_bell_asset_id) REFERENCES public.meditation_audio_assets(id),
  CONSTRAINT meditation_practices_interval_bell_asset_id_fkey FOREIGN KEY (interval_bell_asset_id) REFERENCES public.meditation_audio_assets(id),
  CONSTRAINT meditation_practices_end_bell_asset_id_fkey FOREIGN KEY (end_bell_asset_id) REFERENCES public.meditation_audio_assets(id),
  CONSTRAINT meditation_practices_preview_audio_asset_id_fkey FOREIGN KEY (preview_audio_asset_id) REFERENCES public.meditation_audio_assets(id),
  CONSTRAINT meditation_practices_breathing_audio_asset_id_fkey FOREIGN KEY (breathing_audio_asset_id) REFERENCES public.meditation_audio_assets(id),
  CONSTRAINT meditation_practices_category_id_fkey FOREIGN KEY (category_id) REFERENCES public.meditation_categories(id),
  CONSTRAINT meditation_practices_stage_id_fkey FOREIGN KEY (stage_id) REFERENCES public.meditation_stages(id)
);
CREATE TABLE public.meditation_practice_translations (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  practice_id uuid NOT NULL,
  language_code text NOT NULL CHECK (language_code = ANY (ARRAY['te'::text, 'hi'::text, 'en'::text, 'kn'::text, 'ta'::text, 'ml'::text])),
  display_name text,
  subtitle text,
  description text,
  instructions text,
  benefits jsonb DEFAULT '[]'::jsonb,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT meditation_practice_translations_pkey PRIMARY KEY (id),
  CONSTRAINT meditation_practice_translations_practice_id_fkey FOREIGN KEY (practice_id) REFERENCES public.meditation_practices(id)
);
CREATE TABLE public.meditation_audio_assets (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  practice_id uuid NOT NULL,
  audio_type text NOT NULL CHECK (audio_type = ANY (ARRAY['guided'::text, 'ambient'::text, 'background'::text, 'bell'::text, 'instruction'::text, 'preview'::text, 'mantra'::text, 'pronunciation'::text, 'breathing_instruction'::text, 'other'::text])),
  language_code text CHECK (language_code = ANY (ARRAY['te'::text, 'hi'::text, 'en'::text, 'kn'::text, 'ta'::text, 'ml'::text])),
  title text DEFAULT ''::text,
  storage_provider text NOT NULL DEFAULT 'cloudflare_r2'::text,
  storage_key text NOT NULL,
  public_url text,
  duration_seconds integer,
  file_size_bytes bigint,
  mime_type text DEFAULT 'audio/mpeg'::text,
  is_default boolean NOT NULL DEFAULT false,
  display_order integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT meditation_audio_assets_pkey PRIMARY KEY (id),
  CONSTRAINT meditation_audio_assets_practice_id_fkey FOREIGN KEY (practice_id) REFERENCES public.meditation_practices(id)
);
CREATE TABLE public.meditation_session_phases (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  practice_id uuid NOT NULL,
  phase_name text NOT NULL,
  phase_type text NOT NULL DEFAULT 'meditation'::text CHECK (phase_type = ANY (ARRAY['preparation'::text, 'breathing'::text, 'meditation'::text, 'mantra'::text, 'silence'::text, 'closing'::text, 'other'::text])),
  duration_seconds integer NOT NULL DEFAULT 60,
  instructions text DEFAULT ''::text,
  audio_asset_id uuid,
  display_order integer NOT NULL DEFAULT 0,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  ambient_audio_asset_id uuid,
  language_code text CHECK (language_code IS NULL OR (language_code = ANY (ARRAY['en'::text, 'te'::text, 'hi'::text, 'kn'::text, 'ta'::text, 'ml'::text]))),
  CONSTRAINT meditation_session_phases_pkey PRIMARY KEY (id),
  CONSTRAINT meditation_session_phases_ambient_audio_asset_id_fkey FOREIGN KEY (ambient_audio_asset_id) REFERENCES public.meditation_audio_assets(id),
  CONSTRAINT meditation_session_phases_practice_id_fkey FOREIGN KEY (practice_id) REFERENCES public.meditation_practices(id),
  CONSTRAINT meditation_session_phases_audio_asset_id_fkey FOREIGN KEY (audio_asset_id) REFERENCES public.meditation_audio_assets(id)
);
CREATE TABLE public.meditation_stage_practices (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  stage_id uuid NOT NULL,
  practice_id uuid NOT NULL,
  sequence_number integer NOT NULL DEFAULT 1,
  is_required boolean NOT NULL DEFAULT true,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT meditation_stage_practices_pkey PRIMARY KEY (id),
  CONSTRAINT meditation_stage_practices_stage_id_fkey FOREIGN KEY (stage_id) REFERENCES public.meditation_stages(id),
  CONSTRAINT meditation_stage_practices_practice_id_fkey FOREIGN KEY (practice_id) REFERENCES public.meditation_practices(id)
);
CREATE TABLE public.user_meditation_preferences (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  firebase_uid text NOT NULL UNIQUE,
  preferred_language text DEFAULT 'en'::text CHECK (preferred_language = ANY (ARRAY['te'::text, 'hi'::text, 'en'::text, 'kn'::text, 'ta'::text, 'ml'::text])),
  preferred_duration_seconds integer DEFAULT 300,
  preferred_meditation_type text DEFAULT 'guided'::text,
  enable_bell boolean NOT NULL DEFAULT true,
  enable_ambient_audio boolean NOT NULL DEFAULT true,
  enable_guidance boolean NOT NULL DEFAULT true,
  reminder_enabled boolean NOT NULL DEFAULT false,
  reminder_time time without time zone,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT user_meditation_preferences_pkey PRIMARY KEY (id),
  CONSTRAINT user_meditation_preferences_firebase_uid_fkey FOREIGN KEY (firebase_uid) REFERENCES public.users(firebase_uid)
);
CREATE TABLE public.user_meditation_sessions (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  firebase_uid text NOT NULL,
  practice_id uuid,
  stage_id uuid,
  client_session_key uuid NOT NULL,
  status text NOT NULL DEFAULT 'active'::text CHECK (status = ANY (ARRAY['active'::text, 'paused'::text, 'completed'::text, 'abandoned'::text])),
  planned_duration_seconds integer NOT NULL DEFAULT 300,
  elapsed_duration_seconds integer NOT NULL DEFAULT 0,
  started_at timestamp with time zone NOT NULL DEFAULT now(),
  completed_at timestamp with time zone,
  last_activity_at timestamp with time zone NOT NULL DEFAULT now(),
  completion_percentage numeric NOT NULL DEFAULT 0,
  xp_awarded integer NOT NULL DEFAULT 0,
  sadhana_synced boolean NOT NULL DEFAULT false,
  version integer NOT NULL DEFAULT 0,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT user_meditation_sessions_pkey PRIMARY KEY (id),
  CONSTRAINT user_meditation_sessions_firebase_uid_fkey FOREIGN KEY (firebase_uid) REFERENCES public.users(firebase_uid),
  CONSTRAINT user_meditation_sessions_practice_id_fkey FOREIGN KEY (practice_id) REFERENCES public.meditation_practices(id),
  CONSTRAINT user_meditation_sessions_stage_id_fkey FOREIGN KEY (stage_id) REFERENCES public.meditation_stages(id)
);
CREATE TABLE public.user_meditation_reflections (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  firebase_uid text NOT NULL,
  session_id uuid NOT NULL UNIQUE,
  mood_before text,
  mood_after text,
  reflection_text text CHECK (char_length(reflection_text) <= 5000),
  gratitude_text text CHECK (char_length(gratitude_text) <= 2000),
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT user_meditation_reflections_pkey PRIMARY KEY (id),
  CONSTRAINT user_meditation_reflections_firebase_uid_fkey FOREIGN KEY (firebase_uid) REFERENCES public.users(firebase_uid),
  CONSTRAINT user_meditation_reflections_session_id_fkey FOREIGN KEY (session_id) REFERENCES public.user_meditation_sessions(id)
);
CREATE TABLE public.meditation_daily_recommendations (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  practice_id uuid NOT NULL,
  recommendation_date date NOT NULL,
  title text DEFAULT ''::text,
  description text DEFAULT ''::text,
  display_order integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT meditation_daily_recommendations_pkey PRIMARY KEY (id),
  CONSTRAINT meditation_daily_recommendations_practice_id_fkey FOREIGN KEY (practice_id) REFERENCES public.meditation_practices(id)
);
CREATE TABLE public.spiritual_reflections (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  firebase_uid text NOT NULL,
  reflection_date date NOT NULL DEFAULT CURRENT_DATE,
  mind_state text CHECK (char_length(mind_state) <= 2000),
  gratitude_text text CHECK (char_length(gratitude_text) <= 2000),
  practice_insight text CHECK (char_length(practice_insight) <= 2000),
  tomorrow_intention text CHECK (char_length(tomorrow_intention) <= 2000),
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT spiritual_reflections_pkey PRIMARY KEY (id),
  CONSTRAINT spiritual_reflections_firebase_uid_fkey FOREIGN KEY (firebase_uid) REFERENCES public.users(firebase_uid)
);
CREATE TABLE public.spiritual_milestone_awards (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  firebase_uid text NOT NULL,
  milestone_code text NOT NULL CHECK (milestone_code ~ '^[a-z0-9][a-z0-9_-]{0,99}$'::text),
  milestone_name text NOT NULL CHECK (char_length(milestone_name) >= 1 AND char_length(milestone_name) <= 120),
  description text NOT NULL DEFAULT ''::text CHECK (char_length(description) <= 500),
  achieved_at timestamp with time zone NOT NULL DEFAULT now(),
  evidence_kind text NOT NULL CHECK (evidence_kind = ANY (ARRAY['sadhana_streak'::text, 'japa_count'::text, 'meditation_minutes'::text, 'mantra_sessions'::text, 'gratitude_entries'::text, 'scripture_reading'::text, 'sadhana_days'::text, 'journey_completion'::text])),
  evidence_value numeric NOT NULL CHECK (evidence_value >= 0::numeric),
  streak_category text CHECK (streak_category = ANY (ARRAY['sadhana'::text, 'meditation'::text, 'japa'::text, 'mantra'::text, 'gratitude'::text, 'scripture_reading'::text, 'chant'::text])),
  required_streak integer CHECK (required_streak > 0),
  CONSTRAINT spiritual_milestone_awards_pkey PRIMARY KEY (id),
  CONSTRAINT spiritual_milestone_awards_firebase_uid_fkey FOREIGN KEY (firebase_uid) REFERENCES public.users(firebase_uid)
);
CREATE TABLE public.sadhana_journeys (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  firebase_uid text NOT NULL,
  started_at date NOT NULL DEFAULT CURRENT_DATE,
  timezone text NOT NULL DEFAULT 'UTC'::text,
  status text NOT NULL DEFAULT 'active'::text CHECK (status = ANY (ARRAY['active'::text, 'completed'::text, 'abandoned'::text])),
  completed_at date,
  total_days integer NOT NULL DEFAULT 108 CHECK (total_days = 108),
  completed_days integer NOT NULL DEFAULT 0 CHECK (completed_days >= 0 AND completed_days <= 108),
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT sadhana_journeys_pkey PRIMARY KEY (id),
  CONSTRAINT sadhana_journeys_firebase_uid_fkey FOREIGN KEY (firebase_uid) REFERENCES public.users(firebase_uid)
);
CREATE TABLE public.spiritual_journey_events (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  firebase_uid text NOT NULL,
  event_type text NOT NULL CHECK (event_type = ANY (ARRAY['first_meditation'::text, 'first_japa'::text, 'first_mantra'::text, 'first_gratitude'::text, 'first_sadhana_day'::text, 'first_scripture_reading'::text, 'streak_7_days'::text, 'streak_30_days'::text, 'streak_100_days'::text, 'journey_108_complete'::text, 'milestone_unlocked'::text])),
  event_date date NOT NULL,
  source_id uuid,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT spiritual_journey_events_pkey PRIMARY KEY (id),
  CONSTRAINT spiritual_journey_events_firebase_uid_fkey FOREIGN KEY (firebase_uid) REFERENCES public.users(firebase_uid)
);
CREATE TABLE public.auth_otps (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  email text NOT NULL,
  otp_hash text NOT NULL,
  purpose text NOT NULL CHECK (purpose = ANY (ARRAY['register'::text, 'reset'::text])),
  expires_at timestamp with time zone NOT NULL DEFAULT (now() + '00:10:00'::interval),
  attempts integer NOT NULL DEFAULT 0,
  used boolean NOT NULL DEFAULT false,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT auth_otps_pkey PRIMARY KEY (id)
);
CREATE TABLE public.sessions (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  token_hash text NOT NULL UNIQUE,
  expires_at timestamp with time zone NOT NULL DEFAULT (now() + '30 days'::interval),
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  last_seen timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT sessions_pkey PRIMARY KEY (id),
  CONSTRAINT sessions_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id)
);
CREATE TABLE public.pravachana_categories (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (length(TRIM(BOTH FROM name)) >= 1 AND length(TRIM(BOTH FROM name)) <= 200),
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'::text),
  description text NOT NULL DEFAULT ''::text,
  thumbnail_url text CHECK (thumbnail_url IS NULL OR thumbnail_url ~~ 'https://%'::text),
  thumbnail_storage_key text,
  display_order integer NOT NULL DEFAULT 0 CHECK (display_order >= 0),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT pravachana_categories_pkey PRIMARY KEY (id)
);
CREATE TABLE public.pravachana_speakers (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (length(TRIM(BOTH FROM name)) >= 1 AND length(TRIM(BOTH FROM name)) <= 200),
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'::text),
  biography text NOT NULL DEFAULT ''::text,
  description text NOT NULL DEFAULT ''::text,
  profile_image_url text CHECK (profile_image_url IS NULL OR profile_image_url ~~ 'https://%'::text),
  profile_image_storage_key text,
  primary_language text NOT NULL DEFAULT 'Telugu'::text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT pravachana_speakers_pkey PRIMARY KEY (id)
);
CREATE TABLE public.pravachana_languages (
  name text NOT NULL CHECK (length(TRIM(BOTH FROM name)) >= 1 AND length(TRIM(BOTH FROM name)) <= 80),
  CONSTRAINT pravachana_languages_pkey PRIMARY KEY (name)
);
CREATE TABLE public.pravachanas (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  title text NOT NULL CHECK (length(TRIM(BOTH FROM title)) >= 1 AND length(TRIM(BOTH FROM title)) <= 300),
  slug text NOT NULL UNIQUE,
  short_description text NOT NULL DEFAULT ''::text CHECK (length(short_description) <= 1000),
  description text NOT NULL DEFAULT ''::text CHECK (length(description) <= 30000),
  category_id uuid NOT NULL,
  speaker_id uuid NOT NULL,
  language text NOT NULL,
  audio_url text NOT NULL CHECK (audio_url ~~ 'https://%'::text),
  audio_storage_key text NOT NULL UNIQUE CHECK (audio_storage_key ~~ 'pravachanalu/%'::text),
  audio_filename text NOT NULL,
  audio_size_bytes bigint NOT NULL CHECK (audio_size_bytes > 0),
  thumbnail_url text CHECK (thumbnail_url IS NULL OR thumbnail_url ~~ 'https://%'::text),
  thumbnail_storage_key text UNIQUE,
  duration_seconds integer NOT NULL DEFAULT 0 CHECK (duration_seconds >= 0),
  episode_number integer CHECK (episode_number >= 0),
  tags ARRAY NOT NULL DEFAULT '{}'::text[] CHECK (cardinality(tags) <= 30),
  is_featured boolean NOT NULL DEFAULT false,
  display_order integer NOT NULL DEFAULT 0 CHECK (display_order >= 0),
  status text NOT NULL DEFAULT 'draft'::text CHECK (status = ANY (ARRAY['draft'::text, 'published'::text])),
  published_at timestamp with time zone,
  created_by uuid,
  updated_by uuid,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  deleted_at timestamp with time zone,
  CONSTRAINT pravachanas_pkey PRIMARY KEY (id),
  CONSTRAINT pravachanas_category_id_fkey FOREIGN KEY (category_id) REFERENCES public.pravachana_categories(id),
  CONSTRAINT pravachanas_speaker_id_fkey FOREIGN KEY (speaker_id) REFERENCES public.pravachana_speakers(id),
  CONSTRAINT pravachanas_language_fkey FOREIGN KEY (language) REFERENCES public.pravachana_languages(name),
  CONSTRAINT pravachanas_created_by_fkey FOREIGN KEY (created_by) REFERENCES auth.users(id),
  CONSTRAINT pravachanas_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES auth.users(id)
);
CREATE TABLE public.pravachana_uploads (
  id uuid NOT NULL,
  owner_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind = ANY (ARRAY['audio'::text, 'image'::text])),
  staging_key text NOT NULL UNIQUE,
  storage_key text NOT NULL UNIQUE,
  url text NOT NULL,
  filename text NOT NULL,
  content_type text NOT NULL,
  size_bytes bigint NOT NULL CHECK (size_bytes > 0),
  state text NOT NULL DEFAULT 'pending'::text CHECK (state = ANY (ARRAY['pending'::text, 'uploading'::text, 'ready'::text, 'attached'::text, 'cleanup'::text])),
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  expires_at timestamp with time zone NOT NULL DEFAULT (now() + '24:00:00'::interval),
  cleanup_error text,
  CONSTRAINT pravachana_uploads_pkey PRIMARY KEY (id),
  CONSTRAINT pravachana_uploads_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES auth.users(id)
);
CREATE TABLE public.user_device_tokens (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  token text NOT NULL UNIQUE,
  platform text NOT NULL CHECK (platform = 'android'::text),
  is_active boolean NOT NULL DEFAULT true,
  registered_at timestamp with time zone NOT NULL DEFAULT now(),
  last_seen_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT user_device_tokens_pkey PRIMARY KEY (id),
  CONSTRAINT user_device_tokens_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id)
);
CREATE TABLE public.meditation_phase_translations (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  phase_id uuid NOT NULL,
  language_code text NOT NULL CHECK (language_code = ANY (ARRAY['en'::text, 'te'::text, 'hi'::text, 'kn'::text, 'ta'::text, 'ml'::text])),
  phase_name text NOT NULL DEFAULT ''::text,
  instructions text NOT NULL DEFAULT ''::text,
  CONSTRAINT meditation_phase_translations_pkey PRIMARY KEY (id),
  CONSTRAINT meditation_phase_translations_phase_id_fkey FOREIGN KEY (phase_id) REFERENCES public.meditation_session_phases(id)
);
CREATE TABLE public.meditation_bell_sounds (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(TRIM(BOTH FROM name)) >= 1 AND char_length(TRIM(BOTH FROM name)) <= 200),
  description text NOT NULL DEFAULT ''::text,
  audio_file_key text NOT NULL DEFAULT ''::text,
  audio_url text,
  duration_seconds integer CHECK (duration_seconds IS NULL OR duration_seconds >= 0),
  file_size_bytes bigint CHECK (file_size_bytes IS NULL OR file_size_bytes >= 0),
  display_order integer NOT NULL DEFAULT 0,
  is_default boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'draft'::text CHECK (status = ANY (ARRAY['draft'::text, 'published'::text, 'archived'::text])),
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT meditation_bell_sounds_pkey PRIMARY KEY (id)
);
CREATE TABLE public.meditation_albums (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  title text NOT NULL CHECK (char_length(TRIM(BOTH FROM title)) >= 1 AND char_length(TRIM(BOTH FROM title)) <= 300),
  slug text NOT NULL DEFAULT ''::text CHECK (char_length(TRIM(BOTH FROM slug)) > 0),
  description text NOT NULL DEFAULT ''::text,
  category text NOT NULL DEFAULT ''::text CHECK (char_length(TRIM(BOTH FROM category)) > 0),
  cover_image_url text,
  cover_image_key text NOT NULL DEFAULT ''::text,
  display_order integer NOT NULL DEFAULT 0,
  is_featured boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'draft'::text CHECK (status = ANY (ARRAY['draft'::text, 'published'::text])),
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT meditation_albums_pkey PRIMARY KEY (id)
);
CREATE TABLE public.meditation_tracks (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  album_id uuid NOT NULL,
  title text NOT NULL CHECK (char_length(TRIM(BOTH FROM title)) >= 1 AND char_length(TRIM(BOTH FROM title)) <= 300),
  description text NOT NULL DEFAULT ''::text,
  track_type text NOT NULL DEFAULT 'other'::text CHECK (track_type = ANY (ARRAY['guided_meditation'::text, 'breathing'::text, 'instrumental_ambient'::text, 'mantra_meditation'::text, 'sleep_relaxation'::text, 'other'::text])),
  language text NOT NULL CHECK (language = ANY (ARRAY['English'::text, 'Telugu'::text, 'Hindi'::text, 'Kannada'::text, 'Tamil'::text, 'Malayalam'::text, 'Sanskrit'::text])),
  audio_url text,
  audio_file_key text NOT NULL DEFAULT ''::text,
  thumbnail_url text,
  thumbnail_key text,
  duration_seconds integer CHECK (duration_seconds IS NULL OR duration_seconds >= 0),
  display_order integer NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'draft'::text CHECK (status = ANY (ARRAY['draft'::text, 'published'::text])),
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  meditation_mode text NOT NULL DEFAULT 'audio_based'::text CHECK (meditation_mode = ANY (ARRAY['audio_based'::text, 'audio_less'::text])),
  guidance_title text NOT NULL DEFAULT ''::text,
  guidance_script text NOT NULL DEFAULT ''::text,
  suggested_duration_minutes integer NOT NULL DEFAULT 10 CHECK (suggested_duration_minutes > 0),
  timer_enabled boolean NOT NULL DEFAULT false,
  timer_options_minutes ARRAY NOT NULL DEFAULT ARRAY[5, 10, 15, 20, 30],
  default_timer_minutes integer NOT NULL DEFAULT 10,
  completion_bell_enabled boolean NOT NULL DEFAULT false,
  completion_bell_id uuid,
  CONSTRAINT meditation_tracks_pkey PRIMARY KEY (id),
  CONSTRAINT meditation_tracks_album_id_fkey FOREIGN KEY (album_id) REFERENCES public.meditation_albums(id),
  CONSTRAINT meditation_tracks_completion_bell_id_fkey FOREIGN KEY (completion_bell_id) REFERENCES public.meditation_bell_sounds(id)
);
CREATE TABLE public.gratitude_entries (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  customer_id uuid NOT NULL,
  gratitude_date date NOT NULL,
  entry_one text NOT NULL CHECK (char_length(trim(entry_one)) >= 1 AND char_length(entry_one) <= 500),
  entry_two text NOT NULL CHECK (char_length(trim(entry_two)) >= 1 AND char_length(entry_two) <= 500),
  entry_three text NOT NULL CHECK (char_length(trim(entry_three)) >= 1 AND char_length(entry_three) <= 500),
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT gratitude_entries_pkey PRIMARY KEY (id),
  CONSTRAINT gratitude_entries_one_per_day UNIQUE (customer_id, gratitude_date),
  CONSTRAINT gratitude_entries_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES public.users(id) ON DELETE CASCADE
);

-- ============================================================
-- ACCOUNT DELETION (runtime implementation)
-- ============================================================
--
-- Source of truth: supabase/migrations/202612150001_phase1_security_account_deletion.sql
-- and supabase/functions/delete-account/index.ts.
--
-- public.users.id is the canonical Supabase Auth UUID. public.users.firebase_uid
-- is legacy cleanup metadata only and must not be accepted from the frontend.
-- The proposed 202612160002 migration prevents authenticated customers from
-- inserting or changing firebase_uid.

CREATE TABLE public.customer_deletion_jobs (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  profile_id uuid,
  auth_user_id uuid NOT NULL,
  legacy_firebase_uid text,
  status text NOT NULL DEFAULT 'pending',
  attempt_count integer NOT NULL DEFAULT 0,
  last_error_code text,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  completed_at timestamp with time zone,
  CONSTRAINT customer_deletion_jobs_pkey PRIMARY KEY (id),
  CONSTRAINT customer_deletion_jobs_auth_user_uid UNIQUE (auth_user_id)
);

ALTER TABLE public.customer_deletion_jobs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.customer_deletion_jobs FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.customer_deletion_jobs TO service_role;

-- begin_customer_deletion(p_user_id uuid, p_auth_user_id uuid)
--   Service-role-only. p_user_id must equal p_auth_user_id or be NULL.
--   Creates or returns an idempotent deletion job, verifies active-admin and
--   managed-media restrictions, removes customer-owned application rows, and
--   schedules the separate Supabase Auth identity deletion. It does not delete
--   the Auth user; that remains a separate provider operation in the Edge Function.
--
-- finish_customer_deletion(p_job_id uuid)
--   Service-role-only. Removes the completed recovery job.
--
-- record_customer_deletion_attempt(p_job_id uuid, p_error_code text DEFAULT NULL)
--   Service-role-only. Updates attempt_count, timestamps, status, and last_error_code.
--
-- erase_customer_xp(p_customer_id uuid)
--   Service-role-only Phase 2 cleanup helper. It is not authorization for deletion.

-- Sequence:
-- 1. Verify the Supabase JWT through service.auth.getUser(token).
-- 2. Require recent authentication (auth_time/amr, maximum age 600 seconds).
-- 3. Resolve public.users.id only from the verified Supabase subject.
-- 4. Reject mismatched profile IDs and active administrator accounts.
-- 5. Fail if verified managed-media ownership is present.
-- 6. Run begin_customer_deletion as service_role in one database cleanup transaction.
-- 7. Delete the Supabase Auth user separately with the Admin API.
-- 8. Record a recovery attempt and finish/delete the recovery job.
--
-- Retention and cascade behavior:
-- - public.support_tickets owned by the customer are deleted; historical unowned
--   tickets are anonymized rather than inferred as customer-owned.
-- - public.sessions and public.user_device_tokens are deleted explicitly.
-- - public.gratitude_entries is cascade-deleted when public.users.id is deleted.
-- - Sadhana, meditation, chant, and milestone records are deleted only by verified
--   Supabase UUID or independently verified legacy Firebase UID mappings.
-- - public.pravachanas created_by/updated_by fields are anonymized with NULL.
-- - Managed pravachana uploads block deletion until support transfers/removes them.
-- - Cloudflare R2/Supabase Storage objects are not automatically cleaned by database
--   row deletion; object cleanup requires verified object ownership.
--
-- Recovery:
-- - begin_customer_deletion is idempotent for one auth_user_id.
-- - If Auth deletion fails, a customer_deletion_jobs row remains.
-- - reconcile-account-deletions may retry Auth deletion with the recovery secret.
-- - Database cleanup and Auth identity deletion are separate operations and are not
--   an atomic transaction.