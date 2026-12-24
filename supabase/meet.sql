-- =====================================================================
-- Motion Dojo Meet: live classes, recordings and attendance.
-- Run in the SAME Supabase project as Motion Dojo Connect, after Connect's
-- own files (schema, learn, phases, team, admin, push). Safe to run again.
--
-- What it adds: tables and functions that all start with meet_. It never
-- changes a Connect table, function or policy.
--
-- How it's protected: every meet_ table has row-level security on and no
-- policies, and every meet_ function can only be called by the server
-- (service_role). The server passes who is asking as `actor`, and the
-- function decides what they may do. A browser can't call any of this.
--
-- Errors are short codes ('not_allowed', 'not_found'...). The app turns them
-- into messages in src/server/errors.ts.
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------- Tables

-- Who runs classes. The Grand Sensei is always an admin and needs no row.
create table if not exists public.meet_roles (
  user_id    uuid primary key references public.profiles (id) on delete cascade,
  role       text not null check (role in ('admin', 'instructor')),
  granted_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.meet_settings (
  id                 int primary key default 1 check (id = 1),
  max_participants   int not null default 130 check (max_participants between 2 and 2500),
  student_mic        boolean not null default true,
  student_cam        boolean not null default true,
  student_screen     boolean not null default false,
  chat_open          boolean not null default true,
  recording_enabled  boolean not null default true,       -- no longer used: an admin starts recordings by hand
  reminder_minutes   int not null default 30 check (reminder_minutes between 5 and 1440),
  monthly_minutes    int not null default 40000 check (monthly_minutes >= 0),
  block_over_budget  boolean not null default false,
  minute_rate        numeric(10,5) not null default 0.004,
  recording_rate     numeric(10,5) not null default 0.0135,
  updated_at         timestamptz not null default now()
);
insert into public.meet_settings (id) values (1) on conflict do nothing;

create table if not exists public.meet_classes (
  id                uuid primary key default gen_random_uuid(),
  slug              text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  title             text not null check (char_length(title) between 3 and 120),
  description       text not null default '' check (char_length(description) <= 4000),
  instructor_id     uuid references public.profiles (id) on delete set null,
  starts_at         timestamptz not null,
  duration_min      int not null check (duration_min between 10 and 480),
  phase             smallint check (phase between 1 and 4),
  audience          text not null default 'all' check (audience in ('all', 'phases', 'selected')),
  audience_phases   smallint[] not null default '{}',
  waiting_room      boolean not null default false, -- no longer read: everyone but the instructor waits to be let in
  instant           boolean not null default false,        -- started on the spot: shared by link, nobody is alerted
  guests_allowed    boolean not null default true,
  recording_enabled boolean not null default true, -- no longer used
  objectives        text[] not null default '{}' check (cardinality(objectives) <= 12),
  resources         jsonb not null default '[]'::jsonb check (jsonb_typeof(resources) = 'array'),
  media             jsonb not null default '{"mic": true, "cam": true, "screen": false}'::jsonb,
  chat_open         boolean not null default true,
  status            text not null default 'scheduled' check (status in ('scheduled', 'live', 'ended', 'cancelled')),
  started_at        timestamptz,
  ended_at          timestamptz,
  room_id           text unique,                        -- the video provider's room; never sent to a browser
  thumbnail_key     text,
  reminded_at       timestamptz,
  created_by        uuid references public.profiles (id) on delete set null,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
alter table public.meet_classes add column if not exists instant boolean not null default false;
alter table public.meet_classes drop column if exists lesson_id;
create index if not exists meet_classes_when on public.meet_classes (status, starts_at);
create index if not exists meet_classes_teacher on public.meet_classes (instructor_id, starts_at desc);

create table if not exists public.meet_class_students (
  class_id uuid not null references public.meet_classes (id) on delete cascade,
  user_id  uuid not null references public.profiles (id) on delete cascade,
  primary key (class_id, user_id)
);
create index if not exists meet_class_students_user on public.meet_class_students (user_id);

-- A class's joining link, for people without an account. Only a hash of it is
-- kept, so a leaked backup opens nothing.
create table if not exists public.meet_invites (
  id         uuid primary key default gen_random_uuid(),
  class_id   uuid not null references public.meet_classes (id) on delete cascade,
  token_hash text not null unique,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
alter table public.meet_invites drop column if exists label, drop column if exists email, drop column if exists max_uses, drop column if exists uses;
create index if not exists meet_invites_class on public.meet_invites (class_id, created_at desc);

-- Someone who asked to enter a class. Not attendance: see meet_attendance.
create table if not exists public.meet_participants (
  id           uuid primary key default gen_random_uuid(),
  class_id     uuid not null references public.meet_classes (id) on delete cascade,
  user_id      uuid references public.profiles (id) on delete cascade,
  invite_id    uuid references public.meet_invites (id) on delete cascade,
  name         text not null check (char_length(name) between 1 and 60),
  kind         text not null check (kind in ('host', 'student', 'guest')),
  admission    text not null default 'waiting' check (admission in ('waiting', 'admitted', 'rejected', 'removed')),
  media        jsonb not null default '{}'::jsonb,      -- what the instructor changed for this person only
  last_seen_at timestamptz not null default now(),
  created_at   timestamptz not null default now(),
  unique (class_id, user_id),
  check ((user_id is null) = (kind = 'guest'))
);
create index if not exists meet_participants_waiting on public.meet_participants (class_id, admission);

-- One row per connection to the live room, written from the provider's
-- webhooks. Opening the page doesn't create one.
create table if not exists public.meet_attendance (
  peer_id        text primary key,
  class_id       uuid not null references public.meet_classes (id) on delete cascade,
  participant_id uuid not null references public.meet_participants (id) on delete cascade,
  joined_at      timestamptz not null,
  left_at        timestamptz
);
create index if not exists meet_attendance_class on public.meet_attendance (class_id, participant_id);
create index if not exists meet_attendance_when on public.meet_attendance (joined_at);

create table if not exists public.meet_recordings (
  id           uuid primary key default gen_random_uuid(),
  class_id     uuid not null references public.meet_classes (id) on delete cascade,
  status       text not null default 'requested' check (status in ('requested', 'recording', 'processing', 'ready', 'failed', 'deleted')),
  provider_id  text unique,                             -- the provider's recording job
  storage_key  text,
  size_bytes   bigint,
  duration_s   int,
  error        text,
  requested_at timestamptz not null default now(),
  started_at   timestamptz,
  ended_at     timestamptz,
  ready_at     timestamptz,
  -- "ready" always means a checked file in our own storage
  check (status <> 'ready' or (storage_key is not null and size_bytes > 0))
);
alter table public.meet_recordings drop constraint if exists meet_recordings_status_check;
alter table public.meet_recordings add constraint meet_recordings_status_check check (status in ('requested', 'recording', 'processing', 'ready', 'failed', 'deleted'));
-- The sound on its own, made after the video is saved
alter table public.meet_recordings add column if not exists audio_status text not null default 'none' check (audio_status in ('none', 'making', 'ready', 'failed'));
alter table public.meet_recordings add column if not exists audio_key    text;
alter table public.meet_recordings add column if not exists audio_bytes  bigint;
alter table public.meet_recordings add column if not exists audio_tries  int not null default 0;
alter table public.meet_recordings add column if not exists audio_until  timestamptz;
create index if not exists meet_recordings_class on public.meet_recordings (class_id, requested_at);
create index if not exists meet_recordings_ready on public.meet_recordings (status, ready_at desc);
-- Two recordings can't run in one class at the same time
create unique index if not exists meet_recordings_one_active on public.meet_recordings (class_id)
  where status in ('requested', 'recording');

-- Copying a finished recording into R2, in pieces, so it can stop and resume
create table if not exists public.meet_recording_jobs (
  recording_id uuid primary key references public.meet_recordings (id) on delete cascade,
  source_url   text,
  total_bytes  bigint,
  upload_id    text,
  parts        jsonb not null default '[]'::jsonb,
  attempts     int not null default 0,
  locked_until timestamptz,
  last_error   text,
  done_at      timestamptz,
  created_at   timestamptz not null default now()
);

create table if not exists public.meet_chat (
  id             bigint generated always as identity primary key,
  class_id       uuid not null references public.meet_classes (id) on delete cascade,
  participant_id uuid references public.meet_participants (id) on delete set null,
  author         text not null,
  kind           text not null default 'message' check (kind in ('message', 'announcement', 'system')),
  body           text not null check (char_length(btrim(body)) between 1 and 1000),
  created_at     timestamptz not null default now()
);
create index if not exists meet_chat_class on public.meet_chat (class_id, id);

create table if not exists public.meet_notifications (
  id           bigint generated always as identity primary key,
  user_id      uuid not null references public.profiles (id) on delete cascade,
  kind         text not null check (kind in ('scheduled', 'rescheduled', 'cancelled', 'reminder', 'live', 'recording')),
  title        text not null,
  body         text not null default '',
  url          text not null,
  read_at      timestamptz,
  created_at   timestamptz not null default now()
);
create index if not exists meet_notifications_user on public.meet_notifications (user_id, id desc);

-- Messages waiting to go out by phone notification or email. Adding a
-- channel means adding a sender in src/server/deliver.ts.
create table if not exists public.meet_deliveries (
  id         bigint generated always as identity primary key,
  channel    text not null check (channel in ('push', 'email')),
  user_id    uuid references public.profiles (id) on delete cascade,
  email      text,
  payload    jsonb not null,
  attempts   int not null default 0,
  next_at    timestamptz not null default now(),
  sent_at    timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists meet_deliveries_due on public.meet_deliveries (next_at) where sent_at is null;

create table if not exists public.meet_webhook_events (
  id          text primary key,
  type        text not null,
  received_at timestamptz not null default now()
);

create table if not exists public.meet_rate (
  key      text not null,
  slot     bigint not null,
  hits     int not null default 1,
  primary key (key, slot)
);

create table if not exists public.meet_activity (
  id         bigint generated always as identity primary key,
  actor      uuid references public.profiles (id) on delete set null,
  action     text not null,
  detail     text not null default '',
  created_at timestamptz not null default now()
);

do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public' and tablename like 'meet\_%' loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;

-- --------------------------------------------------------------- People

-- 'admin' | 'instructor' | 'student', or null for no access (visitors, banned)
create or replace function public.meet_role(actor uuid) returns text
language sql stable security definer set search_path = public as $$
  select case
           when p.banned_at is not null then null
           when p.is_sensei then 'admin'
           when r.role is not null then r.role
           when p.is_student then 'student'
         end
  from public.profiles p left join public.meet_roles r on r.user_id = p.id
  where p.id = actor
$$;

create or replace function public.meet_need(actor uuid, variadic roles text[]) returns text
language plpgsql stable security definer set search_path = public as $$
declare r text := public.meet_role(actor);
begin
  if r is null then raise exception 'no_access'; end if;
  if not r = any (roles) then raise exception 'not_allowed'; end if;
  return r;
end $$;

create or replace function public.meet_me(actor uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r text := public.meet_role(actor);
begin
  if r is null then raise exception 'no_access'; end if;
  return (select jsonb_build_object('id', p.id, 'name', p.name, 'avatar', p.avatar_url, 'phase', p.phase, 'role', r,
            'unread', (select count(*) from public.meet_notifications n where n.user_id = p.id and n.read_at is null))
          from public.profiles p where p.id = actor);
end $$;

create or replace function public.meet_log(actor uuid, action text, detail text) returns void
language sql security definer set search_path = public as $$
  insert into public.meet_activity (actor, action, detail) values (actor, action, left(coalesce(detail, ''), 200))
$$;

-- Admin: everyone. Instructor: students only, to choose who may join a class.
create or replace function public.meet_people(actor uuid, q text, want text, page int) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r text := public.meet_need(actor, 'admin', 'instructor');
begin
  return (
    with hits as (
      select p.id, p.name, p.handle, p.avatar_url as avatar, p.phase, public.meet_role(p.id) as role, p.is_sensei as owner,
             p.banned_at is not null as banned, count(*) over () as total
      from public.profiles p
      where (coalesce(q, '') = '' or p.name ilike '%' || q || '%' or p.handle ilike '%' || q || '%')
        and (case when r = 'admin' then coalesce(want, '') = '' or public.meet_role(p.id) = want
                  else public.meet_role(p.id) = 'student' end)
      order by p.name, p.id
      limit 30 offset 30 * greatest(coalesce(page, 1) - 1, 0))
    select jsonb_build_object('total', coalesce(max(total), 0), 'items', coalesce(jsonb_agg(to_jsonb(hits) - 'total'), '[]')) from hits);
end $$;

create or replace function public.meet_set_role(actor uuid, uid uuid, role text) returns void
language plpgsql security definer set search_path = public as $$
declare who text;
begin
  perform public.meet_need(actor, 'admin');
  if actor = uid then raise exception 'not_yourself'; end if;
  select name into who from public.profiles where id = uid and not is_sensei;
  if who is null then raise exception 'not_found'; end if;
  if role in ('admin', 'instructor') then
    insert into public.meet_roles (user_id, role, granted_by) values (uid, meet_set_role.role, actor)
    on conflict (user_id) do update set role = excluded.role, granted_by = excluded.granted_by;
  elsif role = 'student' then
    delete from public.meet_roles where user_id = uid;
  else
    raise exception 'bad_input';
  end if;
  perform public.meet_log(actor, 'Changed role', who || ' is now ' || role);
end $$;

-- ------------------------------------------------------- Who can do what

create or replace function public.meet_can_manage(actor uuid, cid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select case public.meet_role(actor)
                            when 'admin' then true
                            when 'instructor' then c.instructor_id = actor
                            else false end
                   from public.meet_classes c where c.id = cid), false)
$$;

-- Staff can open any class. Students need to be in its audience.
create or replace function public.meet_can_attend(actor uuid, cid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((
    select case when public.meet_role(actor) in ('admin', 'instructor') then true
                when public.meet_role(actor) = 'student' then
                  case c.audience
                    when 'all' then true
                    when 'phases' then (select p.phase = any (c.audience_phases) from public.profiles p where p.id = actor)
                    else exists (select 1 from public.meet_class_students s where s.class_id = c.id and s.user_id = actor)
                  end
                else false end
    from public.meet_classes c where c.id = cid), false)
$$;

create or replace function public.meet_manage(actor uuid, cid uuid) returns public.meet_classes
language plpgsql stable security definer set search_path = public as $$
declare c public.meet_classes;
begin
  select * into c from public.meet_classes where id = cid;
  if not found or not public.meet_can_attend(actor, cid) then raise exception 'not_found'; end if;
  if not public.meet_can_manage(actor, cid) then raise exception 'not_allowed'; end if;
  return c;
end $$;

-- What a browser may know about a class. No room id.
create or replace function public.meet_card(c public.meet_classes) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', c.id, 'slug', c.slug, 'title', c.title, 'description', c.description, 'startsAt', c.starts_at,
    'durationMin', c.duration_min, 'phase', c.phase, 'status', c.status, 'startedAt', c.started_at, 'endedAt', c.ended_at,
    'recorded', exists (select 1 from public.meet_recordings r where r.class_id = c.id and r.status in ('processing', 'ready', 'deleted')),
    'instant', c.instant,
    'instructor', (select jsonb_build_object('id', p.id, 'name', p.name, 'avatar', p.avatar_url, 'bio', p.bio)
                   from public.profiles p where p.id = c.instructor_id))
$$;

-- -------------------------------------------------------- Notifications

create or replace function public.meet_audience(cid uuid) returns setof uuid
language sql stable security definer set search_path = public as $$
  select p.id from public.profiles p where public.meet_role(p.id) = 'student' and public.meet_can_attend(p.id, cid)
$$;

create or replace function public.meet_notify_class(cid uuid, kind text, title text, body text, url text) returns void
language plpgsql security definer set search_path = public, auth as $$
begin
  insert into public.meet_notifications (user_id, kind, title, body, url)
  select a, meet_notify_class.kind, meet_notify_class.title, meet_notify_class.body, meet_notify_class.url from public.meet_audience(cid) a;
  insert into public.meet_deliveries (channel, user_id, payload)
  select 'push', a, jsonb_build_object('title', title, 'body', body, 'url', url, 'tag', 'meet-' || cid) from public.meet_audience(cid) a;
  -- A class starting right now is only useful on a phone, not in an inbox
  if kind <> 'live' then
    insert into public.meet_deliveries (channel, user_id, email, payload)
    select 'email', u.id, u.email, jsonb_build_object('title', title, 'body', body, 'url', url)
    from public.meet_audience(cid) a join auth.users u on u.id = a where u.email is not null;
  end if;
end $$;

create or replace function public.meet_when(t timestamptz) returns text
language sql stable as $$ select to_char(t at time zone 'Africa/Lagos', 'FMDy FMDD Mon, FMHH12:MI AM') || ' (Lagos)' $$;

create or replace function public.meet_notifications_list(actor uuid, before bigint) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.meet_need(actor, 'admin', 'instructor', 'student');
  return (select coalesce(jsonb_agg(x order by (x ->> 'id')::bigint desc), '[]') from (
    select jsonb_build_object('id', id, 'kind', kind, 'title', title, 'body', body, 'url', url, 'read', read_at is not null, 'at', created_at) as x
    from public.meet_notifications where user_id = actor and (before is null or id < before) order by id desc limit 20) t);
end $$;

create or replace function public.meet_notifications_read(actor uuid) returns void
language sql security definer set search_path = public as $$
  update public.meet_notifications set read_at = now() where user_id = actor and read_at is null
$$;

-- --------------------------------------------------------------- Classes

create or replace function public.meet_slug(title text) returns text
language plpgsql volatile security definer set search_path = public as $$
declare
  base text := left(trim(both '-' from regexp_replace(lower(title), '[^a-z0-9]+', '-', 'g')), 50);
  s text;
begin
  base := trim(both '-' from base);
  if base = '' then base := 'class'; end if;
  s := base;
  while exists (select 1 from public.meet_classes where slug = s) loop
    s := base || '-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 5);
  end loop;
  return s;
end $$;

-- Create (cid null) or edit a class. Tells students when it's new or moves.
create or replace function public.meet_class_save(actor uuid, cid uuid, d jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  r text := public.meet_need(actor, 'admin', 'instructor');
  was public.meet_classes;
  c public.meet_classes;
  cfg public.meet_settings;
  teacher uuid := coalesce(nullif(d ->> 'instructorId', '')::uuid, actor);
begin
  select * into cfg from public.meet_settings where id = 1;
  if r = 'instructor' then teacher := actor; end if;
  if coalesce(public.meet_role(teacher), '') not in ('admin', 'instructor') then raise exception 'bad_instructor'; end if;
  if cid is not null then
    was := public.meet_manage(actor, cid);
    if was.status <> 'scheduled' then raise exception 'already_started'; end if;
  end if;
  if (d ->> 'startsAt')::timestamptz < now() - interval '5 minutes' and (cid is null or (d ->> 'startsAt')::timestamptz <> was.starts_at) then
    raise exception 'in_the_past';
  end if;
  if d ->> 'audience' = 'phases' and jsonb_array_length(coalesce(d -> 'audiencePhases', '[]')) = 0 then raise exception 'pick_phases'; end if;
  if d ->> 'audience' = 'selected' and jsonb_array_length(coalesce(d -> 'students', '[]')) = 0 then raise exception 'pick_students'; end if;

  if cid is null then
    insert into public.meet_classes (slug, title, instructor_id, starts_at, duration_min, created_by, instant, media, chat_open)
    values (public.meet_slug(d ->> 'title'), d ->> 'title', teacher, (d ->> 'startsAt')::timestamptz, (d ->> 'durationMin')::int, actor, coalesce((d ->> 'instant')::boolean, false),
            jsonb_build_object('mic', cfg.student_mic, 'cam', cfg.student_cam, 'screen', cfg.student_screen), cfg.chat_open)
    returning * into c;
  else
    c := was;
  end if;

  update public.meet_classes set
    title = d ->> 'title', description = coalesce(d ->> 'description', ''), instructor_id = teacher,
    starts_at = (d ->> 'startsAt')::timestamptz, duration_min = (d ->> 'durationMin')::int,
    phase = (d ->> 'phase')::smallint,
    audience = coalesce(d ->> 'audience', 'all'),
    audience_phases = array(select jsonb_array_elements_text(coalesce(d -> 'audiencePhases', '[]'))::smallint),
    guests_allowed = coalesce((d ->> 'guestsAllowed')::boolean, true),
    objectives = array(select jsonb_array_elements_text(coalesce(d -> 'objectives', '[]'))),
    resources = coalesce(d -> 'resources', '[]'),
    reminded_at = case when starts_at <> (d ->> 'startsAt')::timestamptz then null else reminded_at end,
    updated_at = now()
  where id = c.id returning * into c;

  delete from public.meet_class_students where class_id = c.id;
  if c.audience = 'selected' then
    insert into public.meet_class_students (class_id, user_id)
    select c.id, p.id from public.profiles p
    where p.id in (select jsonb_array_elements_text(d -> 'students')::uuid) and p.is_student;
  end if;

  if cid is null then
    if not c.instant then
      perform public.meet_notify_class(c.id, 'scheduled', 'New class: ' || c.title, public.meet_when(c.starts_at), '/classes/' || c.slug);
    end if;
    perform public.meet_log(actor, 'Scheduled a class', c.title);
  elsif was.starts_at <> c.starts_at then
    perform public.meet_notify_class(c.id, 'rescheduled', 'Moved: ' || c.title, 'Now ' || public.meet_when(c.starts_at), '/classes/' || c.slug);
    perform public.meet_log(actor, 'Moved a class', c.title);
  end if;
  return public.meet_card(c);
end $$;

-- A new topic, before, during or after the class. The link stays the same. Returns the room to tell, if one is open.
create or replace function public.meet_class_rename(actor uuid, cid uuid, title text) returns text
language plpgsql security definer set search_path = public as $$
declare c public.meet_classes := public.meet_manage(actor, cid);
begin
  update public.meet_classes set title = meet_class_rename.title, updated_at = now() where id = cid;
  return case when c.status = 'live' then c.room_id end;
end $$;

create or replace function public.meet_class_cancel(actor uuid, cid uuid) returns void
language plpgsql security definer set search_path = public as $$
declare c public.meet_classes := public.meet_manage(actor, cid);
begin
  if c.status <> 'scheduled' then raise exception 'already_started'; end if;
  update public.meet_classes set status = 'cancelled', updated_at = now() where id = cid;
  update public.meet_invites set revoked_at = now() where class_id = cid and revoked_at is null;
  perform public.meet_notify_class(cid, 'cancelled', 'Cancelled: ' || c.title, 'It was planned for ' || public.meet_when(c.starts_at), '/classes/' || c.slug);
  perform public.meet_log(actor, 'Cancelled a class', c.title);
end $$;

-- Admin only. Returns the files to delete from storage.
create or replace function public.meet_class_delete(actor uuid, cid uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare c public.meet_classes; keys jsonb;
begin
  perform public.meet_need(actor, 'admin');
  c := public.meet_manage(actor, cid);
  if c.status = 'live' then raise exception 'end_it_first'; end if;
  select coalesce(jsonb_agg(k), '[]') into keys from (
    select storage_key as k from public.meet_recordings where class_id = cid and storage_key is not null
    union all select audio_key from public.meet_recordings where class_id = cid and audio_key is not null
    union all select c.thumbnail_key where c.thumbnail_key is not null) t;
  delete from public.meet_classes where id = cid;
  perform public.meet_log(actor, 'Deleted a class', c.title);
  return keys;
end $$;

-- scope: 'upcoming' (live first), 'past'. mine: an instructor's own classes.
create or replace function public.meet_class_list(actor uuid, scope text, mine boolean, page int, size int) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare lim int := least(greatest(coalesce(size, 12), 1), 50);
begin
  perform public.meet_need(actor, 'admin', 'instructor', 'student');
  return (
    with hits as (
      select c, count(*) over () as total,
             row_number() over (order by (c.status = 'live') desc,
                                         case when scope = 'past' then c.starts_at end desc,
                                         case when scope <> 'past' then c.starts_at end asc, c.id) as n
      from public.meet_classes c
      where public.meet_can_attend(actor, c.id)
        and (not coalesce(mine, false) or c.instructor_id = actor)
        and case when scope = 'past' then c.status in ('ended', 'cancelled')
                                          or (c.status = 'scheduled' and c.starts_at + make_interval(mins => c.duration_min) + interval '2 hours' < now())
                 else c.status = 'live'
                      or (c.status = 'scheduled' and c.starts_at + make_interval(mins => c.duration_min) + interval '2 hours' >= now()) end
      order by n limit lim offset lim * greatest(coalesce(page, 1) - 1, 0))
    select jsonb_build_object('total', coalesce(max(total), 0), 'items', coalesce(jsonb_agg(public.meet_card(c) order by n), '[]')) from hits);
end $$;

-- ref is the class id or its slug
create or replace function public.meet_class_get(actor uuid, ref text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare c public.meet_classes; manage boolean;
begin
  perform public.meet_need(actor, 'admin', 'instructor', 'student');
  select * into c from public.meet_classes where id::text = ref or slug = ref;
  if not found or not public.meet_can_attend(actor, c.id) then raise exception 'not_found'; end if;
  manage := public.meet_can_manage(actor, c.id);
  return public.meet_card(c) || jsonb_build_object(
    'objectives', c.objectives, 'resources', c.resources, 'canManage', manage,
    'recordings', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'status', r.status, 'durationS', r.duration_s, 'error', case when manage then r.error end) order by r.requested_at), '[]')
                   from public.meet_recordings r where r.class_id = c.id and manage))
    || case when manage then jsonb_build_object(
         'audience', c.audience, 'audiencePhases', c.audience_phases, 'guestsAllowed', c.guests_allowed,
         'students', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name) order by p.name), '[]')
                      from public.meet_class_students s join public.profiles p on p.id = s.user_id where s.class_id = c.id))
       else '{}'::jsonb end;
