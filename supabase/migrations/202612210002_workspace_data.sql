create table if not exists public.equipment (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  category text not null default 'General',
  stock integer not null default 0 check (stock >= 0),
  daily_rate_cents integer not null default 0 check (daily_rate_cents >= 0),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.bookings (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  event_name text not null,
  customer_name text not null,
  rental_date date not null,
  status text not null default 'pending' check (status in ('pending', 'confirmed', 'completed', 'cancelled')),
  total_cents integer not null default 0 check (total_cents >= 0),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

alter table public.equipment enable row level security;
alter table public.bookings enable row level security;

grant select, insert, update, delete on public.profiles to authenticated;
grant select, insert, update, delete on public.equipment to authenticated;
grant select, insert, update, delete on public.bookings to authenticated;

drop policy if exists "Users can read equipment" on public.equipment;
create policy "Users can read equipment" on public.equipment for select using (owner_id = auth.uid() or public.is_admin());
drop policy if exists "Users can create equipment" on public.equipment;
create policy "Users can create equipment" on public.equipment for insert with check (owner_id = auth.uid());
drop policy if exists "Users can update equipment" on public.equipment;
create policy "Users can update equipment" on public.equipment for update using (owner_id = auth.uid() or public.is_admin());
drop policy if exists "Users can delete equipment" on public.equipment;
create policy "Users can delete equipment" on public.equipment for delete using (owner_id = auth.uid() or public.is_admin());

drop policy if exists "Users can read bookings" on public.bookings;
create policy "Users can read bookings" on public.bookings for select using (owner_id = auth.uid() or public.is_admin());
drop policy if exists "Users can create bookings" on public.bookings;
create policy "Users can create bookings" on public.bookings for insert with check (owner_id = auth.uid());
drop policy if exists "Users can update bookings" on public.bookings;
create policy "Users can update bookings" on public.bookings for update using (owner_id = auth.uid() or public.is_admin());
drop policy if exists "Users can delete bookings" on public.bookings;
create policy "Users can delete bookings" on public.bookings for delete using (owner_id = auth.uid() or public.is_admin());

create or replace function public.delete_booking(p_booking_id uuid)
returns void language plpgsql security definer set search_path = public
as $$
begin
  delete from public.bookings
  where id = p_booking_id and (owner_id = auth.uid() or public.is_admin());
end;
$$;

create or replace function public.delete_equipment(p_equipment_id uuid)
returns void language plpgsql security definer set search_path = public
as $$
begin
  delete from public.equipment
  where id = p_equipment_id and (owner_id = auth.uid() or public.is_admin());
end;
$$;

grant execute on function public.delete_booking(uuid) to authenticated;
grant execute on function public.delete_equipment(uuid) to authenticated;
