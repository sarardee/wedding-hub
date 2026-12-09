-- The floor-plan seating planner (2D plan + 3D walk-through), moved in from the
-- old Claude artifact. One row holds every layout: tables, shapes, labels and who
-- sits in which seat (by guest id). Guests themselves come from public.guests.
create table public.seating_planner (
  id int primary key default 1 check (id = 1),
  state jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid()
);

alter table public.seating_planner enable row level security;
create policy seating_planner_read on public.seating_planner for select using (public.host_can('seating'));
create policy seating_planner_ins on public.seating_planner for insert with check (public.host_can('seating', true));
create policy seating_planner_upd on public.seating_planner for update
  using (public.host_can('seating', true)) with check (public.host_can('seating', true));

create or replace function public.touch_seating_planner() returns trigger language plpgsql as $$
begin new.updated_at := now(); new.updated_by := auth.uid(); return new; end $$;
create trigger seating_planner_touch before update on public.seating_planner
  for each row execute function public.touch_seating_planner();
