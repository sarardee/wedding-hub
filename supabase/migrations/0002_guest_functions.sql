-- Guest access works only through these functions, keyed by the household's private invite token.
-- A guest can never read another household: every query is filtered to the token's household.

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
    'settings', (select coalesce(jsonb_object_agg(s.key, s.value), '{}'::jsonb)
                 from public.settings s where s.is_public),
    'guests', (select coalesce(jsonb_agg(jsonb_build_object(
                  'id', g.id, 'name', g.name, 'is_plus_one', g.is_plus_one, 'dietary', g.dietary,
                  'responses', (select coalesce(jsonb_object_agg(r.event_key, r.attending), '{}'::jsonb)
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
    'content', (select coalesce(jsonb_agg(jsonb_build_object(
                  'id', c.id, 'section', c.section, 'title', c.title, 'body', c.body)
                  order by c.sort, c.title), '[]'::jsonb)
                from public.guest_content c
                where c.published and (c.unlock = 'always' or unlocked)
                  and (c.event_keys is null or c.event_keys && h.invited_events)),
    'requests', case when unlocked then
               (select coalesce(jsonb_agg(jsonb_build_object(
                  'kind', q.kind, 'body', q.body, 'from_name', q.from_name, 'created_at', q.created_at)
                  order by q.created_at desc), '[]'::jsonb)
                from public.guest_requests q where q.household_id = h.id and q.kind <> 'message')
               else '[]'::jsonb end
  );
end $$;

create or replace function public.guest_mark_opened(p_token text)
returns void language sql volatile security definer set search_path = public as $$
  update public.households
     set invite_opened_at = coalesce(invite_opened_at, now()),
         invite_status = case when invite_status in ('not_sent','sent') then 'opened' else invite_status end
   where token = p_token
$$;

-- p_data: {"guests":[{"id":uuid,"name":text?,"dietary":text?,"responses":{"ceremony":true,...}}],
--          "message":text?, "song":text?}
create or replace function public.guest_submit_rsvp(p_token text, p_data jsonb)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  h public.households;
  g jsonb;
  gid uuid;
  ev text;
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
      if ev = any(h.invited_events) and jsonb_typeof(g->'responses'->ev) = 'boolean' then
        insert into public.rsvp_responses (guest_id, event_key, attending, updated_at)
        values (gid, ev, (g->'responses'->>ev)::boolean, now())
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

create or replace function public.guest_add_request(p_token text, p_kind text, p_body text, p_from text default null)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare h public.households;
begin
  select * into h from public.households where token = p_token;
  if not found then raise exception 'invite not found'; end if;
  if h.rsvp_submitted_at is null then raise exception 'Please RSVP first'; end if;
  if p_kind not in ('song','food','entertainment','other') then raise exception 'unknown request type'; end if;
  if nullif(btrim(coalesce(p_body,'')), '') is null then raise exception 'Please write something first'; end if;
  if (select count(*) from public.guest_requests where household_id = h.id) >= 50 then
    raise exception 'That''s a lot of requests! Please text us instead.';
  end if;
  insert into public.guest_requests (household_id, from_name, kind, body)
  values (h.id, coalesce(nullif(left(btrim(p_from), 80), ''), h.display_name), p_kind, left(btrim(p_body), 1000));
  return public.guest_portal(p_token);
end $$;

-- A tiny public teaser for the home page (no guest data).
create or replace function public.public_info()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(key, value), '{}'::jsonb) from public.settings
  where key in ('couple','wedding_date','city')
$$;

revoke execute on function public.guest_portal(text), public.guest_mark_opened(text),
  public.guest_submit_rsvp(text, jsonb), public.guest_add_request(text, text, text, text),
  public.public_info() from public;
grant execute on function public.guest_portal(text), public.guest_mark_opened(text),
  public.guest_submit_rsvp(text, jsonb), public.guest_add_request(text, text, text, text),
  public.public_info() to anon, authenticated;
