-- A blank amount is distinct from a staff member confirming zero received.
-- Preserve existing records. Only record_money creates payment ledger entries.
begin;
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
 if cid is not null then select full_name into strict label from public.customers where id=cid;end if;
 if bid is null then
  insert into public.bookings(owner_id,reference,request_id,customer_id,customer_name,event_name,rental_date,facility,starts,ends,guests,contact,gear,total_cents,status,remarks,paid_cents,or_number)
  values(auth.uid(),'MRP-'||extract(year from now() at time zone 'Asia/Manila')||'-'||to_char(nextval('public.park_ref'),'FM00000000'),token,cid,label,p->>'name',(p->>'date')::date,p->>'facility',(p->>'start')::time,(p->>'end')::time,nullif(p->>'guests','')::integer,p->>'phone',p->'gear',(p->>'total')::integer,p->>'status',p->>'remarks',case when paid is null then null else 0 end,nullif(trim(p->>'receipt'),'')) returning id into bid;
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
notify pgrst,'reload schema';
commit;
