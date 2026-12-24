-- Additive changes only. Keep old ledger entries and historical booking snapshots.
begin;
alter table public.venues add column occupancy_limit integer check(occupancy_limit>0);
grant update(occupancy_limit) on public.venues to authenticated;
alter table public.customers add column archived boolean not null default false;
revoke delete,insert on public.customers from authenticated;
grant insert(owner_id,full_name,email,phone) on public.customers to authenticated;
revoke execute on function public.delete_customer(uuid) from public,anon,authenticated;

create function public.set_customer_archive(cid uuid, hide boolean) returns void
language plpgsql security definer set search_path='' as $$
begin
 if not public.is_admin() then raise exception 'Administrator access required.';end if;
 perform pg_advisory_xact_lock(418742);
 update public.customers set archived=hide where id=cid;
 if not found then raise exception 'Customer no longer available.';end if;
end $$;
revoke execute on function public.set_customer_archive(uuid,boolean) from public,anon;
grant execute on function public.set_customer_archive(uuid,boolean) to authenticated;

create function public.check_customer() returns trigger language plpgsql security definer set search_path='' as $$
declare mail text:=lower(trim(coalesce(new.email,'')));
 tel text:=regexp_replace(coalesce(new.phone,''),'[^0-9]','','g');
begin
 perform pg_advisory_xact_lock(418742);
 new.full_name:=trim(regexp_replace(new.full_name,'[[:space:]]+',' ','g'));
 if new.full_name='' then raise exception 'Customer name required.';end if;
 if exists(select from public.customers c where c.id<>new.id
  and lower(trim(regexp_replace(c.full_name,'[[:space:]]+',' ','g')))=lower(new.full_name)
  and ((mail<>'' and lower(trim(c.email))=mail)
   or (tel<>'' and regexp_replace(c.phone,'[^0-9]','','g')=tel)
   or (mail='' and tel='' and coalesce(trim(c.email),'')='' and coalesce(trim(c.phone),'')=''))) then
  raise exception 'Matching customer found. Check current and archived customers first.';
 end if;
 return new;
end $$;
create trigger customer_match before insert or update of full_name,email,phone on public.customers
 for each row execute function public.check_customer();

create or replace function public.save_customer(p_name text,p_email text,p_phone text) returns uuid
language plpgsql security invoker set search_path='' as $$
declare cid uuid;
begin
 insert into public.customers(owner_id,full_name,email,phone)
 values(auth.uid(),trim(p_name),lower(trim(coalesce(p_email,''))),trim(coalesce(p_phone,''))) returning id into cid;
 return cid;
end $$;

-- Check the peak at each arrival, with end times excluded.
create function public.guard_park_schedule() returns trigger language plpgsql security definer set search_path='' as $$
declare venue_name text; lim integer; candidate public.bookings; changed boolean;
begin
 perform pg_advisory_xact_lock(418742);
 if tg_table_name='venues' then
  if new.single_use then return new;end if;
  venue_name:=new.name; lim:=new.occupancy_limit;
 else
  changed:=tg_op='UPDATE' and (new.rental_date,new.starts,new.ends,new.facility)
     is distinct from (old.rental_date,old.starts,old.ends,old.facility);
  if changed then new.returned:=false;end if;
  if new.status='completed' and (changed or tg_op='INSERT' or old.status is distinct from new.status)
    and new.rental_date + new.ends > timezone('Asia/Manila',clock_timestamp()) then
   raise exception 'Complete the booking after its scheduled end in Manila.';
  end if;
  if new.archived or new.status not in ('pending','confirmed') then return new;end if;
  candidate:=new; venue_name:=new.facility;
  select occupancy_limit into lim from public.venues where name=venue_name and not single_use;
 end if;
 if lim is null then return new;end if;
 if exists(
  with slots as (
   select rental_date,starts,ends,guests from public.bookings where facility=venue_name
   and status in ('pending','confirmed') and not archived and id is distinct from candidate.id
   and (candidate.id is null or (rental_date=candidate.rental_date and starts<candidate.ends and ends>candidate.starts))
   union all select candidate.rental_date,candidate.starts,candidate.ends,candidate.guests where candidate.id is not null
  )
  select from slots x where x.guests is null or
   (select sum(s.guests) from slots s where s.rental_date=x.rental_date and s.starts<=x.starts and s.ends>x.starts)>lim
 ) then raise exception 'Check combined occupancy. Enter all guest counts and stay within the shared limit.';end if;
 return new;
