-- Storage for question pictures (crops of the uploaded paper).
-- Run after schema.sql.
insert into storage.buckets (id, name, public)
values ('exam-images', 'exam-images', true)
on conflict (id) do nothing;

drop policy if exists ex_images_admin_insert on storage.objects;
create policy ex_images_admin_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'exam-images' and public.ex_is_admin());

drop policy if exists ex_images_admin_update on storage.objects;
create policy ex_images_admin_update on storage.objects for update to authenticated
  using (bucket_id = 'exam-images' and public.ex_is_admin());

drop policy if exists ex_images_admin_delete on storage.objects;
create policy ex_images_admin_delete on storage.objects for delete to authenticated
  using (bucket_id = 'exam-images' and public.ex_is_admin());
