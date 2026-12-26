-- v5.3: question pictures could not be saved ("new row violates row-level security policy").
-- Storage checks SELECT as well as INSERT when it writes a file, and there was no SELECT rule.
drop policy if exists ex_images_editor_select on storage.objects;
create policy ex_images_editor_select on storage.objects for select to authenticated
  using (bucket_id = 'exam-images' and public.ex_can_edit_path(name));
