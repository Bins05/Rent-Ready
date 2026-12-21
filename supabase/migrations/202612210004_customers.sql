create table if not exists public.customers (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  full_name text not null,
  email text,
  phone text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

alter table public.customers enable row level security;
grant select, insert, update, delete on public.customers to authenticated;

drop policy if exists "Users can read customers" on public.customers;
create policy "Users can read customers" on public.customers for select using (owner_id = auth.uid() or public.is_admin());
drop policy if exists "Users can create customers" on public.customers;
create policy "Users can create customers" on public.customers for insert with check (owner_id = auth.uid());
drop policy if exists "Users can update customers" on public.customers;
create policy "Users can update customers" on public.customers for update using (owner_id = auth.uid() or public.is_admin());
drop policy if exists "Users can delete customers" on public.customers;
create policy "Users can delete customers" on public.customers for delete using (owner_id = auth.uid() or public.is_admin());

create or replace function public.delete_customer(p_customer_id uuid)
returns void language plpgsql security definer set search_path = public
as $$
begin
  delete from public.customers where id = p_customer_id and (owner_id = auth.uid() or public.is_admin());
end;
$$;
grant execute on function public.delete_customer(uuid) to authenticated;
