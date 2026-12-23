begin;
-- Only the trusted admin API can set app metadata. Public signups get no directory entry.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
declare label text := coalesce(new.raw_user_meta_data->>'full_name', new.email);
begin
  insert into public.profiles(id,full_name) values(new.id,label) on conflict do nothing;
  if new.raw_app_meta_data->>'mrp_staff' = 'true' then
    insert into public.employees(user_id,full_name,email) values(new.id,label,new.email);
  end if;
  return new;
end;
$$;

-- Existing directory members are the park team. Removing a member ends shared access.
create or replace function public.park_member()
returns boolean language sql stable security definer set search_path = '' as $$
  select public.is_admin() or exists(select 1 from public.employees where user_id = auth.uid())
$$;
revoke all on function public.park_member() from public, anon;
grant execute on function public.park_member() to authenticated;

do $$
declare t text;
begin
  foreach t in array array['bookings','equipment','customers'] loop
    execute format('drop policy if exists %I on public.%I','Users can read '||t,t);
    execute format('drop policy if exists %I on public.%I','Users can update '||t,t);
    execute format('drop policy if exists %I on public.%I','Users can create '||t,t);
    execute format('create policy park_read on public.%I for select to authenticated using ((select public.park_member()))',t);
    execute format('create policy park_update on public.%I for update to authenticated using ((select public.park_member())) with check ((select public.park_member()))',t);
    execute format('create policy park_insert on public.%I for insert to authenticated with check (owner_id=auth.uid() and (select public.park_member()))',t);
    execute format('revoke update on public.%I from authenticated',t);
  end loop;
end $$;
grant update(event_name,customer_name,customer_id,facility,rental_date,status,total_cents,remarks) on public.bookings to authenticated;
grant update(name,stock,category,daily_rate_cents) on public.equipment to authenticated;
grant update(full_name,email,phone) on public.customers to authenticated;

-- Keep creator/admin deletion, reporting denied or stale deletes to the app.
create or replace function public.delete_booking(p_booking_id uuid)
returns void language plpgsql security invoker set search_path = '' as $$
begin
 delete from public.bookings where id=p_booking_id and public.park_member();
 if not found then raise exception 'Booking unavailable or deletion denied'; end if;
end $$;
create or replace function public.delete_equipment(p_equipment_id uuid)
returns void language plpgsql security invoker set search_path = '' as $$
begin
 delete from public.equipment where id=p_equipment_id and public.park_member();
 if not found then raise exception 'Equipment unavailable or deletion denied'; end if;
end $$;
create or replace function public.delete_customer(p_customer_id uuid)
returns void language plpgsql security invoker set search_path = '' as $$
begin
 delete from public.customers where id=p_customer_id and public.park_member();
 if not found then raise exception 'Customer unavailable or deletion denied'; end if;
end $$;
notify pgrst, 'reload schema';
commit;
