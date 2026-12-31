create table public.money_categories (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 80),
  kind text not null check (kind in ('income', 'expense')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, id, kind)
);

create unique index money_categories_owner_kind_name_idx
  on public.money_categories (owner_id, kind, lower(btrim(name)));

create table public.money_transactions (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  category_id uuid not null,
  kind text not null check (kind in ('income', 'expense')),
  amount numeric(12, 2) not null check (amount > 0),
  occurred_on date not null,
  note text check (note is null or length(note) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (owner_id, category_id, kind)
    references public.money_categories (owner_id, id, kind) on delete restrict
);

create index money_transactions_owner_date_idx
  on public.money_transactions (owner_id, occurred_on desc);
create index money_transactions_owner_category_date_idx
  on public.money_transactions (owner_id, category_id, occurred_on desc);

create table public.monthly_budgets (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  category_id uuid not null,
  category_kind text not null default 'expense' check (category_kind = 'expense'),
  budget_month date not null check (extract(day from budget_month) = 1),
  amount numeric(12, 2) not null check (amount > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, category_id, budget_month),
  foreign key (owner_id, category_id, category_kind)
    references public.money_categories (owner_id, id, kind) on delete restrict
);

create index monthly_budgets_owner_month_idx
  on public.monthly_budgets (owner_id, budget_month);

alter table public.money_categories enable row level security;
alter table public.money_transactions enable row level security;
alter table public.monthly_budgets enable row level security;

create policy money_categories_owner_all on public.money_categories for all to authenticated
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy money_transactions_owner_all on public.money_transactions for all to authenticated
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy monthly_budgets_owner_all on public.monthly_budgets for all to authenticated
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());

grant select, insert, update, delete on public.money_categories to authenticated;
grant select, insert, update, delete on public.money_transactions to authenticated;
grant select, insert, update, delete on public.monthly_budgets to authenticated;
