-- 休憩終了の通知（アプリを閉じていても届く）。SQL Editor に貼り付けて「Run」（何度実行しても大丈夫）。
-- 先に schema.sql を実行し、Edge Function「rest-alarm」を Verify JWT オフで公開しておく（手順：docs/SUPABASE_SETUP.md）。
create extension if not exists pg_cron;
create extension if not exists pg_net;

-- 今の休憩が終わる時刻。1人1件だけで、送ったら消える
create table if not exists public.rest_alarms (
  user_id uuid primary key references auth.users (id) on delete cascade,
  fire_at timestamptz not null,
  label text not null default '' check (length(label) <= 80),
  subscription jsonb not null check (pg_column_size(subscription) < 2000
    and subscription ->> 'endpoint' ~ '^https://(web\.push\.apple\.com|fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9-]+\.notify\.windows\.com)/')
);
revoke all on table public.rest_alarms from anon, public;
revoke truncate, references, trigger on table public.rest_alarms from authenticated;
grant select, insert, update, delete on table public.rest_alarms to authenticated, service_role;
alter table public.rest_alarms enable row level security;
drop policy if exists "own alarm" on public.rest_alarms;
create policy "own alarm" on public.rest_alarms for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id and fire_at < now() + interval '1 hour');

-- 通知を送るための鍵。利用者からは一切見えない（関数だけが読む）
create table if not exists public.push_keys (id int primary key check (id = 1), public_key text not null, private_key text not null);
revoke all on table public.push_keys from anon, authenticated, public;
grant select, insert on table public.push_keys to service_role;
alter table public.push_keys enable row level security;

-- 10秒ごとに、もうすぐ終わる休憩があるときだけ関数を呼ぶ
select cron.schedule('rest-alarm', '10 seconds', $$
  select net.http_post(url := 'https://fbdwoquprjgrmivofksd.supabase.co/functions/v1/rest-alarm', body := '{}'::jsonb, timeout_milliseconds := 20000)
  where exists (select 1 from public.rest_alarms where fire_at <= now() + interval '12 seconds')
$$);
-- 実行の記録がたまり続けないように、1日1回消す
select cron.schedule('rest-alarm-clean', '17 18 * * *', $$ delete from cron.job_run_details where end_time < now() - interval '1 day' $$);