end $$;
create trigger guard_park_schedule before insert or update of rental_date,starts,ends,facility,status,guests,archived,returned,gear
 on public.bookings for each row execute function public.guard_park_schedule();
create trigger guard_venue_limit before update of single_use,occupancy_limit on public.venues
 for each row execute function public.guard_park_schedule();

create function public.or_key(value text) returns text language sql immutable set search_path='' as $$
 select nullif(upper(regexp_replace(value,'[[:space:]]','','g')),'')
$$;
create index park_receipt_numbers on public.receipts(public.or_key(receipt)) where amount>0;
create index park_booking_numbers on public.bookings(public.or_key(or_number));
-- One OR can fund both components of a single initial payment.
-- Only save_park_booking can submit a second component.
create function public.post_park_money(bid uuid,amount_in integer,method_in text,receipt_in text,request_in uuid,deposit boolean,second_part boolean)
returns void language plpgsql security definer set search_path='' as $$
declare b public.bookings; net bigint;
begin
 if not public.park_member() then raise exception 'Staff access required';end if;
 if amount_in<0 and not public.is_admin() then raise exception 'Refunds require an administrator';end if;
 if amount_in is null or amount_in=0 or request_in is null or method_in is null or length(receipt_in)>64 then raise exception 'Check the payment details.';end if;
 perform pg_advisory_xact_lock(418742);
 select * into strict b from public.bookings where id=bid for update;
 if exists(select from public.receipts where request_id=request_in and booking=bid) then return;end if;
 if b.archived or (b.status='cancelled' and amount_in>0) then raise exception 'Restore this reservation first.';end if;
 if amount_in>0 then
  if public.or_key(receipt_in) is null then raise exception 'Enter the cashier OR number.';end if;
  if not second_part and (
   exists(select from public.receipts where amount>0 and public.or_key(receipt)=public.or_key(receipt_in))
   or exists(select from public.bookings where id<>bid and public.or_key(or_number)=public.or_key(receipt_in))
  ) then raise exception 'Cashier OR already used. Check the receipt number.';end if;
 end if;
 net:=coalesce(b.paid_cents,0)::bigint+amount_in;
 if net<0 or net>b.total_cents then raise exception 'Payment exceeds balance or refund exceeds amount received.';end if;
 if deposit and (amount_in<0 or coalesce(b.paid_cents,0)>0 or b.reservation_cents>0) then raise exception 'Reservation payment already recorded.';end if;
 insert into public.receipts(booking,amount,kind,method,receipt,recorded,actor,facility,request_id)
 values(bid,amount_in,case when amount_in<0 then 'Refund' when deposit then 'Reservation' else 'Payment' end,method_in,nullif(trim(receipt_in),''),now(),auth.uid(),b.facility,request_in);
 update public.bookings set paid_cents=net,reservation_cents=case when deposit then amount_in else reservation_cents end,or_number=case when amount_in>0 then trim(receipt_in) else or_number end where id=bid;
end $$;


revoke all on function public.post_park_money(uuid,integer,text,text,uuid,boolean,boolean) from public,anon,authenticated;
create or replace function public.record_money(bid uuid,amount_in integer,method_in text,receipt_in text,request_in uuid,deposit boolean default false)
returns void language sql security definer set search_path='' as $$
 select public.post_park_money(bid,amount_in,method_in,receipt_in,request_in,deposit,false)