end $$;

-- Choices for the schedule form
create or replace function public.meet_form_options(actor uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r text := public.meet_need(actor, 'admin', 'instructor');
begin
  return jsonb_build_object(
    'instructors', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name) order by name), '[]') from public.profiles
                    where (is_sensei or id in (select user_id from public.meet_roles)) and (r = 'admin' or id = actor)));
end $$;

-- --------------------------------------------------------- Joining link

drop function if exists public.meet_invite_create(uuid, uuid, text, text, text, int, int, text);
drop function if exists public.meet_invite_list(uuid, uuid);
drop function if exists public.meet_invite_revoke(uuid, uuid);

-- Opens the class's link, or keeps it open longer. It stops working 6 hours
-- after the start time, when the class ends, or when guests are switched off.
create or replace function public.meet_share(actor uuid, cid uuid, hash text) returns void
language plpgsql security definer set search_path = public as $$
declare c public.meet_classes := public.meet_manage(actor, cid);
begin
  if not c.guests_allowed then raise exception 'guests_off'; end if;
  if c.status not in ('scheduled', 'live') then raise exception 'class_over'; end if;
  insert into public.meet_invites (class_id, token_hash, expires_at, created_by)
  values (cid, hash, greatest(now(), c.starts_at) + interval '6 hours', actor)
  on conflict (token_hash) do update set expires_at = excluded.expires_at;
