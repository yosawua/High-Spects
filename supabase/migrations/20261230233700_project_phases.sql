create table public.project_phases (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  project_id uuid not null,
  name text not null check (length(btrim(name)) between 1 and 160),
  due_at timestamptz,
  status text not null default 'pending'
    check (status in ('pending', 'in_progress', 'completed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, id),
  foreign key (owner_id, project_id)
    references public.projects (owner_id, id) on delete cascade
);

create index project_phases_owner_project_due_idx
  on public.project_phases (owner_id, project_id, due_at);

alter table public.project_phases enable row level security;

create policy project_phases_owner_all on public.project_phases for all to authenticated
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());

grant select, insert, update, delete on public.project_phases to authenticated;
