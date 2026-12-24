-- Motion Dojo Meet, part 5 of 5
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
create or replace function public.meet_tick() returns jsonb
language plpgsql security definer set search_path = public as $$
declare c public.meet_classes; mins int; rooms jsonb := '[]'; x jsonb; stuck jsonb;
begin
select reminder_minutes into mins from public.meet_settings where id = 1;
for c in update public.meet_classes set reminded_at = now()
where status = 'scheduled' and reminded_at is null and starts_at > now() and starts_at <= now() + make_interval(mins => mins) returning * loop
perform public.meet_notify_class(c.id, 'reminder', 'Starting soon: ' || c.title, public.meet_when(c.starts_at), '/room/' || c.slug);
end loop;
for c in select k.* from public.meet_classes k where k.status = 'live' and k.started_at < now() - interval '30 minutes'
and not exists (select 1 from public.meet_attendance a where a.class_id = k.id and (a.left_at is null or a.left_at > now() - interval '30 minutes'))
and not exists (select 1 from public.meet_participants p where p.class_id = k.id and p.last_seen_at > now() - interval '30 minutes') loop
x := public.meet_class_close(c.id, coalesce((select max(left_at) from public.meet_attendance where class_id = c.id), now()));
rooms := rooms || jsonb_build_array(x -> 'roomId');
end loop;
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
create or replace function public.meet_hit(k text, max_ int, secs int) returns boolean
language plpgsql security definer set search_path = public as $$
declare n int; s bigint := (extract(epoch from now())::bigint / secs) * secs;
begin
insert into public.meet_rate (key, slot) values (k, s) on conflict (key, slot) do update set hits = meet_rate.hits + 1 returning hits into n;
return n <= max_;
end $$;
create or replace function public.meet_account(mail text) returns jsonb
language sql stable security definer set search_path = public, auth as $$
select jsonb_build_object('id', u.id, 'hasProfile', p.id is not null, 'role', public.meet_role(u.id))
from auth.users u left join public.profiles p on p.id = u.id where lower(u.email) = lower(mail) limit 1
$$;
create or replace function public.meet_enrolment(mail text) returns jsonb
language sql stable security definer set search_path = public as $$
select jsonb_build_object('student_id', student_id, 'banned', banned) from public.enrolments where lower(email) = lower(mail) limit 1
$$;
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
create or replace function public.meet_private_keep(k text, v text) returns text
language plpgsql security definer set search_path = public as $$
begin
insert into public.meet_private (key, value) values (k, v) on conflict (key) do nothing;
return (select value from public.meet_private where key = k);
end $$;
notify pgrst, 'reload schema';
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
select 'Part 5 of 5 is done' as result;
