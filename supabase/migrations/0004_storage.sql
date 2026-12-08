-- Private storage for photos and documents. Hosts reach them through these policies;
-- guests only through the guest-photos edge function (which checks their invite token).
insert into storage.buckets (id, name, public, file_size_limit)
values ('photos', 'photos', false, 26214400), ('documents', 'documents', false, 52428800)
on conflict (id) do nothing;

create policy "hosts read photos" on storage.objects for select using (bucket_id = 'photos' and public.host_can('photos'));
create policy "hosts add photos" on storage.objects for insert with check (bucket_id = 'photos' and public.host_can('photos', true));
create policy "hosts change photos" on storage.objects for update using (bucket_id = 'photos' and public.host_can('photos', true));
create policy "hosts delete photos" on storage.objects for delete using (bucket_id = 'photos' and public.host_can('photos', true));
create policy "hosts read documents" on storage.objects for select using (bucket_id = 'documents' and public.host_can('documents'));
create policy "hosts add documents" on storage.objects for insert with check (bucket_id = 'documents' and public.host_can('documents', true));
create policy "hosts change documents" on storage.objects for update using (bucket_id = 'documents' and public.host_can('documents', true));
create policy "hosts delete documents" on storage.objects for delete using (bucket_id = 'documents' and public.host_can('documents', true));

-- Replace an invite's private link (the old one stops working).
create or replace function public.host_new_token(p_household uuid)
returns text language plpgsql volatile security definer set search_path = public as $$
declare t text;
begin
  if not public.host_can('guests', true) then raise exception 'not allowed'; end if;
  update public.households set token = public.new_token() where id = p_household returning token into t;
  return t;
end $$;
revoke execute on function public.host_new_token(uuid) from public, anon;
grant execute on function public.host_new_token(uuid) to authenticated;
