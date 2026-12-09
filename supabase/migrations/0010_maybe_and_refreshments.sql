-- "Maybe" as an RSVP answer (stored as attending = null), firmed up by the RSVP deadline with email reminders.
-- Also: light refreshments at the church after the ceremony.

alter table public.rsvp_responses alter column attending drop not null;
comment on column public.rsvp_responses.attending is 'true = yes, false = no, null = maybe (must become yes/no by the RSVP deadline)';

alter table public.households add column if not exists maybe_reminded_at timestamptz;

-- the RSVP deadline has passed (end of that day in Vancouver)
create or replace function public.rsvp_deadline_passed() returns boolean language sql stable set search_path = public as $$
  select coalesce(now() > (((select value #>> '{}' from public.settings where key = 'rsvp_deadline')::date + 1)::timestamp at time zone 'America/Vancouver'), false)
$$;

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
      'rsvp_submitted_at', h.rsvp_submitted_at, 'rsvp_message', h.rsvp_message),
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
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  h public.households;
  g jsonb;
  gid uuid;
  ev text;
  v jsonb;
  locked boolean;
  v_song text := nullif(btrim(coalesce(p_data->>'song','')), '');
  v_msg text := nullif(btrim(coalesce(p_data->>'message','')), '');
begin
  select * into h from public.households where token = p_token for update;
  if not found then raise exception 'invite not found'; end if;

  select (value #>> '{}')::boolean into locked from public.settings where key = 'rsvp_locked';
  if coalesce(locked, false) then raise exception 'RSVPs are closed. Please text Sara or Michael.'; end if;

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

-- light refreshments at the church after the ceremony
update public.events
   set description = 'Doors open at 12:30, so come early and grab a good seat. Stay after for light refreshments at the church until about 3:00 pm.'
 where key = 'ceremony';
insert into public.timeline_items (day, start_time, time_label, title, description, location, audience, event_key, confirmed, sort)
select '2027-04-10', '14:00', 'after the ceremony – ~3:00 pm', 'Light refreshments', 'Stay and mingle over light refreshments at the church.',
       'Our Lady of Perpetual Help', 'guests', 'ceremony', true, 2
 where not exists (select 1 from public.timeline_items where title = 'Light refreshments');

-- the email for anyone still on "maybe"
insert into public.email_templates (key, label, subject, greeting, body) values
  ('maybe', 'Reminder: still a maybe',
   'Still a maybe? Please confirm for Sara & Michael''s wedding',
   'Still a maybe? No pressure, just a nudge!',
   'You told us you might be able to make it. Please change your maybe to a yes or a no by Sunday, January 10, 2027, so we can confirm numbers for dinner. It only takes a minute.')
on conflict (key) do nothing;
