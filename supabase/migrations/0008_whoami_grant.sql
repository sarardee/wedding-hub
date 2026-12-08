-- whoami_host was still executable by anon through the default PUBLIC grant.
revoke execute on function public.whoami_host() from public, anon;
grant execute on function public.whoami_host() to authenticated;
