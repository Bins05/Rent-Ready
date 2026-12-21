create table if not exists public.employees (
  id uuid primary key default gen_random_uuid(),
  user_id uuid unique not null references auth.users(id) on delete cascade,
  full_name text not null,
  email text not null,
  role text not null default 'employee' check (role in ('admin', 'employee')),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

alter table public.employees enable row level security;
grant select, insert, update, delete on public.employees to authenticated;

drop policy if exists "Users can read employee records" on public.employees;
create policy "Users can read employee records" on public.employees for select using (user_id = auth.uid() or public.is_admin());
drop policy if exists "Admins can create employee records" on public.employees;
create policy "Admins can create employee records" on public.employees for insert with check (public.is_admin());
drop policy if exists "Admins can update employee records" on public.employees;
create policy "Admins can update employee records" on public.employees for update using (public.is_admin());
drop policy if exists "Admins can delete employee records" on public.employees;
create policy "Admins can delete employee records" on public.employees for delete using (public.is_admin());

create or replace function public.delete_employee(p_employee_id uuid)
returns void language plpgsql security definer set search_path = public
as $$
begin
  delete from public.employees where id = p_employee_id and public.is_admin();
end;
$$;
grant execute on function public.delete_employee(uuid) to authenticated;

insert into public.employees (user_id, full_name, email, role)
select u.id, coalesce(u.raw_user_meta_data ->> 'full_name', u.email), u.email,
  case when u.id = 'afc5ffc9-2035-43af-8481-83a7770dc996' then 'admin' else 'employee' end
from auth.users u
on conflict (user_id) do update set full_name = excluded.full_name, email = excluded.email, role = case when employees.role = 'admin' then 'admin' else excluded.role end, updated_at = timezone('utc', now());

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  insert into public.profiles (id, full_name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'full_name', new.email))
  on conflict (id) do nothing;
  insert into public.employees (user_id, full_name, email)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'full_name', new.email), new.email)
  on conflict (user_id) do nothing;
  return new;
end;
$$;
