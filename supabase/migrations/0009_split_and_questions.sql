-- 1. Guests can ask the hosts a question (before or after RSVP).
-- 2. A guest can give someone on their invite their own invite, sent to that person's email.

alter table public.guest_requests drop constraint if exists guest_requests_kind_check;
alter table public.guest_requests add constraint guest_requests_kind_check
  check (kind in ('song','food','entertainment','message','question','other'));

alter table public.households add column if not exists split_from uuid references public.households(id) on delete set null;

create or replace function public.guest_add_request(p_token text, p_kind text, p_body text, p_from text default null)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare h public.households;
begin
  select * into h from public.households where token = p_token;
  if not found then raise exception 'invite not found'; end if;
  if p_kind <> 'question' and h.rsvp_submitted_at is null then raise exception 'Please RSVP first'; end if;
  if p_kind not in ('song','food','entertainment','question','other') then raise exception 'unknown request type'; end if;
  if nullif(btrim(coalesce(p_body,'')), '') is null then raise exception 'Please write something first'; end if;
  if (select count(*) from public.guest_requests where household_id = h.id) >= 50 then
    raise exception 'That''s a lot of requests! Please text us instead.';
  end if;
  insert into public.guest_requests (household_id, from_name, kind, body)
  values (h.id, coalesce(nullif(left(btrim(p_from), 80), ''), h.display_name), p_kind, left(btrim(p_body), 1000));
  return public.guest_portal(p_token);
end $$;

-- Moves the chosen people (not everyone) from this invite onto a new invite of the same group,
-- addressed to p_email. Returns the new invite's id; the website then asks send-invites to email it.
create or replace function public.guest_split_invite(p_token text, p_guest_ids uuid[], p_email text)
returns uuid language plpgsql volatile security definer set search_path = public as $$
declare
  h public.households;
  n_all int; n_sel int;
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_name text;
  v_id uuid;
begin
  select * into h from public.households where token = p_token for update;
  if not found then raise exception 'invite not found'; end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(v_email) > 200 then
    raise exception 'Please enter a valid email address.';
  end if;
  select count(*) into n_all from public.guests where household_id = h.id;
  select count(*) into n_sel from public.guests where household_id = h.id and id = any(p_guest_ids);
  if n_sel = 0 or n_sel <> coalesce(array_length(p_guest_ids, 1), 0) then
    raise exception 'Please choose who should get their own invite.';
  end if;
  if n_sel >= n_all then raise exception 'At least one person needs to stay on this invite.'; end if;
  if (select count(*) from public.households where split_from = h.id) >= 10 then
    raise exception 'Please text Sara or Michael to split this invite further.';
  end if;

  select string_agg(coalesce(name, 'Guest'), ' & ' order by is_plus_one, sort, created_at) into v_name
    from public.guests where household_id = h.id and id = any(p_guest_ids);

  insert into public.households (display_name, group_code, invited_events, email, side, split_from, notes)
  values (left(v_name, 120), h.group_code, h.invited_events, v_email, h.side, h.id,
          'Own invite, split from "' || h.display_name || '" by that invite on ' || to_char(now() at time zone 'America/Vancouver', 'Mon DD, YYYY'))
  returning id into v_id;

  update public.guests set household_id = v_id where household_id = h.id and id = any(p_guest_ids);
  update public.households set notes = trim(both E'\n' from coalesce(notes, '') || E'\n' || v_name || ' now has their own invite ('
         || to_char(now() at time zone 'America/Vancouver', 'Mon DD') || ')') where id = h.id;
  return v_id;
end $$;

revoke execute on function public.guest_split_invite(text, uuid[], text) from public;
grant execute on function public.guest_split_invite(text, uuid[], text) to anon, authenticated;
