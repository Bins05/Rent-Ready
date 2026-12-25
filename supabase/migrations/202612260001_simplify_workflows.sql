-- Retire waiting requests and payment reversals. Keep existing history and audit data.
begin;
create or replace function public.save_park_booking(p jsonb) returns uuid language plpgsql security definer set search_path='' as $$
declare b public.bookings; bid uuid:=(p->>'id')::uuid; target text; old_status text; hold timestamptz;
 n int:=coalesce((p->>'occurrences')::int,1); i int; first_id uuid; sid uuid; q jsonb; who uuid;
begin
 if p ? 'queueId' then raise exception 'Refresh and use New booking.';end if;
 if p ? 'markUnpaid' then perform mrp_private.require_right('payment');
 elsif p ? 'return' then perform mrp_private.require_right('inventory');
 else perform mrp_private.require_right('booking');end if;
 if (p ? 'markUnpaid' or p ? 'return') and (bid is null or p ? 'archived' or p ? 'moveTo' or (p ? 'return' and p ? 'markUnpaid')) then raise exception 'Select one action.';end if;
 perform pg_advisory_xact_lock(418742);
 if bid is not null then
  select * into strict b from public.bookings where id=bid for update;
  old_status:=b.status;
  if p ? 'moveTo' then
   if b.archived or b.status not in ('pending','confirmed') or b.revision is distinct from (p->>'revision')::bigint
   or exists(select from mrp_private.stock_events where booking=bid and kind='Loan' and resolved is null)
   then raise exception 'Refresh or check in outstanding loans before moving.';end if;
   update public.bookings set rental_date=(p->>'moveTo')::date,arrived_at=null,
   status=case when (select approval from mrp_private.settings) and not public.is_admin() then 'pending' else status end where id=bid;
   return bid;
  end if;
  if p ? 'return' or p ? 'archived' or p ? 'markUnpaid' then
   if p ? 'return' and exists(select from mrp_private.stock_events where booking=bid and kind='Loan' and resolved is null)
    then raise exception 'Check in outstanding loans in Equipment first.';end if;
   return public.mrp_booking_core(p);
  end if;
 else
  select id into first_id from public.bookings where request_id=(p->>'token')::uuid;
  if found then return first_id;end if;
 end if;
 target:=coalesce(p->>'quick',p->>'status');
 if target='cancelled' and old_status is distinct from target and nullif(trim(p->>'reason'),'') is null then raise exception 'Enter a cancellation reason.';end if;
 if (select approval from mrp_private.settings) and not public.is_admin() and target in ('confirmed','completed')
 and not (old_status is not distinct from 'confirmed' and target='completed' and p ? 'quick')
 then raise exception 'Administrator approval is required. Submit as pending.';end if;
 if not public.is_admin() and coalesce((p->>'training')::boolean,false) then raise exception 'Administrators mark test bookings.';end if;
 if n not between 1 and 12 or (n>1 and (bid is not null or coalesce((p->>'paid')::int,0)<>0 or nullif(trim(p->>'receipt'),'') is not null))
  then raise exception 'Repeat up to 12 unpaid bookings. Record payments individually.';end if;
 if n>1 then sid:=gen_random_uuid(); end if;
 if target='pending' then
  hold:=case when p ? 'hold' then nullif(p->>'hold','')::timestamptz else b.hold_until end;
  if hold<=now() then raise exception 'Choose a future expiration.';end if;
 end if;
 if bid is not null and exists(select from mrp_private.stock_events where booking=bid and kind='Loan' and resolved is null)
 and (target in ('completed','cancelled') or (not (p ? 'quick') and
   (p->'gear' is distinct from b.gear or (p->>'date')::date<>b.rental_date or (p->>'start')::time<>b.starts or (p->>'end')::time<>b.ends or p->>'facility'<>b.facility)))
 then raise exception 'Check in outstanding equipment loans first.';end if;
 for i in 0..n-1 loop
  q:=p;
  if i>0 then
   q:=p||jsonb_build_object('token',gen_random_uuid(),'customerId',who,'date',(p->>'date')::date+i*case when p->>'interval'='daily' then 1 else 7 end);
  end if;
  bid:=public.mrp_booking_core(q);
  if i=0 then first_id:=bid;select customer_id into who from public.bookings where id=bid;end if;
  update public.bookings set
    cancellation_reason=case when target='cancelled' then coalesce(nullif(trim(p->>'reason'),''),cancellation_reason) end,
    hold_until=hold, series_id=coalesce(sid,series_id),
    training=case when b.id is null then coalesce((p->>'training')::boolean,false) else training end
  where id=bid and (hold_until is distinct from hold or sid is not null or target='cancelled'
   or cancellation_reason is not null or (b.id is null and p->>'training'='true'));
 end loop;
 return first_id;
end $$;

create or replace function public.park_action(cmd text,p jsonb) returns void language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); key_id uuid:=(p->>'id')::uuid; bid uuid:=(p->>'booking')::uuid;
 note text:=nullif(trim(p->>'note'),''); qty int:=(p->>'quantity')::int; due date:=nullif(p->>'due','')::date;
 rights text[]; bk public.bookings;
 cash bigint; refunds_out bigint; file_data bytea; mime_type text:=p->>'mime'; isboss boolean:=public.is_admin();
