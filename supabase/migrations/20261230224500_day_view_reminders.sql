create table public.reminders (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  task_id uuid,
  milestone_id uuid,
  remind_at timestamptz not null,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (owner_id, id),
  check ((task_id is not null) <> (milestone_id is not null)),
  foreign key (owner_id, task_id)
    references public.tasks (owner_id, id) on delete cascade,
  foreign key (owner_id, milestone_id)
    references public.milestones (owner_id, id) on delete cascade
);

create index reminders_owner_time_idx on public.reminders (owner_id, remind_at);

alter table public.reminders enable row level security;

create policy reminders_owner_all on public.reminders for all to authenticated
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());

grant select, insert, update, delete on public.reminders to authenticated;
