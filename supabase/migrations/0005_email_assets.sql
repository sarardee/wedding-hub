-- Public images used inside invite emails (the animated card preview). Nothing private goes here.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('email', 'email', true, 5242880, array['image/gif','image/png','image/jpeg'])
on conflict (id) do nothing;
create policy "hosts manage email images" on storage.objects for all
  using (bucket_id = 'email' and public.host_can('guests', true))
  with check (bucket_id = 'email' and public.host_can('guests', true));
