-- Motion Dojo Meet, part 4 of 5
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
create or replace function public.meet_copy_release(rid uuid, reason text) returns void
language plpgsql security definer set search_path = public as $$
declare n int;
begin
update public.meet_recording_jobs set attempts = attempts + (reason is not null)::int, last_error = coalesce(left(reason, 300), last_error),
locked_until = case when reason is null then null else now() + make_interval(mins => least(power(2, attempts)::int, 60)) end
where recording_id = rid returning attempts into n;
if n >= 12 then perform public.meet_recording_fail(rid, 'The file couldn’t be saved: ' || reason); end if;
end $$;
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
create or replace function public.meet_recording_life() returns interval language sql immutable set search_path = public as $$ select interval '5 days' $$;
create or replace function public.meet_recordings_old() returns jsonb
language sql stable security definer set search_path = public as $$
select coalesce(jsonb_agg(jsonb_build_object('id', id, 'keys', array_remove(array[storage_key, audio_key], null))), '[]')
from (select * from public.meet_recordings where status = 'ready' and ready_at < now() - public.meet_recording_life() order by ready_at limit 50) r
$$;
create or replace function public.meet_recording_gone(rid uuid) returns void
language sql security definer set search_path = public as $$
update public.meet_recordings set status = 'deleted', storage_key = null, audio_key = null, size_bytes = null, audio_bytes = null, audio_status = 'none' where id = rid and status = 'ready'
$$;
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
insert into public.meet_attendance (peer_id, class_id, participant_id, joined_at, left_at)
values (e ->> 'peer', c.id, p.id, (e ->> 'joinedAt')::timestamptz, case when e ->> 'type' = 'left' then (e ->> 'at')::timestamptz end)
on conflict (peer_id) do update set left_at = coalesce(excluded.left_at, meet_attendance.left_at);
if e ->> 'type' = 'joined' and (p.admission <> 'admitted' or c.status <> 'live') then
out_ := jsonb_build_object('removePeer', e ->> 'peer', 'room', c.room_id);
end if;
elsif e ->> 'type' = 'closed' then
update public.meet_attendance set left_at = greatest(joined_at, (e ->> 'at')::timestamptz) where class_id = c.id and left_at is null;
else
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
select 'Part 4 of 5 is done' as result;
