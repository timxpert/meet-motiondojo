-- Calls Meet's timer every 5 minutes. Run once in the Supabase SQL Editor,
-- after Meet is live, with your own CRON_SECRET in place of the text below.
-- (Supabase does this instead of Vercel because Vercel's free plan only runs
-- timers once a day.)
create extension if not exists pg_cron;
create extension if not exists pg_net;
select cron.schedule('motion-dojo-meet', '*/5 * * * *', $$
  select net.http_get(
    url := 'https://meet.joinmotiondojo.com/api/cron',
    headers := jsonb_build_object('Authorization', 'Bearer PASTE_YOUR_CRON_SECRET_HERE'),
    timeout_milliseconds := 5000)
$$);
-- To stop it: select cron.unschedule('motion-dojo-meet');
