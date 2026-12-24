-- Single-park operations. Existing dates reserve the whole day until edited.
begin;
alter table public.employees add column active boolean not null default true;
revoke insert,delete on public.employees from authenticated;
revoke execute on function public.delete_employee(uuid) from public,anon,authenticated;
create or replace function public.park_member() returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from public.employees where user_id=auth.uid() and active)
$$;
create or replace function public.is_admin() returns boolean language sql stable security definer set search_path='' as $$
 select public.park_member() and exists(select from public.profiles where id=auth.uid() and role='admin')
$$;
grant execute on function public.is_admin() to authenticated;
grant select(user_id,active,role) on public.employees to service_role;
create function public.staff_state(target uuid,enabled boolean) returns void language plpgsql security definer set search_path='' as $$
begin
 if not public.is_admin() or target=auth.uid() then raise exception 'Access denied'; end if;
 update public.employees set active=enabled where user_id=target and role='employee';
 if not found then raise exception 'Select an employee account'; end if;
end $$;
create function public.staff_logins() returns table(uid uuid,last_login timestamptz) language sql stable security definer set search_path='' as $$
 select u.id,u.last_sign_in_at from auth.users u join public.employees e on e.user_id=u.id where public.is_admin()
$$;
create table public.venues(
 name text primary key, capacity integer check(capacity>0), price integer check(price>=0),
 single_use boolean not null default true
);
insert into public.venues(name) select unnest(array['Rizal Pavilion','Senior Citizen Park','Amphitheater','Boating Lagoon','Cardio Area','Pet Park','Heritage Park','New Kiddie Pool','Round Pool']);
create table public.closures(
 id uuid primary key default gen_random_uuid(), facility text references public.venues(name),
 starts date not null, ends date not null, reason text not null, check(ends>=starts)
);
alter table public.equipment add column damaged integer not null default 0 check(damaged>=0),
 add column missing integer not null default 0 check(missing>=0),add check(stock>=damaged+missing);
grant update(damaged,missing) on public.equipment to authenticated;
create sequence public.park_ref;
alter table public.bookings
 add column reference text unique,
 add column starts time not null default '00:00',
 add column ends time not null default '24:00',
 add constraint valid_hours check(starts<ends),
 add column guests integer check(guests>0),
 add column contact text,
 add column archived boolean not null default false,
 add column gear jsonb not null default '{}',
 add column returned boolean not null default false,
 add column request_id uuid unique;
update public.bookings set reference='MRP-'||extract(year from created_at at time zone 'Asia/Manila')||'-'||to_char(nextval('public.park_ref'),'FM00000000');
alter table public.bookings alter column reference set not null;
create index booking_schedule on public.bookings(rental_date,facility);
-- Refunds reduce net paid without erasing the original deposit.
do $$ declare k text;begin
 select conname into strict k from pg_constraint where conrelid='public.bookings'::regclass and contype='c' and pg_get_constraintdef(oid) like '%paid_cents%' and pg_get_constraintdef(oid) like '%reservation_cents%';
 execute format('alter table public.bookings drop constraint %I',k);
end $$;
alter table public.bookings add check (paid_cents is null or paid_cents between 0 and total_cents);
create table public.receipts(
 id uuid primary key default gen_random_uuid(), booking uuid not null references public.bookings(id),
 amount integer not null, kind text not null check(kind in ('Opening','Payment','Reservation','Refund')),
 method text, receipt text, recorded timestamptz, actor uuid, facility text, request_id uuid unique,
 check(kind='Opening' or (recorded is not null and method in ('Cash','GCash','Bank transfer','Unspecified')
 and ((kind='Refund' and amount<0) or (kind<>'Refund' and amount>0))))
);
create index receipt_booking on public.receipts(booking);
insert into public.receipts(booking,amount,kind,receipt,facility)
 select id,paid_cents,'Opening',or_number,facility from public.bookings where paid_cents>0;
