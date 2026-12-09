-- Map links search the street address itself, not "venue name + address": Google matched
-- "The Angus House" to a different place. Keep maps_query in step with the address.
update public.events
   set maps_query = replace(btrim(address), E'\n', ', ')
 where address is not null and btrim(address) <> '';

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
         maps_query = case when addr is null then null else replace(addr, E'\n', ', ') end,
         address_after_rsvp = true
   where key in ('dinner', 'party');
  update public.settings set value = to_jsonb(coalesce(em, '')), updated_at = now() where key = 'etransfer_email';
  update public.questions set status = 'answered', resolved_at = now(),
         answer = coalesce(answer, 'Added on the website (Private details).')
   where status = 'open' and ((title = 'Angus House address' and addr is not null) or (title = 'E-transfer email for gifts' and em is not null));
end $$;
revoke execute on function public.host_set_private_details(text, text) from public, anon;
grant execute on function public.host_set_private_details(text, text) to authenticated;
