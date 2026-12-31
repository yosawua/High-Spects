create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  theme_id text not null default 'neon-pixel'
    check (theme_id in ('neon-pixel', 'gris-aqua')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

create policy profiles_owner_select on public.profiles for select to authenticated
  using (id = auth.uid());
create policy profiles_owner_insert on public.profiles for insert to authenticated
  with check (id = auth.uid());
create policy profiles_owner_update on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

grant select, insert, update on public.profiles to authenticated;
