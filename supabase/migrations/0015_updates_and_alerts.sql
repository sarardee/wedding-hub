-- Updates for guests, guest emails from the RSVP form, and RSVP alerts for the couple.

-- 1. Guests can leave an email for updates when they reply; the portal shows it back to them.
create or replace function public.guest_portal(p_token text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  h public.households;
  unlocked boolean;
begin
  select * into h from public.households where token = p_token;
  if not found then return null; end if;
  unlocked := h.rsvp_submitted_at is not null;

  return jsonb_build_object(
    'household', jsonb_build_object(
      'display_name', h.display_name, 'group', h.group_code, 'invited_events', h.invited_events,
      'rsvp_submitted_at', h.rsvp_submitted_at, 'rsvp_message', h.rsvp_message, 'email', h.email),
    'unlocked', unlocked,
    'deadline_passed', public.rsvp_deadline_passed(),
    'settings', (select coalesce(jsonb_object_agg(s.key, s.value), '{}'::jsonb)
                 from public.settings s where s.is_public),
    'private', case when unlocked then jsonb_build_object(
                 'etransfer_email', nullif((select value #>> '{}' from public.settings where key = 'etransfer_email'), ''))
               else '{}'::jsonb end,
    'guests', (select coalesce(jsonb_agg(jsonb_build_object(
                  'id', g.id, 'name', g.name, 'is_plus_one', g.is_plus_one, 'dietary', g.dietary,
                  'responses', (select coalesce(jsonb_object_agg(r.event_key, coalesce(to_jsonb(r.attending), '"maybe"'::jsonb)), '{}'::jsonb)
                                from public.rsvp_responses r where r.guest_id = g.id))
                  order by g.is_plus_one, g.sort, g.created_at), '[]'::jsonb)
               from public.guests g where g.household_id = h.id),
    'events', (select coalesce(jsonb_agg(jsonb_build_object(
                  'key', e.key, 'name', e.name, 'time_label', e.time_label, 'starts_at', e.starts_at,
                  'venue_name', e.venue_name, 'description', e.description,
                  'address', case when unlocked or not e.address_after_rsvp then e.address end,
                  'maps_query', case when unlocked or not e.address_after_rsvp then e.maps_query end)
                  order by e.sort), '[]'::jsonb)
               from public.events e where e.key = any(h.invited_events)),
    'timeline', case when unlocked then
               (select coalesce(jsonb_agg(jsonb_build_object(
                  'time_label', t.time_label, 'title', t.title, 'description', t.description, 'location', t.location)
                  order by t.day, t.start_time nulls last, t.sort), '[]'::jsonb)
                from public.timeline_items t
                where t.audience = 'guests' and (t.event_key is null or t.event_key = any(h.invited_events)))
               else '[]'::jsonb end,
    'content', public.guest_content_for(h, unlocked),
    'requests', case when unlocked then
               (select coalesce(jsonb_agg(jsonb_build_object(
                  'kind', q.kind, 'body', q.body, 'from_name', q.from_name, 'created_at', q.created_at)
                  order by q.created_at desc), '[]'::jsonb)
                from public.guest_requests q where q.household_id = h.id and q.kind <> 'message')
               else '[]'::jsonb end
  );
end $$;

create or replace function public.guest_submit_rsvp(p_token text, p_data jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  h public.households;
  g jsonb;
  gid uuid;
  ev text;
  v jsonb;
  locked boolean;
  v_song text := nullif(btrim(coalesce(p_data->>'song','')), '');
  v_msg text := nullif(btrim(coalesce(p_data->>'message','')), '');
  v_email text := lower(nullif(btrim(coalesce(p_data->>'email','')), ''));
begin
  select * into h from public.households where token = p_token for update;
  if not found then raise exception 'invite not found'; end if;

  select (value #>> '{}')::boolean into locked from public.settings where key = 'rsvp_locked';
  if coalesce(locked, false) then raise exception 'RSVPs are closed. Please text Sara or Michael.'; end if;
  if v_email is not null and (length(v_email) > 254 or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$') then
    raise exception 'That email address doesn''t look right. Please check it, or leave it blank.';
  end if;

  for g in select * from jsonb_array_elements(coalesce(p_data->'guests','[]'::jsonb)) loop
    gid := (g->>'id')::uuid;
    if not exists (select 1 from public.guests where id = gid and household_id = h.id) then
      raise exception 'guest does not belong to this invite';
    end if;
    update public.guests set
      dietary = left(nullif(btrim(coalesce(g->>'dietary','')), ''), 500),
      name = case when is_plus_one and nullif(btrim(coalesce(g->>'name','')), '') is not null
                  then left(btrim(g->>'name'), 80) else name end
    where id = gid;
    for ev in select jsonb_object_keys(coalesce(g->'responses','{}'::jsonb)) loop
      v := g->'responses'->ev;
      if ev = any(h.invited_events) and (jsonb_typeof(v) = 'boolean' or v = '"maybe"'::jsonb) then
        if v = '"maybe"'::jsonb and ev = 'dinner' and public.rsvp_deadline_passed() then
          raise exception 'The RSVP deadline has passed, so please choose yes or no for dinner.';
        end if;
        insert into public.rsvp_responses (guest_id, event_key, attending, updated_at)
        values (gid, ev, case when jsonb_typeof(v) = 'boolean' then (v #>> '{}')::boolean end, now())
        on conflict (guest_id, event_key) do update set attending = excluded.attending, updated_at = now();
      end if;
    end loop;
  end loop;

  update public.households set
    rsvp_submitted_at = now(),
    rsvp_message = coalesce(left(v_msg, 2000), rsvp_message),
    email = coalesce(v_email, email),
    invite_status = 'responded',
    invite_opened_at = coalesce(invite_opened_at, now())
  where id = h.id;

  if v_song is not null then
    insert into public.guest_requests (household_id, from_name, kind, body)
    values (h.id, h.display_name, 'song', left(v_song, 500));
  end if;
  if v_msg is not null and v_msg is distinct from h.rsvp_message then
    insert into public.guest_requests (household_id, from_name, kind, body)
    values (h.id, h.display_name, 'message', left(v_msg, 2000));
  end if;

  return public.guest_portal(p_token);
end $$;

-- 2. Updates ("announcements") written by hosts, emailed and/or shown as a banner on the guest site.
create table if not exists public.announcements (
  id uuid primary key default gen_random_uuid(),
  subject text not null check (length(btrim(subject)) between 1 and 150),
  body text not null check (length(btrim(body)) between 1 and 5000),
  audience text not null default 'all'
    check (audience in ('all','group:A','group:B','group:C','event:ceremony','event:dinner','event:party','status:no_reply','status:maybe','status:coming')),
  show_on_site boolean not null default true,
  emailed_at timestamptz,
  email_count int not null default 0,
  created_by text,
  created_at timestamptz not null default now()
);
alter table public.announcements enable row level security;
drop policy if exists announcements_read on public.announcements;
drop policy if exists announcements_write on public.announcements;
create policy announcements_read on public.announcements for select using (public.host_can('guests'));
create policy announcements_write on public.announcements for all using (public.host_can('guests', true)) with check (public.host_can('guests', true));
grant select, insert, update, delete on public.announcements to authenticated;

-- Who an update is for. "event:x" = invited to x and not (yet) declined it.
create or replace function public.announcement_reaches(p_audience text, h public.households)
returns boolean language sql stable security definer set search_path = public as $$
  select case
    when p_audience = 'all' then true
    when p_audience like 'group:%' then h.group_code = substr(p_audience, 7)
    when p_audience like 'event:%' then substr(p_audience, 7) = any(h.invited_events) and (
           h.rsvp_submitted_at is null or exists (
             select 1 from public.guests g join public.rsvp_responses r on r.guest_id = g.id
              where g.household_id = h.id and r.event_key = substr(p_audience, 7) and r.attending is distinct from false))
    when p_audience = 'status:no_reply' then h.rsvp_submitted_at is null
    when p_audience = 'status:maybe' then exists (
           select 1 from public.guests g join public.rsvp_responses r on r.guest_id = g.id
            where g.household_id = h.id and r.attending is null)
    when p_audience = 'status:coming' then exists (
           select 1 from public.guests g join public.rsvp_responses r on r.guest_id = g.id
            where g.household_id = h.id and r.attending)
    else false end
$$;
revoke all on function public.announcement_reaches(text, public.households) from public, anon, authenticated;

-- For the host page: how many invites an audience reaches, and how many of those have an email.
create or replace function public.host_announcement_reach(p_audience text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.host_can('guests') then raise exception 'Not allowed.'; end if;
  return (select jsonb_build_object('households', count(*), 'with_email', count(*) filter (where h.email is not null and h.email <> ''))
            from public.households h where public.announcement_reaches(p_audience, h));
end $$;
revoke all on function public.host_announcement_reach(text) from public, anon;
grant execute on function public.host_announcement_reach(text) to authenticated;

-- For the email function (service role only).
create or replace function public.announcement_household_ids(p_audience text)
returns setof uuid language sql stable security definer set search_path = public as $$
  select h.id from public.households h where public.announcement_reaches(p_audience, h)
$$;
revoke all on function public.announcement_household_ids(text) from public, anon, authenticated;
grant execute on function public.announcement_household_ids(text) to service_role;

-- For guests: the updates meant for them that are showing on the site, newest first.
create or replace function public.guest_updates(p_token text)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'subject', a.subject, 'body', a.body, 'created_at', a.created_at)
                  order by a.created_at desc), '[]'::jsonb)
    from public.households h
    join public.announcements a on a.show_on_site and public.announcement_reaches(a.audience, h)
   where h.token = p_token
$$;
grant execute on function public.guest_updates(text) to anon, authenticated;

-- 3. RSVP alerts for the couple: right away, as a daily summary, or off.
insert into public.settings (key, value, description, is_public) values
  ('rsvp_alerts', '"instant"', 'Email the couple when someone replies: instant, daily or off', false),
  ('rsvp_alert_emails', '""', 'Who gets RSVP alerts (comma-separated). Empty = the owners.', false)
on conflict (key) do nothing;

create or replace function public.rsvp_alert_notify() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (select value #>> '{}' from public.settings where key = 'rsvp_alerts') = 'instant' then
    perform net.http_post(
      url := 'https://cvxkrtxqriznemcfsavm.supabase.co/functions/v1/send-invites',
      headers := jsonb_build_object('Content-Type', 'application/json',
        'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')),
      body := jsonb_build_object('rsvp_alert', jsonb_build_object('household_id', new.id, 'changed', old.rsvp_submitted_at is not null)));
  end if;
  return null;
end $$;
revoke all on function public.rsvp_alert_notify() from public, anon, authenticated;
drop trigger if exists rsvp_alert on public.households;
create trigger rsvp_alert after update of rsvp_submitted_at on public.households
  for each row when (new.rsvp_submitted_at is not null and new.rsvp_submitted_at is distinct from old.rsvp_submitted_at)
  execute function public.rsvp_alert_notify();

-- Daily summary at 8:07 am Vancouver (16:07 UTC in winter); the function sends only when the setting is "daily".
select cron.unschedule('rsvp-digest') where exists (select 1 from cron.job where jobname = 'rsvp-digest');
select cron.schedule('rsvp-digest', '7 16 * * *', $cron$
  select net.http_post(
    url := 'https://cvxkrtxqriznemcfsavm.supabase.co/functions/v1/send-invites',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')),
    body := '{"rsvp_digest": true}'::jsonb)
$cron$);
