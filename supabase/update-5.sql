-- v5: owner's self-test runs for the AI helper (used from the dashboard Test button).
create table if not exists public.ex_selftest (id int primary key default 1 check (id = 1), runs_left int not null default 0);
alter table public.ex_selftest enable row level security;
insert into public.ex_selftest (id, runs_left) values (1, 0) on conflict (id) do nothing;
create or replace function public.ex_selftest_take() returns boolean
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  update public.ex_selftest set runs_left = runs_left - 1 where id = 1 and runs_left > 0 returning runs_left into n;
  return n is not null;
end $$;
revoke all on function public.ex_selftest_take() from public, anon, authenticated;
grant execute on function public.ex_selftest_take() to service_role;
