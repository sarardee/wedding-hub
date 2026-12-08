-- Wedding Hub schema: guest side (households, guests, RSVPs, content) and host planning side.
create extension if not exists pgcrypto;

-- ---------------------------------------------------------------- hosts & permissions
create table public.hosts (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  display_name text,
  role text not null default 'editor' check (role in ('owner','editor','viewer')),
  sections text[],            -- null = every section; otherwise only these
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create unique index hosts_email_key on public.hosts (lower(email));

-- True when the signed-in, email-confirmed user is an active host allowed into p_section.
-- Owners can do everything. Editors/viewers are limited to their sections; viewers cannot write.
-- The 'hosts' section (managing who has access) is owner-only.
create or replace function public.host_can(p_section text, p_write boolean default false)
returns boolean language sql stable security definer set search_path = public, auth as $$
  select exists (
    select 1 from public.hosts h
    join auth.users u on lower(u.email) = lower(h.email)
    where u.id = auth.uid() and u.email_confirmed_at is not null and h.active
      and (
        h.role = 'owner'
        or (p_section <> 'hosts'
            and (h.sections is null or p_section = any(h.sections))
            and (not p_write or h.role = 'editor'))
      )
  )
$$;

create or replace function public.whoami_host()
returns jsonb language sql stable security definer set search_path = public, auth as $$
  select to_jsonb(h) from public.hosts h
  join auth.users u on lower(u.email) = lower(h.email)
  where u.id = auth.uid() and u.email_confirmed_at is not null and h.active
  limit 1
$$;

-- ---------------------------------------------------------------- wedding facts
create table public.settings (
  key text primary key,
  value jsonb not null,
  description text,
  is_public boolean not null default false,   -- shown to guests (via guest_portal)
  updated_at timestamptz not null default now()
);

create table public.events (
  key text primary key,                 -- ceremony | dinner | party
  name text not null,
  time_label text,                      -- "1:00 pm"
  starts_at timestamptz,
  venue_name text,
  address text,
  maps_query text,
  address_after_rsvp boolean not null default false,
  description text,
  sort int not null default 0
);

create table public.timeline_items (
  id uuid primary key default gen_random_uuid(),
  day date not null default '2027-04-10',
  start_time time,
  time_label text,                      -- "~2:00 – 3:30 pm"
  title text not null,
  description text,
  location text,
  audience text not null default 'hosts' check (audience in ('guests','hosts')),
  event_key text references public.events(key) on delete set null,  -- guests see it only if invited to this event
  who text,
  confirmed boolean not null default false,
  sort int not null default 0,
  created_at timestamptz not null default now()
);

create table public.guest_content (
  id uuid primary key default gen_random_uuid(),
  section text not null default 'faq' check (section in ('details','dress_code','faq','gifts','travel','stay','other')),
  title text not null,
  body text,
  event_keys text[],                    -- null = everyone; else only households invited to one of these
  unlock text not null default 'after_rsvp' check (unlock in ('always','after_rsvp')),
  published boolean not null default true,
  sort int not null default 0,
  updated_at timestamptz not null default now()
);

create table public.email_templates (
  key text primary key,                 -- A | B | C | reminder
  label text,
  subject text not null,
  greeting text,
  body text,
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- guests
create or replace function public.new_token() returns text language sql volatile as $$
  select translate(encode(gen_random_bytes(12), 'base64'), '+/', '-_')
$$;

create table public.households (
  id uuid primary key default gen_random_uuid(),
  display_name text not null,
  token text not null unique default public.new_token(),
  group_code text not null default 'A' check (group_code in ('A','B','C')),
  invited_events text[],
  email text,
  phone text,
  mailing_address text,
  side text,
  notes text,
  invite_status text not null default 'not_sent' check (invite_status in ('not_sent','sent','opened','responded')),
  invite_sent_at timestamptz,
  invite_opened_at timestamptz,
  rsvp_submitted_at timestamptz,
  rsvp_message text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create or replace function public.households_defaults() returns trigger language plpgsql as $$
begin
  if new.invited_events is null or (tg_op = 'UPDATE' and new.group_code is distinct from old.group_code
       and new.invited_events is not distinct from old.invited_events) then
    new.invited_events := case new.group_code
      when 'A' then array['ceremony','dinner','party']
      when 'B' then array['ceremony','party']
      else array['party'] end;
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger households_defaults before insert or update on public.households
  for each row execute function public.households_defaults();

create table public.guests (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  name text,                            -- null for an unnamed plus-one
  is_plus_one boolean not null default false,
  relationship text,
  attend_likelihood numeric check (attend_likelihood between 0 and 1),
  dietary text,
  notes text,
  sort int not null default 0,
  created_at timestamptz not null default now()
);
create index on public.guests (household_id);

create table public.rsvp_responses (
  guest_id uuid not null references public.guests(id) on delete cascade,
  event_key text not null references public.events(key) on delete cascade,
  attending boolean not null,
  updated_at timestamptz not null default now(),
  primary key (guest_id, event_key)
);

create table public.guest_requests (
  id uuid primary key default gen_random_uuid(),
  household_id uuid references public.households(id) on delete set null,
  from_name text,
  kind text not null default 'other' check (kind in ('song','food','entertainment','message','other')),
  body text not null,
  status text not null default 'new' check (status in ('new','considering','yes','no','done')),
  host_notes text,
  created_at timestamptz not null default now()
);

create table public.photos (
  id uuid primary key default gen_random_uuid(),
  storage_path text not null unique,
  caption text,
  uploaded_by text,
  household_id uuid references public.households(id) on delete set null,
  approved boolean not null default true,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- planning
create table public.vendors (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  category text,
  status text not null default 'researching' check (status in ('researching','contacted','quoted','booked','paid','declined')),
  contact_name text, email text, phone text, website text,
  quote numeric, deposit numeric, deposit_due date, balance_due date,
  notes text,
  created_at timestamptz not null default now()
);

create table public.budget_items (
  id uuid primary key default gen_random_uuid(),
  category text,
  item text not null,
  vendor_id uuid references public.vendors(id) on delete set null,
  estimated numeric, actual numeric, paid numeric,
  due_date date,
  notes text,
  sort int not null default 0,
  created_at timestamptz not null default now()
);

create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  details text,
  status text not null default 'todo' check (status in ('todo','doing','waiting','done')),
  priority text not null default 'normal' check (priority in ('low','normal','high')),
  category text,
  assignee text,
  due_date date,
  created_at timestamptz not null default now(),
  completed_at timestamptz
);

create table public.questions (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  details text,
  status text not null default 'open' check (status in ('open','answered','dropped')),
  answer text,
  category text,
  owner text,
  due_date date,
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);

create table public.documents (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  category text,
  url text,
  storage_path text,
  notes text,
  created_at timestamptz not null default now()
);

create table public.seating_tables (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  capacity int not null default 8,
  notes text,
  sort int not null default 0
);

create table public.seat_assignments (
  guest_id uuid primary key references public.guests(id) on delete cascade,
  table_id uuid not null references public.seating_tables(id) on delete cascade
);

create table public.decisions (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  detail text,
  category text,
  source text not null default 'site',     -- site | chat
  decided_on date not null default current_date,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- row level security
alter table public.hosts enable row level security;
create policy hosts_rw on public.hosts for all
  using (public.host_can('hosts')) with check (public.host_can('hosts', true));

do $$
declare t record;
begin
  for t in select * from (values
    ('settings','content'), ('events','schedule'), ('timeline_items','schedule'),
    ('guest_content','content'), ('email_templates','guests'),
    ('households','guests'), ('guests','guests'), ('rsvp_responses','guests'),
    ('guest_requests','requests'), ('photos','photos'),
    ('vendors','vendors'), ('budget_items','budget'), ('tasks','tasks'), ('questions','questions'),
    ('documents','documents'), ('seating_tables','seating'), ('seat_assignments','seating'),
    ('decisions','decisions')
  ) as x(tbl, section) loop
    execute format('alter table public.%I enable row level security', t.tbl);
    execute format('create policy %I on public.%I for select using (public.host_can(%L))', t.tbl||'_read', t.tbl, t.section);
    execute format('create policy %I on public.%I for insert with check (public.host_can(%L, true))', t.tbl||'_ins', t.tbl, t.section);
    execute format('create policy %I on public.%I for update using (public.host_can(%L, true)) with check (public.host_can(%L, true))', t.tbl||'_upd', t.tbl, t.section, t.section);
    execute format('create policy %I on public.%I for delete using (public.host_can(%L, true))', t.tbl||'_del', t.tbl, t.section);
  end loop;
end $$;