$$;

create or replace function public.save_park_booking(p jsonb) returns uuid language plpgsql security definer set search_path='' as $$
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
  if p->>'markUnpaid' = 'true' then
   if b.paid_cents is not null or b.reservation_cents <> 0 or b.status='cancelled'
      or b.total_cents=0 or exists(select from public.receipts where booking=bid)
   then raise exception 'Check the current payment history first.';end if;
   update public.bookings set paid_cents=0 where id=bid;
   return bid;
  end if;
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
  if not (p ? 'paid') or d is null or d<0 or d>coalesce(paid,0) then raise exception 'Check payments.';end if;
 end if;
 if coalesce(trim(p->>'name'),'')='' or jsonb_typeof(p->'gear') is distinct from 'object' then raise exception 'Check reservation details.';end if;
 if cid is null and bid is null then
  select id into cid from public.customers where lower(trim(full_name))=lower(trim(p->>'customer')) and lower(coalesce(email,''))=lower(coalesce(p->>'customerEmail','')) and coalesce(phone,'')=coalesce(p->>'phone','') order by created_at limit 1;
  if not found then cid:=public.save_customer(p->>'customer',p->>'customerEmail',p->>'phone');end if;
 end if;
 if cid is not null and cid is distinct from b.customer_id and exists(select from public.customers where id=cid and archived)
 then raise exception 'Restore this customer before making a new booking.';end if;
 if nullif(trim(p->>'receipt'),'') is distinct from b.or_number then
  if exists(select from public.receipts where booking=bid and amount>0) then
   raise exception 'Recorded OR numbers are read-only. Add payments from Payments.';
  end if;
  if exists(select from public.receipts where amount>0 and public.or_key(receipt)=public.or_key(p->>'receipt'))
   or exists(select from public.bookings where id is distinct from bid and public.or_key(or_number)=public.or_key(p->>'receipt'))
  then raise exception 'Cashier OR already used. Check the receipt number.';end if;
 end if;
 if cid is not null then select full_name into strict label from public.customers where id=cid;end if;
 if bid is null then
  insert into public.bookings(owner_id,reference,request_id,customer_id,customer_name,event_name,rental_date,facility,starts,ends,guests,contact,gear,total_cents,status,remarks,paid_cents,or_number)
  values(auth.uid(),'MRP-'||extract(year from now() at time zone 'Asia/Manila')||'-'||to_char(nextval('public.park_ref'),'FM00000000'),token,cid,label,p->>'name',(p->>'date')::date,p->>'facility',(p->>'start')::time,(p->>'end')::time,nullif(p->>'guests','')::integer,p->>'phone',p->'gear',(p->>'total')::integer,p->>'status',p->>'remarks',case when paid is null then null else 0 end,nullif(trim(p->>'receipt'),'')) returning id into bid;
  if d>0 then perform public.record_money(bid,d,p->>'method',p->>'receipt',gen_random_uuid(),true);end if;
  if paid>d then perform public.post_park_money(bid,paid-d,p->>'method',p->>'receipt',gen_random_uuid(),false,d>0);end if;
 else
  update public.bookings set customer_id=coalesce(cid,b.customer_id),customer_name=case when cid is distinct from b.customer_id then coalesce(label,b.customer_name) else b.customer_name end,
   event_name=p->>'name', rental_date=(p->>'date')::date,facility=coalesce(nullif(p->>'facility',''),b.facility),
   starts=(p->>'start')::time,ends=(p->>'end')::time,guests=nullif(p->>'guests','')::integer,
   contact=p->>'phone',gear=p->'gear',returned=case when gear=p->'gear' then returned else false end,
   total_cents=(p->>'total')::integer,status=p->>'status',remarks=p->>'remarks',or_number=nullif(trim(p->>'receipt'),'')
   where id=bid;
 end if;
 return bid;
end $$;
notify pgrst,'reload schema';
commit;
