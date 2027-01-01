create table public.wishlist_items (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 160),
  price numeric(12, 2) check (price is null or price >= 0),
  url text check (url is null or length(url) <= 2048),
  priority smallint not null default 3 check (priority between 1 and 5),
  purchased boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index wishlist_items_owner_priority_idx on public.wishlist_items (owner_id, purchased, priority desc);
alter table public.wishlist_items enable row level security;
create policy wishlist_items_owner_all on public.wishlist_items for all to authenticated
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());
grant select, insert, update, delete on public.wishlist_items to authenticated;