end $$;

create or replace function public.meet_invite_usable(i public.meet_invites, c public.meet_classes) returns boolean
language sql stable as $$
  select i.revoked_at is null and i.expires_at > now() and c.guests_allowed and c.status in ('scheduled', 'live')
$$;

-- What the guest page shows before they type a name
create or replace function public.meet_invite_peek(hash text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare i public.meet_invites; c public.meet_classes;
begin
  select * into i from public.meet_invites where token_hash = hash;
  if not found then raise exception 'bad_invite'; end if;
  select * into c from public.meet_classes where id = i.class_id;
  if not public.meet_invite_usable(i, c) then raise exception 'bad_invite'; end if;
  return (select jsonb_build_object('title', c.title, 'slug', c.slug, 'startsAt', c.starts_at, 'live', c.status = 'live', 'instructor', p.name, 'photo', p.avatar_url)
          from (select 1) one left join public.profiles p on p.id = c.instructor_id);
end $$;

create or replace function public.meet_may_attend(actor uuid, ref text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select public.meet_can_attend(actor, id) from public.meet_classes where slug = ref), false)
$$;

create or replace function public.meet_invite_accept(hash text, guest_name text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare i public.meet_invites; c public.meet_classes; pid uuid;
begin
  select * into i from public.meet_invites where token_hash = hash;
  if not found then raise exception 'bad_invite'; end if;
  select * into c from public.meet_classes where id = i.class_id;
  if not public.meet_invite_usable(i, c) then raise exception 'bad_invite'; end if;
  insert into public.meet_participants (class_id, invite_id, name, kind) values (c.id, i.id, left(btrim(guest_name), 60), 'guest') returning id into pid;
  return jsonb_build_object('participant', pid, 'slug', c.slug, 'expiresAt', i.expires_at);
end $$;

-- ------------------------------------------------------- Entering a room

-- The person asking, as a participant of this class. Members are found by
-- account; guests by the participant id in their signed cookie. A member whose
-- account can't open this class can still be its guest. Everything
-- done inside a classroom goes through here.
create or replace function public.meet_whoami(actor uuid, guest uuid, cid uuid) returns public.meet_participants
language plpgsql stable security definer set search_path = public as $$
declare p public.meet_participants; c public.meet_classes; i public.meet_invites;
begin
  if actor is not null and public.meet_can_attend(actor, cid) then
    select * into p from public.meet_participants where class_id = cid and user_id = actor;
  elsif guest is not null then
    select * into p from public.meet_participants where id = guest and class_id = cid and kind = 'guest';
    if found then
      select * into i from public.meet_invites where id = p.invite_id;
      select * into c from public.meet_classes where id = cid;
      if not public.meet_invite_usable(i, c) then raise exception 'bad_invite'; end if;
    end if;
  end if;
  if p.id is null then raise exception 'not_found'; end if;
  return p;
end $$;

create or replace function public.meet_media(c public.meet_classes, p public.meet_participants) returns jsonb
language sql stable as $$
  select case when p.kind = 'host' then '{"mic": true, "cam": true, "screen": true}'::jsonb else c.media || p.media end
$$;

-- Everyone let into a class, by participant id: the name and photo from their
-- Connect profile as it is now. Guests only have the name they typed.
create or replace function public.meet_class_faces(cid uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(p.id, jsonb_build_object('name', coalesce(pr.name, p.name), 'photo', pr.avatar_url)), '{}')
  from public.meet_participants p left join public.profiles pr on pr.id = p.user_id
  where p.class_id = cid and p.admission = 'admitted'
$$;

create or replace function public.meet_faces(actor uuid, guest uuid, cid uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare p public.meet_participants := public.meet_whoami(actor, guest, cid);
begin
  if p.admission <> 'admitted' then raise exception 'not_in_class'; end if;
  return public.meet_class_faces(cid);
end $$;

-- Ask to enter. Called again every few seconds while waiting.
--   state: 'waiting' (class not started, or not let in yet), 'in', 'rejected',
--          'removed', 'over', 'full'
-- Only 'in' carries the room id, and only the server sees it.
create or replace function public.meet_knock(actor uuid, guest uuid, ref text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  c public.meet_classes; p public.meet_participants; cfg public.meet_settings;
  host boolean; state text; inside int;
begin
  select * into c from public.meet_classes where id::text = ref or slug = ref;
  if not found then raise exception 'not_found'; end if;
  if actor is not null and not public.meet_can_attend(actor, c.id) then actor := null; end if;
  if actor is not null then
    host := public.meet_can_manage(actor, c.id);
    insert into public.meet_participants (class_id, user_id, name, kind, admission)
    select c.id, actor, pr.name, case when host then 'host' else 'student' end,
           case when host then 'admitted' else 'waiting' end
    from public.profiles pr where pr.id = actor
    on conflict (class_id, user_id) do update set last_seen_at = now(), name = excluded.name, kind = excluded.kind,
      admission = case when excluded.kind = 'host' then 'admitted' else meet_participants.admission end;
  end if;
  p := public.meet_whoami(actor, guest, c.id);
  if actor is null then update public.meet_participants set last_seen_at = now() where id = p.id; end if;

  select * into cfg from public.meet_settings where id = 1;
  state := case
    when c.status in ('ended', 'cancelled') then 'over'
    when p.admission in ('rejected', 'removed') then p.admission
    when c.status = 'scheduled' or p.admission = 'waiting' then 'waiting'
    else 'in' end;
  if state = 'in' and p.kind <> 'host' then
    select count(distinct a.participant_id) into inside from public.meet_attendance a where a.class_id = c.id and a.left_at is null and a.participant_id <> p.id;
    if inside >= cfg.max_participants then state := 'full'; end if;
  end if;
  return jsonb_build_object('state', state, 'class', public.meet_card(c), 'participant', p.id, 'name', p.name, 'kind', p.kind,
    'photo', (select avatar_url from public.profiles where id = p.user_id), 'started', c.status = 'live', 'media', public.meet_media(c, p), 'chatOpen', c.chat_open, 'classMedia', c.media,
    'recording', exists (select 1 from public.meet_recordings r where r.class_id = c.id and r.status = 'recording'),
    'canRecord', p.kind = 'host' and public.meet_role(p.user_id) = 'admin',
    'spentS', coalesce((select seconds from public.meet_attended a where a.participant_id = p.id), 0),
    'roomId', case when state = 'in' then c.room_id end);
end $$;

-- Someone's own open connections to a class
create or replace function public.meet_my_peers(actor uuid, guest uuid, ref text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare c public.meet_classes; p public.meet_participants;
begin
  select * into c from public.meet_classes where id::text = ref or slug = ref;
  if not found then raise exception 'not_found'; end if;
  p := public.meet_whoami(actor, guest, c.id);
  return jsonb_build_object('roomId', c.room_id, 'peers',
    (select coalesce(jsonb_agg(a.peer_id), '[]') from public.meet_attendance a where a.participant_id = p.id and a.left_at is null));
end $$;

create or replace function public.meet_set_room(cid uuid, room text) returns void
language sql security definer set search_path = public as $$
  update public.meet_classes set room_id = room where id = cid and room_id is null
$$;

-- For the server's own calls to the video provider, after checking who asks
create or replace function public.meet_room(actor uuid, cid uuid) returns text
language plpgsql stable security definer set search_path = public as $$
begin
  return (public.meet_manage(actor, cid)).room_id;
end $$;

create or replace function public.meet_recorder_room(cid uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('roomId', case when status = 'live' then room_id end, 'title', title, 'faces', public.meet_class_faces(cid)) from public.meet_classes where id = cid
$$;

create or replace function public.meet_class_start(actor uuid, cid uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare c public.meet_classes := public.meet_manage(actor, cid); cfg public.meet_settings; first boolean := false; used numeric;
begin
  if c.status in ('ended', 'cancelled') then raise exception 'class_over'; end if;
  if c.room_id is null then raise exception 'no_room'; end if;
  select * into cfg from public.meet_settings where id = 1;
  if c.status = 'scheduled' then
    if cfg.block_over_budget then
      select (public.meet_usage(date_trunc('month', now()), now()) ->> 'minutes')::numeric into used;
      if used >= cfg.monthly_minutes then raise exception 'over_budget'; end if;
    end if;
    -- Two clicks or two tabs: only one of them starts it
    update public.meet_classes set status = 'live', started_at = now(), updated_at = now() where id = cid and status = 'scheduled';
    first := found;
  end if;
  if first then
    if not c.instant then perform public.meet_notify_class(cid, 'live', 'Live now: ' || c.title, 'Tap to join.', '/room/' || c.slug); end if;
    perform public.meet_log(actor, 'Started a class', c.title);
  end if;
  return jsonb_build_object('roomId', c.room_id, 'first', first);
end $$;

create or replace function public.meet_class_close(cid uuid, at_ timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare c public.meet_classes;
begin
  update public.meet_classes set status = 'ended', ended_at = at_, updated_at = now() where id = cid and status = 'live' returning * into c;
  if not found then return null; end if;
  update public.meet_attendance set left_at = greatest(joined_at, at_) where class_id = cid and left_at is null;
  update public.meet_invites set revoked_at = at_ where class_id = cid and revoked_at is null;
  return jsonb_build_object('roomId', c.room_id);
end $$;

create or replace function public.meet_class_end(actor uuid, cid uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare c public.meet_classes := public.meet_manage(actor, cid);
begin
  if c.status <> 'live' then raise exception 'not_live'; end if;
  perform public.meet_log(actor, 'Ended a class', c.title);
  return public.meet_class_close(cid, now());
end $$;

create or replace function public.meet_waiting(actor uuid, cid uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform public.meet_manage(actor, cid);
  -- The instructor's classroom asks this every few seconds, which also shows they're still there
  update public.meet_participants set last_seen_at = now() where class_id = cid and user_id = actor;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', coalesce(pr.name, p.name), 'photo', pr.avatar_url, 'kind', p.kind) order by p.created_at), '[]')
          from public.meet_participants p left join public.profiles pr on pr.id = p.user_id
          where p.class_id = cid and p.admission = 'waiting' and p.last_seen_at > now() - interval '40 seconds');
end $$;

-- decision: 'admitted' | 'rejected' | 'removed'. ids null = everyone waiting.
create or replace function public.meet_decide(actor uuid, cid uuid, pid uuid, decision text) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  perform public.meet_manage(actor, cid);
  if decision not in ('admitted', 'rejected', 'removed') then raise exception 'bad_input'; end if;
  update public.meet_participants set admission = decision
  where class_id = cid and kind <> 'host' and (id = pid or (pid is null and admission = 'waiting' and decision <> 'removed'));
  get diagnostics n = row_count;
  if n = 0 and pid is not null then raise exception 'not_found'; end if;
  return n;
end $$;

-- Mic, camera and screen permissions: for the whole class (pid null, which
-- also clears earlier one-person changes to the same setting) or one person.
create or replace function public.meet_allow(actor uuid, cid uuid, pid uuid, patch jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare c public.meet_classes := public.meet_manage(actor, cid); p public.meet_participants;
begin
  if pid is null then
    update public.meet_classes set media = media || patch, updated_at = now() where id = cid returning * into c;
    update public.meet_participants set media = media - array(select jsonb_object_keys(patch)) where class_id = cid;
    return c.media;
  end if;
  update public.meet_participants set media = media || patch where id = pid and class_id = cid and kind <> 'host' returning * into p;
  if not found then raise exception 'not_found'; end if;
  return public.meet_media(c, p);
end $$;

create or replace function public.meet_chat_open(actor uuid, cid uuid, open_ boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.meet_manage(actor, cid);
  update public.meet_classes set chat_open = open_ where id = cid;
end $$;

create or replace function public.meet_guests(actor uuid, cid uuid, allowed boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.meet_manage(actor, cid);
  update public.meet_classes set guests_allowed = allowed where id = cid;
end $$;

-- ------------------------------------------------------------------ Chat

create or replace function public.meet_chat_row(m public.meet_chat) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', m.id, 'by', m.participant_id, 'author', m.author, 'kind', m.kind, 'body', m.body, 'at', m.created_at,
    'host', coalesce((select kind = 'host' from public.meet_participants where id = m.participant_id), false))
$$;

create or replace function public.meet_chat_post(actor uuid, guest uuid, cid uuid, body text, kind text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare p public.meet_participants := public.meet_whoami(actor, guest, cid); c public.meet_classes; m public.meet_chat;
begin
  select * into c from public.meet_classes where id = cid;
  if c.status <> 'live' or p.admission <> 'admitted' then raise exception 'not_in_class'; end if;
  if p.kind <> 'host' and (kind <> 'message' or not c.chat_open) then
    raise exception '%', case when kind <> 'message' then 'not_allowed' else 'chat_closed' end;
  end if;
  insert into public.meet_chat (class_id, participant_id, author, kind, body) values (cid, p.id, p.name, meet_chat_post.kind, btrim(meet_chat_post.body)) returning * into m;
  return public.meet_chat_row(m) || jsonb_build_object('roomId', c.room_id);
end $$;

-- People who were let in can read it; so can the class's own staff later.
create or replace function public.meet_chat_list(actor uuid, guest uuid, cid uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare p public.meet_participants;
begin
  if actor is null or not public.meet_can_manage(actor, cid) then
    p := public.meet_whoami(actor, guest, cid);
    if p.admission <> 'admitted' then raise exception 'not_in_class'; end if;
  end if;
  return (select coalesce(jsonb_agg(public.meet_chat_row(t::public.meet_chat) order by t.id), '[]')
          from (select * from public.meet_chat where class_id = cid order by id desc limit 200) t);
end $$;

-- Replaced: students no longer watch in Meet
drop function if exists public.meet_recording_publish(uuid, uuid, boolean);
drop function if exists public.meet_can_watch(uuid, public.meet_recordings);
alter table public.meet_recordings drop column if exists published;

-- ------------------------------------------------------------ Recordings

-- Reserve a recording before asking the provider. Null when one is running.
create or replace function public.meet_recording_request(actor uuid, cid uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare c public.meet_classes := public.meet_manage(actor, cid); rid uuid;
begin
  perform public.meet_need(actor, 'admin');
  if c.status <> 'live' then raise exception 'not_live'; end if;
  insert into public.meet_recordings (class_id) values (cid)
  on conflict (class_id) where status in ('requested', 'recording') do nothing returning id into rid;
  return rid;
end $$;

-- Replaced: classes used to be recorded by themselves
drop function if exists public.meet_recording_auto(uuid);

-- For stopping one. Only admins record.
create or replace function public.meet_recording_room(actor uuid, cid uuid) returns text
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.meet_need(actor, 'admin');
  return (select room_id from public.meet_classes where id = cid);
end $$;

create or replace function public.meet_recording_accepted(rid uuid, provider text) returns void
language sql security definer set search_path = public as $$
  update public.meet_recordings set provider_id = provider where id = rid and provider_id is null
$$;

create or replace function public.meet_recording_fail(rid uuid, reason text) returns void
language plpgsql security definer set search_path = public as $$
declare t text;
begin
  update public.meet_recordings set status = 'failed', error = left(reason, 300), ended_at = coalesce(ended_at, now())
  where id = rid and status not in ('ready', 'failed');
  if found then
    select c.title into t from public.meet_classes c join public.meet_recordings r on r.class_id = c.id where r.id = rid;
    perform public.meet_log(null, 'Recording failed', t || ': ' || reason);
  end if;
end $$;

-- The provider finished a file. Marks it as processing and queues the copy to R2.
create or replace function public.meet_recording_finished(rid uuid, url text, seconds int, bytes bigint, began timestamptz, stopped timestamptz) returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.meet_recordings set status = 'processing', duration_s = seconds, started_at = coalesce(began, started_at), ended_at = coalesce(stopped, now()), error = null
  where id = rid and status in ('requested', 'recording', 'failed');
  if not found then return; end if;
  insert into public.meet_recording_jobs (recording_id, source_url, total_bytes) values (rid, url, bytes)
  on conflict (recording_id) do update set source_url = excluded.source_url, total_bytes = excluded.total_bytes,
    attempts = 0, locked_until = null, done_at = null, last_error = null;
end $$;

-- Take the next copy to work on. The lock runs out by itself if a server dies.
create or replace function public.meet_copy_claim(seconds int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare j public.meet_recording_jobs; cid uuid;
begin
  select * into j from public.meet_recording_jobs
  where done_at is null and attempts < 12 and (locked_until is null or locked_until < now())
  order by created_at limit 1 for update skip locked;
  if not found then return null; end if;
  update public.meet_recording_jobs set locked_until = now() + make_interval(secs => seconds) where recording_id = j.recording_id;
  select class_id into cid from public.meet_recordings where id = j.recording_id;
  return jsonb_build_object('id', j.recording_id, 'classId', cid, 'url', j.source_url, 'provider', (select provider_id from public.meet_recordings where id = j.recording_id), 'bytes', j.total_bytes, 'uploadId', j.upload_id, 'parts', j.parts);
end $$;

create or replace function public.meet_copy_progress(rid uuid, upload text, parts jsonb, bytes bigint, seconds int) returns void
language sql security definer set search_path = public as $$
  update public.meet_recording_jobs set upload_id = upload, parts = meet_copy_progress.parts, total_bytes = bytes, attempts = 0,
    locked_until = now() + make_interval(secs => seconds) where recording_id = rid
$$;

-- Pause (reason null) or note a failed try. Gives up after 12 in a row.
create or replace function public.meet_copy_release(rid uuid, reason text) returns void
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  update public.meet_recording_jobs set attempts = attempts + (reason is not null)::int, last_error = coalesce(left(reason, 300), last_error),
    locked_until = case when reason is null then null else now() + make_interval(mins => least(power(2, attempts)::int, 60)) end
  where recording_id = rid returning attempts into n;
  if n >= 12 then perform public.meet_recording_fail(rid, 'The file couldn’t be saved: ' || reason); end if;
end $$;

-- The video is in R2 and its size was checked. Queues the sound and tells the admins.
create or replace function public.meet_copy_done(rid uuid, key text, bytes bigint) returns void
language plpgsql security definer set search_path = public, auth as $$
declare c public.meet_classes; msg jsonb;
begin
  update public.meet_recordings set status = 'ready', storage_key = key, size_bytes = bytes, ready_at = now(), error = null, audio_status = 'making', audio_tries = 0, audio_until = null
  where id = rid and status = 'processing';
  if not found then return; end if;
  update public.meet_recording_jobs set done_at = now(), locked_until = null, source_url = null where recording_id = rid;
  select k.* into c from public.meet_classes k join public.meet_recordings r on r.class_id = k.id where r.id = rid;
  msg := jsonb_build_object('title', 'Recording ready: ' || c.title, 'body', 'Download it within 5 days and post it in Connect.', 'url', '/recordings/' || rid);
  insert into public.meet_notifications (user_id, kind, title, body, url)
  select p.id, 'recording', msg ->> 'title', msg ->> 'body', msg ->> 'url' from public.profiles p where public.meet_role(p.id) = 'admin';
  insert into public.meet_deliveries (channel, user_id, email, payload)
  select ch, u.id, case when ch = 'email' then u.email end, msg from auth.users u cross join unnest(array['push', 'email']) ch
  where public.meet_role(u.id) = 'admin' and (ch = 'push' or u.email is not null);
end $$;

-- Take the next saved video whose sound is still to be made. Three tries each.
create or replace function public.meet_audio_claim(seconds int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r public.meet_recordings;
begin
  update public.meet_recordings set audio_status = 'failed' where audio_status = 'making' and audio_tries >= 3 and audio_until < now();
  select * into r from public.meet_recordings
  where status = 'ready' and audio_status = 'making' and audio_tries < 3 and (audio_until is null or audio_until < now())
  order by ready_at limit 1 for update skip locked;
  if not found then return null; end if;
  update public.meet_recordings set audio_tries = audio_tries + 1, audio_until = now() + make_interval(secs => seconds) where id = r.id;
  return jsonb_build_object('id', r.id, 'classId', r.class_id, 'key', r.storage_key, 'bytes', r.size_bytes);
end $$;

-- key null: it can't be made from this file, so don't try again
create or replace function public.meet_audio_done(rid uuid, key text, bytes bigint) returns void
language sql security definer set search_path = public as $$
  update public.meet_recordings set audio_status = case when key is null then 'failed' else 'ready' end, audio_key = key, audio_bytes = bytes, audio_until = null where id = rid
$$;

create or replace function public.meet_recording_retry(actor uuid, rid uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r public.meet_recordings;
begin
  perform public.meet_need(actor, 'admin');
  select * into r from public.meet_recordings where id = rid;
  if not found then raise exception 'not_found'; end if;
  if r.status = 'ready' and r.audio_status = 'failed' then
    update public.meet_recordings set audio_status = 'making', audio_tries = 0, audio_until = null where id = rid;
    return;
  end if;
  if r.status <> 'failed' or not exists (select 1 from public.meet_recording_jobs where recording_id = rid) then raise exception 'cant_retry'; end if;
  update public.meet_recordings set status = 'processing', error = null where id = rid;
  update public.meet_recording_jobs set attempts = 0, locked_until = null, upload_id = null, parts = '[]' where recording_id = rid;
end $$;

-- Returns the files to delete from storage
drop function if exists public.meet_recording_delete(uuid, uuid);
create function public.meet_recording_delete(actor uuid, rid uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r public.meet_recordings; t text;
begin
  perform public.meet_need(actor, 'admin');
  delete from public.meet_recordings where id = rid and status in ('ready', 'failed') returning * into r;
  if not found then raise exception 'not_found'; end if;
  select title into t from public.meet_classes where id = r.class_id;
  perform public.meet_log(actor, 'Deleted a recording', t);
  return (select coalesce(jsonb_agg(k), '[]') from unnest(array[r.storage_key, r.audio_key]) k where k is not null);
end $$;

-- Storage costs money and recordings live in Connect, so ours are kept for 5 days
create or replace function public.meet_recording_life() returns interval language sql immutable set search_path = public as $$ select interval '5 days' $$;

create or replace function public.meet_recordings_old() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'keys', array_remove(array[storage_key, audio_key], null))), '[]')
  from (select * from public.meet_recordings where status = 'ready' and ready_at < now() - public.meet_recording_life() order by ready_at limit 50) r
$$;

-- Its files are gone. The row stays, because its minutes still count in the month's cost.
create or replace function public.meet_recording_gone(rid uuid) returns void
language sql security definer set search_path = public as $$
  update public.meet_recordings set status = 'deleted', storage_key = null, audio_key = null, size_bytes = null, audio_bytes = null, audio_status = 'none' where id = rid and status = 'ready'
$$;

-- For an admin's download: which file, and what to call it
create or replace function public.meet_recording_file(actor uuid, rid uuid, kind text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r public.meet_recordings; c public.meet_classes; k text;
begin
  perform public.meet_need(actor, 'admin');
  select * into r from public.meet_recordings where id = rid;
  k := case when r.status = 'ready' then case kind when 'audio' then r.audio_key else r.storage_key end end;
  if k is null then raise exception 'not_found'; end if;
  select * into c from public.meet_classes where id = r.class_id;
  perform public.meet_log(actor, 'Downloaded a recording', c.title || ' (' || kind || ')');
  return jsonb_build_object('key', k, 'title', c.title, 'day', to_char(c.starts_at at time zone 'Africa/Lagos', 'YYYY-MM-DD'));
end $$;

create or replace function public.meet_recording_card(r public.meet_recordings) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', r.id, 'status', r.status, 'durationS', r.duration_s, 'sizeBytes', r.size_bytes, 'audio', r.audio_status, 'audioBytes', r.audio_bytes,
    'deletesAt', case when r.status = 'ready' then r.ready_at + public.meet_recording_life() end,
    'at', coalesce(r.started_at, r.requested_at), 'error', r.error, 'thumbnailKey', c.thumbnail_key, 'class', public.meet_card(c))
  from public.meet_classes c where c.id = r.class_id
$$;

-- Recordings are for admins. They post them in Connect, which is where students watch.
-- f: { phase, instructor, from, to, q, all (include unfinished) }
create or replace function public.meet_recording_list(actor uuid, f jsonb, page int, size int) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare lim int := least(greatest(coalesce(size, 12), 1), 50);
begin
  perform public.meet_need(actor, 'admin');
  return (
    with hits as (
      select x as rec, count(*) over () as total, row_number() over (order by c.starts_at desc, x.requested_at desc) as n
      from public.meet_recordings x join public.meet_classes c on c.id = x.class_id
      where (x.status = 'ready' or (x.status <> 'deleted' and coalesce((f ->> 'all')::boolean, false)))
        and (f ->> 'phase' is null or c.phase = (f ->> 'phase')::int)
        and (f ->> 'instructor' is null or c.instructor_id = (f ->> 'instructor')::uuid)
        and (f ->> 'from' is null or c.starts_at >= (f ->> 'from')::date)
        and (f ->> 'to' is null or c.starts_at < (f ->> 'to')::date + 1)
        and (coalesce(f ->> 'q', '') = '' or c.title ilike '%' || (f ->> 'q') || '%')
      order by n limit lim offset lim * greatest(coalesce(page, 1) - 1, 0))
    select jsonb_build_object('total', coalesce(max(total), 0), 'items', coalesce(jsonb_agg(public.meet_recording_card(rec) order by n), '[]'),
      'instructors', (select coalesce(jsonb_agg(distinct jsonb_build_object('id', p.id, 'name', p.name)), '[]') from public.meet_classes c
                      join public.profiles p on p.id = c.instructor_id where exists (select 1 from public.meet_recordings x where x.class_id = c.id)))
    from hits);
end $$;

create or replace function public.meet_recording_get(actor uuid, rid uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r public.meet_recordings; c public.meet_classes; around jsonb;
begin
  perform public.meet_need(actor, 'admin');
  select * into r from public.meet_recordings where id = rid;
  if not found then raise exception 'not_found'; end if;
  select * into c from public.meet_classes where id = r.class_id;
  with line as (  -- the same phase, in the order it was taught
    select x.id, k.title, lag(x.id) over w as prev, lag(k.title) over w as prev_t, lead(x.id) over w as next, lead(k.title) over w as next_t
    from public.meet_recordings x join public.meet_classes k on k.id = x.class_id
    where x.status = 'ready' and k.phase is not distinct from c.phase
    window w as (order by k.starts_at, x.requested_at))
  select jsonb_build_object('prev', case when prev is not null then jsonb_build_object('id', prev, 'title', prev_t) end,
                            'next', case when next is not null then jsonb_build_object('id', next, 'title', next_t) end)
    into around from line where id = rid;
  return public.meet_recording_card(r) || jsonb_build_object('storageKey', r.storage_key, 'objectives', c.objectives, 'resources', c.resources) || coalesce(around, '{"prev": null, "next": null}');
end $$;

create or replace function public.meet_set_thumbnail(actor uuid, cid uuid, key text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.meet_manage(actor, cid);
  update public.meet_classes set thumbnail_key = key where id = cid;
end $$;

-- -------------------------------------------- Events from the video provider

-- e (already checked and simplified by the server's video adapter):
--   { id, type: joined|left|closed|rec_started|rec_finished|rec_failed, room,
--     person (participant id), peer, at, joinedAt, recording [ids], url, seconds, bytes, began, stopped, reason }
-- Returns what the server should do next: { removePeer, copy }
create or replace function public.meet_event(e jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare c public.meet_classes; p public.meet_participants; rid uuid; out_ jsonb := '{}';
begin
  insert into public.meet_webhook_events (id, type) values (e ->> 'id', e ->> 'type') on conflict do nothing;
  if not found then return '{"repeat": true}'; end if;
  select * into c from public.meet_classes where room_id = e ->> 'room';
  if not found then return '{}'; end if;

  if e ->> 'type' in ('joined', 'left') then
    select * into p from public.meet_participants where class_id = c.id and id::text = e ->> 'person';
    if not found then return '{}'; end if;  -- the recorder, or someone we didn't let in
    -- Webhooks can arrive in the wrong order, so either one can create the row
    insert into public.meet_attendance (peer_id, class_id, participant_id, joined_at, left_at)
    values (e ->> 'peer', c.id, p.id, (e ->> 'joinedAt')::timestamptz, case when e ->> 'type' = 'left' then (e ->> 'at')::timestamptz end)
    on conflict (peer_id) do update set left_at = coalesce(excluded.left_at, meet_attendance.left_at);
    if e ->> 'type' = 'joined' and (p.admission <> 'admitted' or c.status <> 'live') then
      out_ := jsonb_build_object('removePeer', e ->> 'peer', 'room', c.room_id);
    end if;

  elsif e ->> 'type' = 'closed' then
    update public.meet_attendance set left_at = greatest(joined_at, (e ->> 'at')::timestamptz) where class_id = c.id and left_at is null;

  else
    -- The provider uses several ids for one job; any of them will do. Otherwise
    -- it's the one running in this room: only one can.
    select id into rid from public.meet_recordings where class_id = c.id and provider_id in (select jsonb_array_elements_text(e -> 'recording'));
    if rid is null then
      select id into rid from public.meet_recordings where class_id = c.id and status in ('requested', 'recording') order by requested_at limit 1;
    end if;
    if rid is null then return '{}'; end if;
    if e ->> 'type' = 'rec_started' then
      update public.meet_recordings set status = 'recording', started_at = coalesce(started_at, (e ->> 'at')::timestamptz) where id = rid and status = 'requested';
    elsif e ->> 'type' = 'rec_finished' then
      perform public.meet_recording_finished(rid, e ->> 'url', (e ->> 'seconds')::int, (e ->> 'bytes')::bigint, (e ->> 'began')::timestamptz, (e ->> 'stopped')::timestamptz);
      out_ := '{"copy": true}';
    elsif e ->> 'type' = 'rec_failed' then
      perform public.meet_recording_fail(rid, coalesce(e ->> 'reason', 'The recorder stopped.'));
    end if;
  end if;
  return out_;
end $$;

-- ------------------------------------------------------------ Attendance

-- One row per person who really connected. Time in two tabs at once counts once.
create or replace view public.meet_attended with (security_invoker = true) as
  with spans as (
    select a.class_id, a.participant_id, count(*) as joins, min(a.joined_at) as first_in, max(a.left_at) as last_out, bool_or(a.left_at is null) as still_in,
           range_agg(tstzrange(a.joined_at, greatest(a.joined_at, coalesce(a.left_at, now())))) as spans
    from public.meet_attendance a group by a.class_id, a.participant_id)
  select s.class_id, s.participant_id, p.user_id, p.name, p.kind, s.first_in, case when s.still_in then null else s.last_out end as last_out,
         (s.joins - 1)::int as reconnects,
         (select coalesce(sum(extract(epoch from upper(r) - lower(r))), 0)::int from unnest(s.spans) r) as seconds
  from spans s join public.meet_participants p on p.id = s.participant_id;
revoke all on public.meet_attended from anon, authenticated;
grant select on public.meet_attended to service_role;

create or replace function public.meet_attendance_report(actor uuid, cid uuid) returns jsonb
language plpgsql stable security definer set search_path = public, auth as $$
declare c public.meet_classes := public.meet_manage(actor, cid);
begin
  return jsonb_build_object('class', public.meet_card(c),
    'expected', (select count(*) from public.meet_audience(cid)),
    'rows', (select coalesce(jsonb_agg(jsonb_build_object('userId', a.user_id, 'name', a.name, 'kind', a.kind,
               'studentId', (select e.student_id from public.enrolments e join auth.users u on lower(u.email) = lower(e.email) where u.id = a.user_id),
               'joinedAt', a.first_in, 'leftAt', a.last_out, 'seconds', a.seconds, 'reconnects', a.reconnects) order by a.kind <> 'host', a.name), '[]')
             from public.meet_attended a where a.class_id = cid));
end $$;

-- Staff: their classes with turnout. Students: their own history.
create or replace function public.meet_attendance_list(actor uuid, page int) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r text := public.meet_need(actor, 'admin', 'instructor', 'student');
begin
  return (
    with hits as (
      select c, a.seconds, a.reconnects, a.first_in, count(*) over () as total, row_number() over (order by c.starts_at desc) as n
      from public.meet_classes c left join public.meet_attended a on a.class_id = c.id and a.user_id = actor
      where c.status in ('live', 'ended') and case r when 'admin' then true when 'instructor' then c.instructor_id = actor else a.user_id is not null end
      order by n limit 20 offset 20 * greatest(coalesce(page, 1) - 1, 0))
    select jsonb_build_object('total', coalesce(max(total), 0), 'items', coalesce(jsonb_agg(jsonb_build_object(
      'class', public.meet_card(c), 'seconds', seconds, 'reconnects', reconnects, 'joinedAt', first_in,
      'attended', case when r <> 'student' then (select count(*) from public.meet_attended x where x.class_id = (c).id and x.kind <> 'host') end) order by n), '[]')) from hits);
end $$;

create or replace function public.meet_attendance_export(actor uuid, from_ date, to_ date) returns jsonb
language plpgsql stable security definer set search_path = public, auth as $$
begin
  perform public.meet_need(actor, 'admin');
  return (select coalesce(jsonb_agg(jsonb_build_object('class', c.title, 'classId', c.id, 'startsAt', c.starts_at, 'name', a.name, 'kind', a.kind, 'userId', a.user_id,
            'studentId', (select e.student_id from public.enrolments e join auth.users u on lower(u.email) = lower(e.email) where u.id = a.user_id),
            'joinedAt', a.first_in, 'leftAt', a.last_out, 'seconds', a.seconds, 'reconnects', a.reconnects) order by c.starts_at, a.name), '[]')
          from public.meet_attended a join public.meet_classes c on c.id = a.class_id
          where (from_ is null or c.starts_at >= from_) and (to_ is null or c.starts_at < to_ + 1));
end $$;

-- ------------------------------------------------- Dashboards and figures

create or replace function public.meet_usage(a timestamptz, b timestamptz) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'minutes', coalesce((select ceil(sum(extract(epoch from least(coalesce(left_at, now()), b) - greatest(joined_at, a))) / 60)
                         from public.meet_attendance where joined_at < b and coalesce(left_at, now()) > a), 0),
    'recordingMinutes', coalesce((select ceil(sum(duration_s) / 60.0) from public.meet_recordings where started_at >= a and started_at < b), 0))
$$;

create or replace function public.meet_dashboard(actor uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare own boolean := public.meet_need(actor, 'admin', 'instructor', 'student') = 'instructor';
begin
  return jsonb_build_object(
    'upcoming', public.meet_class_list(actor, 'upcoming', own, 1, 6) -> 'items',
    'past', public.meet_class_list(actor, 'past', own, 1, 5) -> 'items');
end $$;

create or replace function public.meet_analytics(actor uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare m timestamptz := date_trunc('month', now());
begin
  perform public.meet_need(actor, 'admin');
  return jsonb_build_object(
    'people', (select jsonb_build_object('users', count(*), 'students', count(*) filter (where is_student),
                 'instructors', (select count(*) from public.meet_roles where role = 'instructor')) from public.profiles),
    'classes', (select jsonb_build_object('upcoming', count(*) filter (where status = 'scheduled' and starts_at > now()), 'live', count(*) filter (where status = 'live'),
                  'conducted', count(*) filter (where status = 'ended')) from public.meet_classes),
    'recorded', (select jsonb_build_object('seconds', coalesce(sum(duration_s), 0), 'bytes', coalesce(sum(size_bytes + coalesce(audio_bytes, 0)), 0),
                   'failed', (select count(*) from public.meet_recordings where status = 'failed')) from public.meet_recordings where status = 'ready'),
    'usage', public.meet_usage(m, now()) || (select jsonb_build_object('budget', monthly_minutes, 'minuteRate', minute_rate, 'recordingRate', recording_rate) from public.meet_settings where id = 1),
    'months', (select jsonb_agg(public.meet_usage(s, s + interval '1 month') || jsonb_build_object('month', to_char(s, 'YYYY-MM'),
                 'classes', (select count(*) from public.meet_classes where status = 'ended' and started_at >= s and started_at < s + interval '1 month')) order by s)
               from generate_series(m - interval '5 months', m, interval '1 month') s),
    'activity', (select coalesce(jsonb_agg(x order by (x ->> 'at') desc), '[]') from (
                  select jsonb_build_object('at', a.created_at, 'who', p.name, 'action', a.action, 'detail', a.detail) as x
                  from public.meet_activity a left join public.profiles p on p.id = a.actor order by a.id desc limit 12) t));
end $$;

create or replace function public.meet_settings_get(actor uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.meet_need(actor, 'admin');
  return (select to_jsonb(s) - 'id' - 'updated_at' - 'recording_enabled' from public.meet_settings s where id = 1);
end $$;

create or replace function public.meet_settings_save(actor uuid, d jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.meet_need(actor, 'admin');
  update public.meet_settings s set
    (max_participants, student_mic, student_cam, student_screen, chat_open, reminder_minutes, monthly_minutes, block_over_budget, minute_rate, recording_rate, updated_at)
    = (select n.max_participants, n.student_mic, n.student_cam, n.student_screen, n.chat_open, n.reminder_minutes, n.monthly_minutes, n.block_over_budget, n.minute_rate, n.recording_rate, now()
       from jsonb_populate_record(s, d) n) where id = 1;
  perform public.meet_log(actor, 'Changed settings', '');
end $$;

-- ------------------------------------------------- Background work, limits

-- Every few minutes: reminders, classes nobody ended, recordings that got stuck.
create or replace function public.meet_tick() returns jsonb
language plpgsql security definer set search_path = public as $$
declare c public.meet_classes; mins int; rooms jsonb := '[]'; x jsonb; stuck jsonb;
begin
  select reminder_minutes into mins from public.meet_settings where id = 1;
  for c in update public.meet_classes set reminded_at = now()
           where status = 'scheduled' and reminded_at is null and starts_at > now() and starts_at <= now() + make_interval(mins => mins) returning * loop
    perform public.meet_notify_class(c.id, 'reminder', 'Starting soon: ' || c.title, public.meet_when(c.starts_at), '/room/' || c.slug);
  end loop;
  -- Still live but empty for 30 minutes: the instructor closed the tab
  for c in select k.* from public.meet_classes k where k.status = 'live' and k.started_at < now() - interval '30 minutes'
             and not exists (select 1 from public.meet_attendance a where a.class_id = k.id and (a.left_at is null or a.left_at > now() - interval '30 minutes'))
             and not exists (select 1 from public.meet_participants p where p.class_id = k.id and p.last_seen_at > now() - interval '30 minutes') loop
    x := public.meet_class_close(c.id, coalesce((select max(left_at) from public.meet_attendance where class_id = c.id), now()));
    rooms := rooms || jsonb_build_array(x -> 'roomId');
  end loop;
  -- Accepted by the provider but no news: the server asks for its state
  select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'provider', r.provider_id)), '[]') into stuck
  from public.meet_recordings r join public.meet_classes k on k.id = r.class_id
  where r.status in ('requested', 'recording') and r.requested_at < now() - interval '10 minutes'
    and (r.status = 'requested' or k.ended_at < now() - interval '10 minutes');
  delete from public.meet_rate where slot < extract(epoch from now())::bigint - 86400;
  delete from public.meet_webhook_events where received_at < now() - interval '30 days';
  delete from public.meet_deliveries where created_at < now() - interval '30 days';
  return jsonb_build_object('closeRooms', rooms, 'stuckRecordings', stuck);
end $$;

create or replace function public.meet_deliveries_claim(n int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare out_ jsonb;
begin
  with due as (select id from public.meet_deliveries where sent_at is null and attempts < 5 and next_at <= now() order by id limit n for update skip locked),
       took as (update public.meet_deliveries d set attempts = attempts + 1, next_at = now() + make_interval(mins => 5 * (attempts + 1)) from due where d.id = due.id returning d.*)
  select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'channel', t.channel, 'email', t.email, 'payload', t.payload,
      'subs', case when t.channel = 'push' then (select coalesce(jsonb_agg(jsonb_build_object('endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth)), '[]')
                                                 from public.push_subscriptions s where s.user_id = t.user_id) end) order by t.id), '[]') into out_ from took t;
  return out_;
end $$;

create or replace function public.meet_deliveries_done(ids jsonb, gone jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.meet_deliveries set sent_at = now() where id in (select jsonb_array_elements_text(ids)::bigint);
  delete from public.push_subscriptions where endpoint in (select jsonb_array_elements_text(gone));
end $$;

-- True while under the limit
create or replace function public.meet_hit(k text, max_ int, secs int) returns boolean
language plpgsql security definer set search_path = public as $$
declare n int; s bigint := (extract(epoch from now())::bigint / secs) * secs;
begin
  insert into public.meet_rate (key, slot) values (k, s) on conflict (key, slot) do update set hits = meet_rate.hits + 1 returning hits into n;
  return n <= max_;
end $$;

-- Sign-in: the account for an email, and whether it may be used
create or replace function public.meet_account(mail text) returns jsonb
language sql stable security definer set search_path = public, auth as $$
  select jsonb_build_object('id', u.id, 'hasProfile', p.id is not null, 'role', public.meet_role(u.id))
  from auth.users u left join public.profiles p on p.id = u.id where lower(u.email) = lower(mail) limit 1
$$;

create or replace function public.meet_enrolment(mail text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('student_id', student_id, 'banned', banned) from public.enrolments where lower(email) = lower(mail) limit 1
$$;

-- Small things the server works out once and keeps, such as the video
-- template's id and the timer's key. Only the server can read them.
create table if not exists public.meet_private (
  key   text primary key,
  value text not null
);
alter table public.meet_private enable row level security;
revoke all on public.meet_private from anon, authenticated;
grant all on public.meet_private to service_role;

create or replace function public.meet_private_get(k text) returns text
language sql stable security definer set search_path = public as $$
  select value from public.meet_private where key = k
$$;

-- Keeps the first value if two servers get here together, and returns the one kept
create or replace function public.meet_private_keep(k text, v text) returns text
language plpgsql security definer set search_path = public as $$
begin
  insert into public.meet_private (key, value) values (k, v) on conflict (key) do nothing;
  return (select value from public.meet_private where key = k);
end $$;

-- Supabase lets anyone call new functions by default. Close all of these.
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname like 'meet\_%' loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;
notify pgrst, 'reload schema';
