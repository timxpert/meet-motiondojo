-- Calls Meet's timer every 5 minutes: reminders, unfinished recordings and
-- forgotten classes. Run once in the Supabase SQL Editor, after meet.sql and
-- once Meet is online. Nothing to fill in. Safe to run again.
create extension if not exists pg_cron;
create extension if not exists pg_net;
insert into public.meet_private (key, value)
values ('timer', replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''))
on conflict (key) do nothing;
select cron.schedule('motion-dojo-meet', '*/5 * * * *', $$
select net.http_get(
url := 'https://meet.joinmotiondojo.com/api/cron',
headers := jsonb_build_object('Authorization', 'Bearer ' || (select value from public.meet_private where key = 'timer')),
timeout_milliseconds := 5000)
$$);
-- To stop it: select cron.unschedule('motion-dojo-meet');
