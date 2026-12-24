-- Motion Dojo Meet, part 2 of 5
create or replace function public.meet_manage(actor uuid, cid uuid) returns public.meet_classes
language plpgsql stable security definer set search_path = public as $$
declare c public.meet_classes;
begin
select * into c from public.meet_classes where id = cid;
if not found or not public.meet_can_attend(actor, cid) then raise exception 'not_found'; end if;
if not public.meet_can_manage(actor, cid) then raise exception 'not_allowed'; end if;
return c;
end $$;
create or replace function public.meet_card(c public.meet_classes) returns jsonb
language sql stable security definer set search_path = public as $$
select jsonb_build_object(
'id', c.id, 'slug', c.slug, 'title', c.title, 'description', c.description, 'startsAt', c.starts_at,
'durationMin', c.duration_min, 'phase', c.phase, 'status', c.status, 'startedAt', c.started_at, 'endedAt', c.ended_at,
'waitingRoom', c.waiting_room, 'recorded', exists (select 1 from public.meet_recordings r where r.class_id = c.id and r.status in ('processing', 'ready')),
'instant', c.instant,
'instructor', (select jsonb_build_object('id', p.id, 'name', p.name, 'avatar', p.avatar_url, 'bio', p.bio)
from public.profiles p where p.id = c.instructor_id))
$$;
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
waiting_room = coalesce((d ->> 'waitingRoom')::boolean, false),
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
create or replace function public.meet_form_options(actor uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r text := public.meet_need(actor, 'admin', 'instructor');
begin
return jsonb_build_object(
'instructors', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name) order by name), '[]') from public.profiles
where (is_sensei or id in (select user_id from public.meet_roles)) and (r = 'admin' or id = actor)));
end $$;
drop function if exists public.meet_invite_create(uuid, uuid, text, text, text, int, int, text);
drop function if exists public.meet_invite_list(uuid, uuid);
drop function if exists public.meet_invite_revoke(uuid, uuid);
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
select 'Part 2 of 5 is done' as result;
