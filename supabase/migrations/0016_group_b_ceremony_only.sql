-- Group B is invited to the ceremony only (no party).
create or replace function public.households_defaults() returns trigger language plpgsql as $$
begin
  if new.invited_events is null or (tg_op = 'UPDATE' and new.group_code is distinct from old.group_code
       and new.invited_events is not distinct from old.invited_events) then
    new.invited_events := case new.group_code
      when 'A' then array['ceremony','dinner','party']
      when 'B' then array['ceremony']
      else array['party'] end;
  end if;
  new.updated_at := now();
  return new;
end $$;

-- Existing Group B invites: drop the party, and any party answers they may have given.
delete from public.rsvp_responses r using public.guests g, public.households h
  where r.guest_id = g.id and g.household_id = h.id and h.group_code = 'B' and r.event_key <> 'ceremony';
update public.households set invited_events = array['ceremony'] where group_code = 'B';

update public.email_templates set
  label = 'Group B — ceremony',
  greeting = 'We''re getting married, and we''d love for you to be there!',
  body = 'Saturday, April 10, 2027 · Ceremony at 1:00 pm. Open your invitation to see the details and RSVP by Sunday, January 10, 2027.',
  updated_at = now()
where key = 'B';

-- This question only made sense for guests going to both the ceremony and the party.
update public.guest_content set published = false, updated_at = now()
where section = 'faq' and title = 'What happens between the ceremony and the party?' and groups = array['B'];
