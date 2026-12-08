-- Private details (reception address, e-transfer email) are only revealed to guests who have RSVP'd.
-- The e-transfer email is no longer a "public" setting; guest_portal adds it only after RSVP.
update public.settings set is_public = false, description = 'Email for Interac e-Transfer gifts (shown to guests only after they RSVP)'
 where key = 'etransfer_email';
update public.guest_content set published = true where section = 'gifts';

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
    -- only after RSVP
    'private', case when unlocked then jsonb_build_object(
                 'etransfer_email', nullif((select value #>> '{}' from public.settings where key = 'etransfer_email'), ''))
               else '{}'::jsonb end,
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
    'content', public.guest_content_for(h, unlocked),
    'requests', case when unlocked then
               (select coalesce(jsonb_agg(jsonb_build_object(
                  'kind', q.kind, 'body', q.body, 'from_name', q.from_name, 'created_at', q.created_at)
                  order by q.created_at desc), '[]'::jsonb)
                from public.guest_requests q where q.household_id = h.id and q.kind <> 'message')
               else '[]'::jsonb end
  );
end $$;

-- One place for hosts to set the private details. Owners, or editors of both the schedule and guest-website sections.
create or replace function public.host_set_private_details(p_reception_address text, p_etransfer_email text)
returns void language plpgsql volatile security definer set search_path = public as $$
declare addr text := nullif(btrim(coalesce(p_reception_address, '')), '');
        em text := nullif(btrim(coalesce(p_etransfer_email, '')), '');
begin
  if not (public.host_can('schedule', true) and public.host_can('content', true)) then
    raise exception 'Only hosts who can edit the schedule and guest website can change these.';
  end if;
  if em is not null and em !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'That e-transfer email doesn''t look right.'; end if;
  update public.events
     set address = addr,
         maps_query = case when addr is null then null else 'The Angus House, ' || replace(addr, E'\n', ', ') end,
         address_after_rsvp = true
   where key in ('dinner', 'party');
  update public.settings set value = to_jsonb(coalesce(em, '')), updated_at = now() where key = 'etransfer_email';
  update public.questions set status = 'answered', resolved_at = now(),
         answer = coalesce(answer, 'Added on the website (Private details).')
   where status = 'open' and ((title = 'Angus House address' and addr is not null) or (title = 'E-transfer email for gifts' and em is not null));
end $$;
revoke execute on function public.host_set_private_details(text, text) from public, anon;
grant execute on function public.host_set_private_details(text, text) to authenticated;
