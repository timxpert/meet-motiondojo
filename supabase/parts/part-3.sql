-- Motion Dojo Meet, part 3 of 5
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
case when host or not c.waiting_room then 'admitted' else 'waiting' end
from public.profiles pr where pr.id = actor
on conflict (class_id, user_id) do update set last_seen_at = now(), name = excluded.name, kind = excluded.kind,
admission = case when excluded.kind = 'host' then 'admitted'
when meet_participants.admission = 'waiting' and excluded.admission = 'admitted' then 'admitted'
else meet_participants.admission end;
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
'started', c.status = 'live', 'media', public.meet_media(c, p), 'chatOpen', c.chat_open, 'classMedia', c.media,
'recording', exists (select 1 from public.meet_recordings r where r.class_id = c.id and r.status = 'recording'),
'roomId', case when state = 'in' then c.room_id end);
end $$;
create or replace function public.meet_set_room(cid uuid, room text) returns void
language sql security definer set search_path = public as $$
update public.meet_classes set room_id = room where id = cid and room_id is null
$$;
create or replace function public.meet_room(actor uuid, cid uuid) returns text
language plpgsql stable security definer set search_path = public as $$
begin
return (public.meet_manage(actor, cid)).room_id;
end $$;
create or replace function public.meet_recorder_room(cid uuid) returns jsonb
language sql stable security definer set search_path = public as $$
select jsonb_build_object('roomId', case when status = 'live' then room_id end, 'title', title) from public.meet_classes where id = cid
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
update public.meet_classes set status = 'live', started_at = now(), updated_at = now() where id = cid and status = 'scheduled';
first := found;
end if;
if first then
if not c.instant then perform public.meet_notify_class(cid, 'live', 'Live now: ' || c.title, 'Tap to join.', '/room/' || c.slug); end if;
perform public.meet_log(actor, 'Started a class', c.title);
end if;
return jsonb_build_object('roomId', c.room_id, 'first', first, 'record', c.recording_enabled);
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
update public.meet_participants set last_seen_at = now() where class_id = cid and user_id = actor;
return (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'kind', kind) order by created_at), '[]')
from public.meet_participants where class_id = cid and admission = 'waiting' and last_seen_at > now() - interval '40 seconds');
end $$;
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
drop function if exists public.meet_recording_publish(uuid, uuid, boolean);
drop function if exists public.meet_can_watch(uuid, public.meet_recordings);
alter table public.meet_recordings drop column if exists published;
create or replace function public.meet_recording_request(actor uuid, cid uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare c public.meet_classes := public.meet_manage(actor, cid); rid uuid;
begin
if c.status <> 'live' then raise exception 'not_live'; end if;
insert into public.meet_recordings (class_id) values (cid)
on conflict (class_id) where status in ('requested', 'recording') do nothing returning id into rid;
return rid;
end $$;
create or replace function public.meet_recording_auto(cid uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare rid uuid;
begin
if not exists (select 1 from public.meet_classes where id = cid and status = 'live' and recording_enabled)
or exists (select 1 from public.meet_recordings where class_id = cid and status <> 'failed')
or (select count(*) from public.meet_recordings where class_id = cid) >= 3 then return null; end if;
insert into public.meet_recordings (class_id) values (cid)
on conflict (class_id) where status in ('requested', 'recording') do nothing returning id into rid;
return rid;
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
select 'Part 3 of 5 is done' as result;
