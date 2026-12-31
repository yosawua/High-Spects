create table public.projects (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  subject_id uuid not null,
  name text not null check (length(btrim(name)) > 0),
  description text,
  due_at timestamptz,
  status text not null default 'pending'
    check (status in ('pending', 'in_progress', 'completed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, id),
  foreign key (owner_id, subject_id) references public.subjects (owner_id, id)
);

create index projects_owner_subject_due_idx on public.projects (owner_id, subject_id, due_at);

create table public.study_files (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  subject_id uuid,
  task_id uuid,
  display_name text not null check (length(btrim(display_name)) > 0),
  object_path text not null unique,
  content_type text not null check (
    content_type in ('application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/gif')
  ),
  size_bytes bigint not null check (size_bytes between 1 and 10485760),
  created_at timestamptz not null default now(),
  check (split_part(object_path, '/', 1) = owner_id::text),
  unique (owner_id, id),
  foreign key (owner_id, subject_id) references public.subjects (owner_id, id),
  foreign key (owner_id, task_id) references public.tasks (owner_id, id)
);

create index study_files_owner_subject_created_idx
  on public.study_files (owner_id, subject_id, created_at desc);
create index study_files_owner_task_idx on public.study_files (owner_id, task_id);

alter table public.projects enable row level security;
alter table public.study_files enable row level security;

create policy projects_owner_all on public.projects for all to authenticated
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy study_files_owner_all on public.study_files for all to authenticated
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());

grant select, insert, update, delete on public.projects to authenticated;
grant select, insert, update, delete on public.study_files to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'study-files',
  'study-files',
  false,
  10485760,
  array['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/gif']
)
on conflict (id) do update set
  name = excluded.name,
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create policy study_files_storage_select on storage.objects for select to authenticated
  using (bucket_id = 'study-files' and (storage.foldername(name))[1] = auth.uid()::text);
create policy study_files_storage_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'study-files' and (storage.foldername(name))[1] = auth.uid()::text);
create policy study_files_storage_update on storage.objects for update to authenticated
  using (bucket_id = 'study-files' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'study-files' and (storage.foldername(name))[1] = auth.uid()::text);
create policy study_files_storage_delete on storage.objects for delete to authenticated
  using (bucket_id = 'study-files' and (storage.foldername(name))[1] = auth.uid()::text);
