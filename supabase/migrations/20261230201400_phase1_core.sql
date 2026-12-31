create table public.subjects (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (length(btrim(name)) > 0),
  color text not null check (color ~ '^#[0-9A-Fa-f]{6}$'),
  created_at timestamptz not null default now(),
  unique (owner_id, id)
);

create table public.events (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (length(btrim(name)) > 0),
  starts_at timestamptz not null,
  ends_at timestamptz not null check (ends_at >= starts_at),
  parent_event_id uuid,
  created_at timestamptz not null default now(),
  unique (owner_id, id),
  check (parent_event_id is null or parent_event_id <> id),
  foreign key (owner_id, parent_event_id)
    references public.events (owner_id, id)
);

create table public.milestones (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  event_id uuid not null,
  name text not null check (length(btrim(name)) > 0),
  occurs_at timestamptz not null,
  created_at timestamptz not null default now(),
  unique (owner_id, id),
  foreign key (owner_id, event_id) references public.events (owner_id, id)
);

create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (length(btrim(name)) > 0),
  description text,
  due_at timestamptz,
  subject_id uuid,
  event_id uuid,
  status text not null default 'pending'
    check (status in ('pending', 'in_progress', 'completed', 'cancelled')),
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (owner_id, id),
  check ((status = 'completed') = (completed_at is not null)),
  foreign key (owner_id, subject_id) references public.subjects (owner_id, id),
  foreign key (owner_id, event_id) references public.events (owner_id, id)
);

create index events_owner_starts_idx on public.events (owner_id, starts_at);
create index milestones_owner_occurs_idx on public.milestones (owner_id, occurs_at);
create index tasks_owner_due_idx on public.tasks (owner_id, due_at);
create index tasks_owner_subject_due_idx on public.tasks (owner_id, subject_id, due_at);

alter table public.subjects enable row level security;
alter table public.events enable row level security;
alter table public.milestones enable row level security;
alter table public.tasks enable row level security;

create policy subjects_owner_all on public.subjects for all to authenticated
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy events_owner_all on public.events for all to authenticated
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy milestones_owner_all on public.milestones for all to authenticated
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy tasks_owner_all on public.tasks for all to authenticated
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());
