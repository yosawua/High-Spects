create table public.notes (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 80),
  description text not null default '' check (length(description) <= 280),
  color text not null default '#1F2937' check (color ~ '^#[0-9A-Fa-f]{6}$'),
  background_opacity smallint not null default 100 check (background_opacity between 0 and 100),
  image_path text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, id),
  check (
    image_path is null or (
      split_part(image_path, '/', 1) = owner_id::text
      and split_part(image_path, '/', 2) <> ''
      and split_part(image_path, '/', 3) = ''
    )
  )
);

create index notes_owner_updated_idx on public.notes (owner_id, updated_at desc);

alter table public.notes enable row level security;

create policy notes_owner_all on public.notes for all to authenticated
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'note-images',
  'note-images',
  false,
  4194304,
  array['image/jpeg']
)
on conflict (id) do update set
  name = excluded.name,
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create policy note_images_select on storage.objects for select to authenticated
  using (bucket_id = 'note-images' and (storage.foldername(name))[1] = auth.uid()::text);
create policy note_images_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'note-images' and (storage.foldername(name))[1] = auth.uid()::text);
create policy note_images_delete on storage.objects for delete to authenticated
  using (bucket_id = 'note-images' and (storage.foldername(name))[1] = auth.uid()::text);
