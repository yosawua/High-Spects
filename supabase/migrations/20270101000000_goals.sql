create table public.goals (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 160),
  description text,
  due_on date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, id)
);

create table public.goal_steps (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  goal_id uuid not null,
  name text not null check (length(btrim(name)) between 1 and 160),
  due_on date,
  completed boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (owner_id, goal_id)
    references public.goals (owner_id, id) on delete cascade
);

create index goals_owner_due_idx on public.goals (owner_id, due_on);
create index goal_steps_owner_goal_due_idx on public.goal_steps (owner_id, goal_id, due_on);

alter table public.goals enable row level security;
alter table public.goal_steps enable row level security;

create policy goals_owner_all on public.goals for all to authenticated
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy goal_steps_owner_all on public.goal_steps for all to authenticated
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());

grant select, insert, update, delete on public.goals to authenticated;
grant select, insert, update, delete on public.goal_steps to authenticated;
