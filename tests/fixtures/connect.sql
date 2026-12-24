-- The Connect tables Meet reads, taken from its real schema (columns and
-- constraints as they are; triggers and policies left out).
create or replace function public.new_student_id() returns text
language plpgsql volatile as $$
declare
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  b bytea := decode(replace(gen_random_uuid()::text, '-', ''), 'hex');
  picks int[] := array[0, 1, 2, 3, 4, 5, 10, 11];  -- the fully random bytes of a v4 uuid
  out text := 'MD-';
begin
  for i in 1..8 loop
    if i = 5 then out := out || '-'; end if;
    out := out || substr(alphabet, (get_byte(b, picks[i]) % 32) + 1, 1);
  end loop;
  return out;
end $$;


CREATE TABLE public.profiles (
    id uuid NOT NULL,
    handle text NOT NULL,
    name text NOT NULL,
    bio text DEFAULT ''::text NOT NULL,
    avatar_url text,
    cover_url text,
    country text DEFAULT ''::text NOT NULL,
    skills text[] DEFAULT '{}'::text[] NOT NULL,
    phase smallint,
    instagram text DEFAULT ''::text NOT NULL,
    youtube text DEFAULT ''::text NOT NULL,
    website text DEFAULT ''::text NOT NULL,
    is_student boolean DEFAULT false NOT NULL,
    is_moderator boolean DEFAULT false NOT NULL,
    is_sensei boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    phase_public boolean DEFAULT true NOT NULL,
    links text[] DEFAULT '{}'::text[] NOT NULL,
    last_seen_at timestamp with time zone,
    phase_request smallint,
    phase_request_at timestamp with time zone,
    phase_declined_at timestamp with time zone,
    team_role text,
    banned_at timestamp with time zone,
    CONSTRAINT profiles_bio_check CHECK ((char_length(bio) <= 150)),
    CONSTRAINT profiles_country_check CHECK ((char_length(country) <= 60)),
    CONSTRAINT profiles_handle_check CHECK ((handle ~ '^[a-z0-9_]{3,24}$'::text)),
    CONSTRAINT profiles_links_check CHECK ((cardinality(links) <= 10)),
    CONSTRAINT profiles_name_check CHECK (((char_length(name) >= 1) AND (char_length(name) <= 60))),
    CONSTRAINT profiles_phase_check CHECK (((phase >= 1) AND (phase <= 4))),
    CONSTRAINT profiles_phase_request_check CHECK (((phase_request >= 1) AND (phase_request <= 4))),
    CONSTRAINT profiles_team_role_check CHECK (((team_role IS NULL) OR ((char_length(team_role) >= 1) AND (char_length(team_role) <= 40))))
);

CREATE TABLE public.enrolments (
    email text NOT NULL,
    reference text,
    source text DEFAULT 'paystack'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    student_id text DEFAULT public.new_student_id() NOT NULL,
    banned boolean DEFAULT false NOT NULL
);

CREATE TABLE public.lessons (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    phase integer NOT NULL,
    "position" integer DEFAULT 0 NOT NULL,
    title text NOT NULL,
    summary text DEFAULT ''::text NOT NULL,
    duration text DEFAULT ''::text NOT NULL,
    video_url text DEFAULT ''::text NOT NULL,
    size_mb integer,
    notes text DEFAULT ''::text NOT NULL,
    files jsonb DEFAULT '[]'::jsonb NOT NULL,
    published boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    section text DEFAULT ''::text NOT NULL,
    images jsonb DEFAULT '[]'::jsonb NOT NULL,
    portrait boolean DEFAULT true NOT NULL,
    CONSTRAINT lessons_duration_check CHECK ((char_length(duration) <= 20)),
    CONSTRAINT lessons_notes_check CHECK ((char_length(notes) <= 8000)),
    CONSTRAINT lessons_phase_check CHECK (((phase >= 0) AND (phase <= 4))),
    CONSTRAINT lessons_size_mb_check CHECK (((size_mb IS NULL) OR ((size_mb >= 0) AND (size_mb <= 100000)))),
    CONSTRAINT lessons_summary_check CHECK ((char_length(summary) <= 300)),
    CONSTRAINT lessons_title_check CHECK (((char_length(title) >= 1) AND (char_length(title) <= 140)))
);

CREATE TABLE public.push_subscriptions (
    endpoint text NOT NULL,
    user_id uuid NOT NULL,
    p256dh text NOT NULL,
    auth text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE ONLY public.enrolments
    ADD CONSTRAINT enrolments_pkey PRIMARY KEY (email);

ALTER TABLE ONLY public.lessons
    ADD CONSTRAINT lessons_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.profiles
    ADD CONSTRAINT profiles_handle_key UNIQUE (handle);

ALTER TABLE ONLY public.profiles
    ADD CONSTRAINT profiles_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.push_subscriptions
    ADD CONSTRAINT push_subscriptions_pkey PRIMARY KEY (endpoint);

CREATE UNIQUE INDEX enrolments_student_id ON public.enrolments USING btree (student_id);

CREATE INDEX lessons_order ON public.lessons USING btree (phase, "position", created_at);

CREATE INDEX push_subscriptions_user_idx ON public.push_subscriptions USING btree (user_id);

ALTER TABLE ONLY public.profiles
    ADD CONSTRAINT profiles_id_fkey FOREIGN KEY (id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.push_subscriptions
    ADD CONSTRAINT push_subscriptions_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

ALTER TABLE public.enrolments ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.lessons ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;


