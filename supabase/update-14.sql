-- Othoi 8.0: profile details a person fills in themselves (students and teachers).
alter table public.ex_profiles add column if not exists institution text;
alter table public.ex_profiles add column if not exists hsc_year int;
alter table public.ex_profiles add column if not exists target_uni text;
alter table public.ex_profiles add column if not exists district text;
alter table public.ex_profiles add column if not exists bio text;
alter table public.ex_profiles drop constraint if exists ex_profiles_institution_len;
alter table public.ex_profiles add constraint ex_profiles_institution_len check (institution is null or char_length(institution) <= 120);
alter table public.ex_profiles drop constraint if exists ex_profiles_bio_len;
alter table public.ex_profiles add constraint ex_profiles_bio_len check (bio is null or char_length(bio) <= 300);
alter table public.ex_profiles drop constraint if exists ex_profiles_district_len;
alter table public.ex_profiles add constraint ex_profiles_district_len check (district is null or char_length(district) <= 40);
alter table public.ex_profiles drop constraint if exists ex_profiles_target_len;
alter table public.ex_profiles add constraint ex_profiles_target_len check (target_uni is null or char_length(target_uni) <= 20);
alter table public.ex_profiles drop constraint if exists ex_profiles_hsc_year_range;
alter table public.ex_profiles add constraint ex_profiles_hsc_year_range check (hsc_year is null or hsc_year between 2015 and 2035);
grant update (full_name, institution, hsc_year, target_uni, district, bio) on public.ex_profiles to authenticated;
notify pgrst, 'reload schema';
