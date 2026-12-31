alter table public.profiles
  add column if not exists display_name text,
  add column if not exists avatar_path text,
  add column if not exists animations_enabled boolean not null default true;

alter table public.profiles
  add constraint profiles_display_name_length
    check (display_name is null or length(btrim(display_name)) between 1 and 80),
  add constraint profiles_avatar_path_owner
    check (avatar_path is null or split_part(avatar_path, '/', 1) = id::text);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'profile-avatars',
  'profile-avatars',
  false,
  2097152,
  array['image/jpeg']
)
on conflict (id) do update set
  name = excluded.name,
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create policy profile_avatars_select on storage.objects for select to authenticated
  using (bucket_id = 'profile-avatars' and (storage.foldername(name))[1] = auth.uid()::text);
create policy profile_avatars_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'profile-avatars' and (storage.foldername(name))[1] = auth.uid()::text);
create policy profile_avatars_delete on storage.objects for delete to authenticated
  using (bucket_id = 'profile-avatars' and (storage.foldername(name))[1] = auth.uid()::text);