create table public.activity(
 id bigint generated always as identity primary key, at_time timestamptz not null default now(),
 actor uuid, staff text, entity text not null, action text not null, subject text, before_data jsonb, after_data jsonb
);
create table public.park_signal(id integer primary key, tick bigint not null);
insert into public.park_signal values(1,0);
do $$ declare t text; begin
 foreach t in array array['venues','closures','receipts','park_signal','activity'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('revoke all on public.%I from public,anon,authenticated',t);
  execute format('grant select on public.%I to authenticated',t);
  if t<>'activity' then
   execute format('create policy team_read on public.%I for select to authenticated using ((select public.park_member()))',t);
  end if;
 end loop;
 if exists(select from pg_publication where pubname='supabase_realtime') then
  alter publication supabase_realtime add table public.park_signal;
 end if;
end $$;
create policy audit_read on public.activity for select to authenticated using ((select public.is_admin()));
grant update(capacity,price,single_use) on public.venues to authenticated;
grant insert,delete on public.closures to authenticated;
create policy venue_admin on public.venues for update to authenticated using(public.is_admin());
create policy closure_admin on public.closures for all to authenticated using(public.is_admin()) with check(public.is_admin());
create function public.park_log() returns trigger language plpgsql security definer set search_path='' as $$
declare prev jsonb:=to_jsonb(old); curr jsonb:=to_jsonb(new); rowdata jsonb:=coalesce(curr,prev);
begin
 insert into public.activity(actor,staff,entity,action,subject,before_data,after_data)
 values(auth.uid(),(select full_name from public.employees where user_id=auth.uid()),tg_table_name,tg_op,
 coalesce(rowdata->>'booking',rowdata->>'id',rowdata->>'name'),prev,curr);
 update public.park_signal set tick=tick+1 where id=1;
 return null;
end $$;
do $$ declare t text; begin
 foreach t in array array['bookings','equipment','customers','employees','venues','closures','receipts'] loop
 execute format('create trigger park_audit after insert or update or delete on public.%I for each row execute function public.park_log()',t);
 end loop;
end $$;
create function public.booking_history(bid uuid) returns table(moment timestamptz,staff_name text,operation text,old_value jsonb,new_value jsonb)
language sql security definer stable set search_path='' as $$
 select at_time,staff,action,before_data,after_data from public.activity
 where entity='bookings' and subject=bid::text and public.park_member() order by id desc
$$;
-- A transaction lock serializes changes across the nine venues and shared inventory.
create function public.check_schedule() returns trigger language plpgsql security definer set search_path='' as $$
declare v public.venues; key_id text; qty integer; usable integer;
begin
 perform pg_advisory_xact_lock(418742);
 if tg_table_name='closures' then
  if exists(select from public.bookings b where not archived and status in ('pending','confirmed') and rental_date between new.starts and new.ends and (new.facility is null or b.facility=new.facility)) then raise exception 'Reschedule or cancel overlapping reservations first.'; end if;
  return new;
 elsif tg_table_name='equipment' then
  if tg_op='DELETE' then
   if exists(select from public.bookings where gear ? old.id::text) then raise exception 'This item has booking history. Set stock to zero instead.';end if;
   return old;
  end if;
  key_id:=new.id::text;
  usable:=new.stock-new.missing-new.damaged;
 elsif tg_table_name='venues' then
  if exists(select from public.bookings b where b.facility=new.name and not b.archived and b.status in ('pending','confirmed') and
   (b.guests>new.capacity or (new.single_use and exists(select from public.bookings c where c.id<>b.id and not c.archived and c.facility=b.facility and c.rental_date=b.rental_date and c.starts<b.ends and c.ends>b.starts and c.status in ('pending','confirmed'))))) then
   raise exception 'Current reservations conflict with these settings.';end if;
  return new;
 else
  if new.archived or new.status in ('cancelled','completed') then return new;end if;
  select * into v from public.venues where name=new.facility;
  if new.guests>v.capacity then raise exception 'Guest count exceeds facility capacity.';end if;
  if exists(select from public.closures c where new.rental_date between c.starts and c.ends and (c.facility is null or c.facility=new.facility)) then raise exception 'This facility is closed on the selected date.'; end if;
  if coalesce(v.single_use,true) and exists(select from public.bookings b where b.id<>new.id and not b.archived and b.status in ('pending','confirmed') and b.facility=new.facility and b.rental_date=new.rental_date and b.starts<new.ends and b.ends>new.starts) then raise exception 'This facility already has a reservation during those hours.';end if;
  if new.returned then return new; end if;
  for key_id,qty in select key,value::integer from jsonb_each_text(new.gear) loop
   select stock-damaged-missing into usable from public.equipment where id=key_id::uuid;
   if usable is null or qty<=0 or key_id<>(key_id::uuid)::text then raise exception 'Check the equipment selection.';end if;
   if exists(
    with busy as (select starts,ends,(gear->>key_id)::integer n from public.bookings where id<>new.id and not archived and not returned and status in ('pending','confirmed') and rental_date=new.rental_date and gear ? key_id and starts<new.ends and ends>new.starts)
    select from (select new.starts as t union select starts from busy) x
    where qty+coalesce((select sum(n) from busy where starts<=x.t and ends>x.t),0)>usable
   ) then raise exception 'Not enough equipment for this time slot.';end if;
  end loop;
  return new;
 end if;
 if exists(
 with busy as (select rental_date,starts,ends,(gear->>key_id)::integer n from public.bookings where not archived and not returned and status in ('pending','confirmed') and gear ? key_id and rental_date>=(now() at time zone 'Asia/Manila')::date)
 select from busy x where (select sum(n) from busy where rental_date=x.rental_date and starts<=x.starts and ends>x.starts)>usable
 ) then raise exception 'Stock is reserved. Adjust the affected allocations first.';end if;
 return new;
end $$;
create trigger park_schedule before insert or update of starts,ends,status,rental_date,facility,gear,guests,archived,returned on public.bookings for each row execute function public.check_schedule();
create trigger park_closure before insert on public.closures for each row execute function public.check_schedule();
create trigger park_inventory before update or delete on public.equipment for each row execute function public.check_schedule();
create trigger park_limits before update on public.venues for each row execute function public.check_schedule();
-- All financial and reservation writes are validated as one transaction.
revoke insert,update,delete on public.bookings from authenticated;
revoke update(event_name,customer_name,customer_id,facility,rental_date,status,total_cents,remarks,or_number,reservation_cents,paid_cents) on public.bookings from authenticated;
revoke delete on public.customers,public.equipment from authenticated;
grant delete on public.customers,public.equipment,public.bookings to authenticated;
do $$ declare t text; begin
 foreach t in array array['bookings','customers','equipment'] loop
 execute format('create policy only_admin_delete on public.%I as restrictive for delete to authenticated using (public.is_admin())',t);
 end loop;
end $$;
create policy archived_only on public.bookings as restrictive for delete to authenticated using(archived);
create function public.record_money(bid uuid,amount_in integer,method_in text,receipt_in text,request_in uuid,deposit boolean default false)
returns void language plpgsql security definer set search_path='' as $$
declare b public.bookings; net bigint;
begin
 if not public.park_member() then raise exception 'Staff access required';end if;
 if amount_in<0 and not public.is_admin() then raise exception 'Refunds require an administrator';end if;
 if amount_in is null or amount_in=0 or request_in is null or method_in is null or length(receipt_in)>64 then raise exception 'Check the payment details.';end if;
 select * into strict b from public.bookings where id=bid for update;
 if exists(select from public.receipts where request_id=request_in and booking=bid) then return;end if;
 if b.archived or (b.status='cancelled' and amount_in>0) then raise exception 'Restore this reservation first.';end if;
 net:=coalesce(b.paid_cents,0)::bigint+amount_in;
 if net<0 or net>b.total_cents then raise exception 'Payment exceeds balance or refund exceeds amount received.';end if;
 if deposit and (amount_in<0 or coalesce(b.paid_cents,0)>0 or b.reservation_cents>0) then raise exception 'Reservation payment already recorded.';end if;
 insert into public.receipts(booking,amount,kind,method,receipt,recorded,actor,facility,request_id)
 values(bid,amount_in,case when amount_in<0 then 'Refund' when deposit then 'Reservation' else 'Payment' end,method_in,nullif(trim(receipt_in),''),now(),auth.uid(),b.facility,request_in);
 update public.bookings set paid_cents=net,reservation_cents=case when deposit then amount_in else reservation_cents end,or_number=coalesce(nullif(trim(receipt_in),''),or_number) where id=bid;
end $$;

create function public.save_park_booking(p jsonb) returns uuid language plpgsql security definer set search_path='' as $$
declare b public.bookings; bid uuid:=(p->>'id')::uuid; cid uuid:=nullif(p->>'customerId','')::uuid;
 token uuid:=(p->>'token')::uuid; label text; d integer:=(p->>'reservation')::integer; paid integer:=(p->>'paid')::integer;
begin
 if not public.park_member() then raise exception 'Staff access required';end if;
 perform pg_advisory_xact_lock(418742);
 if bid is not null then
  select * into strict b from public.bookings where id=bid for update;
  if b.revision is distinct from (p->>'revision')::bigint then raise exception 'Booking changed. Refresh and try again.';end if;
  if p ? 'archived' then
   if (p->>'archived')::boolean and b.status not in ('cancelled','completed') then raise exception 'Cancel or complete before archiving.';end if;
   update public.bookings set archived=(p->>'archived')::boolean where id=bid;
   return bid;
  end if;
  if b.archived then raise exception 'Restore the booking first.';end if;
  if p ? 'quick' then
   update public.bookings set status=p->>'quick' where id=bid;return bid;
  end if;
  if p ? 'return' then
   update public.bookings set returned=true where id=bid;return bid;
  end if;
 else
  if token is null then raise exception 'Missing booking request ID';end if;
  select id into bid from public.bookings where request_id=token;
  if found then return bid;end if;
  if paid is null or d is null or d<0 or d>paid then raise exception 'Check payments.';end if;
 end if;
 if coalesce(trim(p->>'name'),'')='' or jsonb_typeof(p->'gear') is distinct from 'object' then raise exception 'Check reservation details.';end if;
 if cid is null and bid is null then
  select id into cid from public.customers where lower(trim(full_name))=lower(trim(p->>'customer')) and lower(coalesce(email,''))=lower(coalesce(p->>'customerEmail','')) and coalesce(phone,'')=coalesce(p->>'phone','') order by created_at limit 1;
  if not found then cid:=public.save_customer(p->>'customer',p->>'customerEmail',p->>'phone');end if;
 end if;
 if cid is not null then select full_name into strict label from public.customers where id=cid;end if;
 if bid is null then
  insert into public.bookings(owner_id,reference,request_id,customer_id,customer_name,event_name,rental_date,facility,starts,ends,guests,contact,gear,total_cents,status,remarks,paid_cents,or_number)
  values(auth.uid(),'MRP-'||extract(year from now() at time zone 'Asia/Manila')||'-'||to_char(nextval('public.park_ref'),'FM00000000'),token,cid,label,p->>'name',(p->>'date')::date,p->>'facility',(p->>'start')::time,(p->>'end')::time,nullif(p->>'guests','')::integer,p->>'phone',p->'gear',(p->>'total')::integer,p->>'status',p->>'remarks',0,nullif(trim(p->>'receipt'),'')) returning id into bid;
  if d>0 then perform public.record_money(bid,d,p->>'method',p->>'receipt',gen_random_uuid(),true);end if;
  if paid>d then perform public.record_money(bid,paid-d,p->>'method',p->>'receipt',gen_random_uuid());end if;
 else
  update public.bookings set customer_id=coalesce(cid,b.customer_id),customer_name=coalesce(label,b.customer_name),
   event_name=p->>'name', rental_date=(p->>'date')::date,facility=coalesce(nullif(p->>'facility',''),b.facility),
   starts=(p->>'start')::time,ends=(p->>'end')::time,guests=nullif(p->>'guests','')::integer,
   contact=p->>'phone',gear=p->'gear',returned=case when gear=p->'gear' then returned else false end,
   total_cents=(p->>'total')::integer,status=p->>'status',remarks=p->>'remarks',or_number=nullif(trim(p->>'receipt'),'')
   where id=bid;
 end if;
 return bid;
end $$;
do $$ declare f regprocedure;begin
 foreach f in array array['public.record_money(uuid,integer,text,text,uuid,boolean)'::regprocedure,'public.save_park_booking(jsonb)'::regprocedure,'public.booking_history(uuid)'::regprocedure,'public.staff_state(uuid,boolean)'::regprocedure,'public.staff_logins()'::regprocedure] loop
 execute format('revoke execute on function %s from public,anon',f);
 execute format('grant execute on function %s to authenticated',f);
 end loop;
end $$;
-- A cached client may still use the original date-only booking form.
create or replace function public.book_with_payment(
 p_customer_id uuid,p_name text,p_email text,p_phone text,p_event text,
 p_facility text,p_date date,p_cents integer,p_status text,p_remarks text,
 p_or_number text,p_reservation integer,p_paid integer
) returns uuid language sql security invoker set search_path='' as $$
 select public.save_park_booking(jsonb_build_object('customerId',p_customer_id,'customer',p_name,'customerEmail',p_email,'phone',p_phone,'name',p_event,'facility',p_facility,'date',p_date,'total',p_cents,'status',p_status,'remarks',p_remarks,'receipt',p_or_number,'reservation',p_reservation,'paid',p_paid,'method','Unspecified','token',gen_random_uuid(),'start','00:00','end','24:00','gear','{}'::jsonb))
$$;
notify pgrst,'reload schema';
commit;