begin
 if not public.park_member() then raise exception 'Active staff only';end if;
 perform pg_advisory_xact_lock(418742);
 if cmd in ('access','approval','close','training') and not isboss then raise exception 'Administrator required.';end if;
 if cmd='arrive' then perform mrp_private.require_right('booking');end if;
 if cmd in ('Loan','Damage','Maintenance','resolve') then perform mrp_private.require_right('inventory');end if;
 if cmd='access' then
  if jsonb_typeof(p->'rights') is distinct from 'array' then raise exception 'Choose employee permissions.';end if;
  rights:=array(select jsonb_array_elements_text(p->'rights'));
  if not (rights <@ array['booking','payment','customer','inventory']) then raise exception 'Unknown permission'; end if;
  update public.employees set access_list=rights,valid_through=due where user_id=key_id and role='employee' and user_id<>uid;
  if not found then raise exception 'Select an employee.';end if;
 elsif cmd='approval' then update mrp_private.settings set approval=(p->>'enabled')::boolean;
 elsif cmd='arrive' then
  update public.bookings set arrived_at=now() where id=key_id and status='confirmed' and rental_date=mrp_private.today() and arrived_at is null and not archived;
  if not found then raise exception 'Check in a confirmed event on its scheduled date.';end if;
 elsif cmd='training' then
  if note is null or exists(select from public.receipts r join mrp_private.closing d on (r.recorded at time zone 'Asia/Manila')::date=d.day where r.booking=key_id)
  then raise exception 'Give a reason. Closed financial days cannot be reclassified.';end if;
  update public.bookings set training=(p->>'enabled')::boolean where id=key_id;
 elsif cmd='close' then
  if due>mrp_private.today() then raise exception 'Choose today or a previous date.';end if;
  select coalesce(sum(amount) filter(where amount>0),0),coalesce(-sum(amount) filter(where amount<0),0) into cash,refunds_out
   from public.receipts r join public.bookings b on b.id=r.booking where not b.training and (r.recorded at time zone 'Asia/Manila')::date=due;
  if (p->>'gross')::bigint is distinct from cash or (p->>'refunds')::bigint is distinct from refunds_out then raise exception 'Reconcile cashier totals before closing.';end if;
  insert into mrp_private.closing(day,gross,refunds,actor) values(due,cash,refunds_out,uid);
 elsif cmd in ('Loan','Damage','Maintenance') then
  if note is null then raise exception 'Enter a description.';end if;
  if cmd='Loan' then
   select * into strict bk from public.bookings where id=bid and not archived and not returned and status='confirmed' and rental_date=mrp_private.today();
   if qty>coalesce((bk.gear->>key_id::text)::int,0) or exists(select from mrp_private.stock_events where item=key_id and booking=bid and kind='Loan' and resolved is null)
    then raise exception 'Check the assignment or return the open loan first.';end if;
  elsif cmd='Damage' then update public.equipment set damaged=damaged+qty where id=key_id;
  elsif due is null then raise exception 'Choose a service date.';end if;
  insert into mrp_private.stock_events(item,booking,kind,quantity,note,due,actor) values(key_id,bid,cmd,qty,note,due,uid);
 elsif cmd='resolve' then
  update mrp_private.stock_events set resolved=now() where id=key_id and resolved is null returning booking into bid;
  if not found then raise exception 'This item is already closed.';end if;
  if bid is not null and not exists(select from mrp_private.stock_events where booking=bid and kind='Loan' and resolved is null)
    then update public.bookings set returned=true where id=bid;end if;
 elsif cmd='upload' then
  if bid is null and key_id is not null then raise exception 'Choose a booking.';end if;
  if key_id is not null then perform mrp_private.require_right('payment');
   if not exists(select from public.receipts where id=key_id and booking=bid) then raise exception 'Receipt does not match.';end if;
  elsif bid is not null then perform mrp_private.require_right('booking');end if;
  file_data:=decode(p->>'content','base64');
  if octet_length(file_data) not between 4 and 2097152 or not (
   (mime_type='image/png' and substring(file_data from 1 for 8)=decode('89504e470d0a1a0a','hex'))
   or (mime_type='image/jpeg' and substring(file_data from 1 for 3)=decode('ffd8ff','hex'))
   or (mime_type='application/pdf' and bid is not null and key_id is null and substring(file_data from 1 for 5)=decode('255044462d','hex')))
  then raise exception 'Use PNG/JPEG or a booking PDF up to 2 MB.';end if;
  insert into mrp_private.files(booking,receipt,portrait,filename,mime,contents,actor)
  values(bid,key_id,case when bid is null then uid end,left(p->>'filename',128),mime_type,file_data,uid)
  on conflict(portrait) do update set contents=excluded.contents,mime=excluded.mime,filename=excluded.filename,created=now();
 else raise exception 'Unknown operation.';end if;
 insert into public.activity(actor,staff,entity,action,subject,after_data)
 values(uid,(select full_name from public.employees where user_id=uid),'management',cmd,coalesce(bid,key_id)::text,p-'content');
 update public.park_signal set tick=tick+1;
end $$;

create or replace function public.park_overview() returns jsonb language plpgsql security definer stable set search_path='' as $$
declare result jsonb;
begin
 if not public.park_member() then raise exception 'Staff access required';end if;
 result:=jsonb_build_object(
 'rights',mrp_private.rights(),'approval',(select approval from mrp_private.settings),
 'stock',coalesce((select jsonb_agg(s order by created desc) from mrp_private.stock_events s),'[]'),
 'files',coalesce((select jsonb_agg(jsonb_build_object('id',id,'booking',booking,'receipt',receipt,'portrait',portrait,'filename',filename)) from mrp_private.files),'[]'),
 'closed',coalesce((select jsonb_agg(day) from mrp_private.closing),'[]'));
 return result;
end $$;
notify pgrst,'reload schema';
commit;
