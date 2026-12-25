-- Keep legacy labels and snapshot data for history. Only individual grants control writes.
begin;
select pg_advisory_xact_lock(418742);
lock table public.employees in share row exclusive mode;
update public.employees e set access_list=d.allowed
 from mrp_private.departments d where e.department=d.name and e.access_list is null;
-- Stop on missing legacy grants rather than accidentally expanding anyone's permissions.
alter table public.employees alter column access_list set not null;
do $$ declare initial_rights text[]; begin
 select allowed into strict initial_rights from mrp_private.departments where name='Operations';
 execute format('alter table public.employees alter column access_list set default %L::text[]',initial_rights);
end $$;
alter table public.employees alter column department drop not null, alter column department drop default;

create or replace function mrp_private.rights() returns text[] language sql stable security definer set search_path='' as $$
 select case when public.is_admin() then '{booking,payment,customer,inventory}'::text[]
 else e.access_list end from public.employees e
 where e.user_id=auth.uid() and public.park_member()
$$;
create or replace function mrp_private.require_right(cap text) returns void language plpgsql security definer set search_path='' as $$
begin
 if not coalesce(cap=any(mrp_private.rights()),false) then raise exception 'You do not have permission for this action.';end if;
end $$;

create or replace function public.park_action(cmd text,p jsonb) returns void language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); key_id uuid:=(p->>'id')::uuid; bid uuid:=(p->>'booking')::uuid;
 note text:=nullif(trim(p->>'note'),''); qty int:=(p->>'quantity')::int; due date:=nullif(p->>'due','')::date;
 rights text[]; rc public.receipts; req mrp_private.corrections; bk public.bookings;
 cash bigint; refunds_out bigint; file_data bytea; mime_type text:=p->>'mime'; isboss boolean:=public.is_admin();
begin
 if not public.park_member() then raise exception 'Active staff only';end if;
 perform pg_advisory_xact_lock(418742);
 if cmd in ('access','approval','decide','close','training') and not isboss then raise exception 'Administrator required.';end if;
 if cmd in ('wait','remove','arrive') then perform mrp_private.require_right('booking');end if;
 if cmd in ('Loan','Damage','Maintenance','resolve') then perform mrp_private.require_right('inventory');end if;
 if cmd='access' then
  if jsonb_typeof(p->'rights') is distinct from 'array' then raise exception 'Choose employee permissions.';end if;
  rights:=array(select jsonb_array_elements_text(p->'rights'));
  if not (rights <@ array['booking','payment','customer','inventory']) then raise exception 'Unknown permission'; end if;
  update public.employees set access_list=rights,valid_through=due where user_id=key_id and role='employee' and user_id<>uid;
  if not found then raise exception 'Select an employee.';end if;
 elsif cmd='approval' then update mrp_private.settings set approval=(p->>'enabled')::boolean;
 elsif cmd='wait' then
  if not exists(select from public.customers where id=key_id and not archived) or note is null then raise exception 'Select a customer and enter the event.';end if;
  insert into mrp_private.queue(customer,facility,day,starts,ends,title,guests) values(key_id,p->>'facility',due,(p->>'start')::time,(p->>'end')::time,note,qty);
 elsif cmd='remove' then delete from mrp_private.queue where id=key_id;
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
 elsif cmd='correction' then
  perform mrp_private.require_right('payment');
  if note is null or not exists(select from public.receipts where id=key_id and amount>0) then raise exception 'Select a receipt and explain the reversal.';end if;
  insert into mrp_private.corrections(receipt,reason,actor) values(key_id,note,uid);
 elsif cmd='decide' then
  select * into strict req from mrp_private.corrections where id=key_id and decision is null for update;
  if p->>'decision'='Approved' then
   if req.actor=uid then raise exception 'A different administrator must approve.';end if;
   select * into strict rc from public.receipts where id=req.receipt;
   perform public.record_money(rc.booking,-rc.amount,coalesce(rc.method,'Unspecified'),'Correction '||req.id,req.id,false);
  elsif p->>'decision' is distinct from 'Rejected' then raise exception 'Choose approve or reject.';end if;
  update mrp_private.corrections set decision=p->>'decision',reviewer=uid,reviewed=now() where id=req.id;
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
 'queue',coalesce((select jsonb_agg(q order by created) from mrp_private.queue q),'[]'),
 'stock',coalesce((select jsonb_agg(s order by created desc) from mrp_private.stock_events s),'[]'),
 'files',coalesce((select jsonb_agg(jsonb_build_object('id',id,'booking',booking,'receipt',receipt,'portrait',portrait,'filename',filename)) from mrp_private.files),'[]'),
 'closed',coalesce((select jsonb_agg(day) from mrp_private.closing),'[]'),
 'reviews',coalesce((select jsonb_agg(q order by created desc) from mrp_private.corrections q where public.is_admin() or actor=auth.uid()),'[]'));
 if public.is_admin() then
 result:=result||jsonb_build_object(
 'attempts',coalesce((select jsonb_agg(t) from (select started,a.result from mrp_private.attempts a where a.result in ('Failed','Success','Incorrect') order by started desc limit 50)t),'[]'),
 'backup',(select max(checked) from mrp_private.backups),
 'tasks',coalesce((select jsonb_agg(t) from (select actor,action,count(*) n from public.activity where at_time>=date_trunc('month',now() at time zone 'Asia/Manila') at time zone 'Asia/Manila' group by actor,action)t),'[]'));
 end if;
 return result;
end $$;
notify pgrst,'reload schema';
commit;
