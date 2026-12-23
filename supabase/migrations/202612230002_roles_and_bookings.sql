-- Profiles are authoritative. Reconcile the directory without changing anyone's access.
update public.employees e set role = p.role
from public.profiles p where e.user_id = p.id and e.role <> p.role;

create or replace function public.set_employee_role(p_employee_id uuid, p_role text)
returns void language plpgsql security definer set search_path = ''
as $$
declare target uuid;
begin
  if auth.uid() is null or not public.is_admin() then raise exception 'Admin access required'; end if;
  if p_role is null or p_role not in ('admin','employee') then raise exception 'Invalid role'; end if;
  select user_id into strict target from public.employees where id = p_employee_id for update;
  if target = auth.uid() then raise exception 'You cannot change your own role'; end if;
  update public.profiles set role = p_role where id = target;
  if not found then raise exception 'Missing profile'; end if;
  update public.employees set role = p_role, updated_at = now() where id = p_employee_id;
end;
$$;
revoke execute on function public.set_employee_role(uuid,text) from public, anon;
grant execute on function public.set_employee_role(uuid,text) to authenticated;
revoke update on public.employees from authenticated;

alter table public.bookings add column if not exists customer_id uuid references public.customers(id) on delete set null;
create index if not exists bookings_customer_idx on public.bookings(customer_id);

-- Link old bookings only when there is one unambiguous directory entry per owner.
with singles as (
  select owner_id, lower(trim(full_name)) as name, (array_agg(id))[1] as id
  from public.customers group by owner_id, lower(trim(full_name)) having count(*) = 1
)
update public.bookings b set customer_id = s.id from singles s
where b.customer_id is null and b.owner_id = s.owner_id and lower(trim(b.customer_name)) = s.name;

create or replace function public.save_customer(p_name text, p_email text, p_phone text)
returns uuid language plpgsql security invoker set search_path = ''
as $$
declare
  cid uuid;
  owner uuid := auth.uid();
  label text := lower(trim(p_name));
  mail text := lower(trim(coalesce(p_email,'')));
  tel text := regexp_replace(coalesce(p_phone,''),'[^0-9]','','g');
begin
  if owner is null or coalesce(label,'') = '' then raise exception 'Customer name required'; end if;
  perform pg_advisory_xact_lock(hashtextextended(owner::text || label, 0));
  select id into cid from public.customers
  where owner_id = owner and lower(trim(full_name)) = label
    and lower(trim(coalesce(email,''))) = mail
    and regexp_replace(coalesce(phone,''),'[^0-9]','','g') = tel
  order by created_at, id limit 1;
  if cid is null then
    insert into public.customers(owner_id,full_name,email,phone)
    values(owner,trim(p_name),mail,trim(p_phone)) returning id into cid;
  end if;
  return cid;
end;
$$;

create or replace function public.create_booking(p_customer_id uuid, p_name text, p_email text, p_phone text,
  p_event text, p_facility text, p_date date, p_cents integer)
returns uuid language plpgsql security invoker set search_path = ''
as $$
declare cid uuid; customer text; bid uuid;
begin
  if auth.uid() is null or coalesce(trim(p_event),'') = '' or p_facility is null then
    raise exception 'Event and facility required';
  end if;
  cid := coalesce(p_customer_id, public.save_customer(p_name,p_email,p_phone));
  select full_name into strict customer from public.customers where id = cid;
  insert into public.bookings(owner_id,customer_id,customer_name,event_name,facility,rental_date,total_cents,status)
  values(auth.uid(),cid,customer,trim(p_event),p_facility,p_date,p_cents,'pending') returning id into bid;
  return bid;
end;
$$;
revoke execute on function public.save_customer(text,text,text) from public, anon;
revoke execute on function public.create_booking(uuid,text,text,text,text,text,date,integer) from public, anon;
grant execute on function public.save_customer(text,text,text) to authenticated;
grant execute on function public.create_booking(uuid,text,text,text,text,text,date,integer) to authenticated;
notify pgrst, 'reload schema';
