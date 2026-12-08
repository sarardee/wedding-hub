-- guest_content_for is an internal helper of guest_portal; nobody should call it directly.
revoke execute on function public.guest_content_for(public.households, boolean) from public, anon, authenticated;
alter function public.new_token() set search_path = public, extensions;
alter function public.households_defaults() set search_path = public;
revoke execute on function public.whoami_host() from anon;
