-- Daily job that asks send-invites to email anyone still on "maybe" (it only sends 21, 7 and 2 days before the deadline).
-- The job proves itself with a random secret kept in the vault; only the service role can check it.
create extension if not exists pg_cron;
create extension if not exists pg_net;

select vault.create_secret(encode(gen_random_bytes(24), 'hex'), 'cron_secret', 'Lets the daily reminder job call send-invites')
 where not exists (select 1 from vault.secrets where name = 'cron_secret');

create or replace function public.cron_secret_ok(p_secret text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(length(p_secret) > 20 and p_secret = (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret'), false)
$$;
revoke all on function public.cron_secret_ok(text) from public, anon, authenticated;
grant execute on function public.cron_secret_ok(text) to service_role;

-- 9:17 am Vancouver time (17:17 UTC in winter)
select cron.schedule('maybe-reminders', '17 17 * * *', $$
  select net.http_post(
    url := 'https://cvxkrtxqriznemcfsavm.supabase.co/functions/v1/send-invites',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')),
    body := '{"maybe_reminders": true}'::jsonb)
$$);
