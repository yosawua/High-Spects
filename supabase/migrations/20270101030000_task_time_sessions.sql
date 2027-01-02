create table public.task_time_sessions (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  task_id uuid not null,
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  created_at timestamptz not null default now(),
  unique (owner_id, id),
  foreign key (owner_id, task_id) references public.tasks (owner_id, id) on delete cascade,
  check (ended_at is null or ended_at >= started_at)
);

create index task_time_sessions_owner_task_idx
  on public.task_time_sessions (owner_id, task_id, started_at desc);
create unique index task_time_sessions_one_running_idx
  on public.task_time_sessions (owner_id) where ended_at is null;
alter table public.task_time_sessions enable row level security;
create policy task_time_sessions_owner_all on public.task_time_sessions for all to authenticated
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());
grant select, insert, update, delete on public.task_time_sessions to authenticated;
