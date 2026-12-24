-- Motion Dojo Meet, part 1 of 5
create extension if not exists pgcrypto;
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
recording_enabled  boolean not null default true,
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
waiting_room      boolean not null default false,
instant           boolean not null default false,        -- started on the spot: shared by link, nobody is alerted
guests_allowed    boolean not null default true,
recording_enabled boolean not null default true,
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
status       text not null default 'requested' check (status in ('requested', 'recording', 'processing', 'ready', 'failed')),
provider_id  text unique,                             -- the provider's recording job
storage_key  text,
size_bytes   bigint,
duration_s   int,
error        text,
requested_at timestamptz not null default now(),
started_at   timestamptz,
ended_at     timestamptz,
ready_at     timestamptz,
check (status <> 'ready' or (storage_key is not null and size_bytes > 0))
);
alter table public.meet_recordings add column if not exists audio_status text not null default 'none' check (audio_status in ('none', 'making', 'ready', 'failed'));
alter table public.meet_recordings add column if not exists audio_key    text;
alter table public.meet_recordings add column if not exists audio_bytes  bigint;
alter table public.meet_recordings add column if not exists audio_tries  int not null default 0;
alter table public.meet_recordings add column if not exists audio_until  timestamptz;
create index if not exists meet_recordings_class on public.meet_recordings (class_id, requested_at);
create index if not exists meet_recordings_ready on public.meet_recordings (status, ready_at desc);
create unique index if not exists meet_recordings_one_active on public.meet_recordings (class_id)
where status in ('requested', 'recording');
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
create or replace function public.meet_can_manage(actor uuid, cid uuid) returns boolean
language sql stable security definer set search_path = public as $$
select coalesce((select case public.meet_role(actor)
when 'admin' then true
when 'instructor' then c.instructor_id = actor
else false end
from public.meet_classes c where c.id = cid), false)
$$;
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
do $$
declare t text;
begin
for t in select tablename from pg_tables where schemaname = 'public' and tablename like 'meet\_%' loop
execute format('alter table public.%I enable row level security', t);
execute format('revoke all on public.%I from anon, authenticated', t);
execute format('grant all on public.%I to service_role', t);
end loop;
end $$;
do $$
declare f record;
begin
for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.proname like 'meet\_%' loop
execute format('revoke all on function %s from public, anon, authenticated', f.sig);
execute format('grant execute on function %s to service_role', f.sig);
end loop;
end $$;
select 'Part 1 of 5 is done' as result;
