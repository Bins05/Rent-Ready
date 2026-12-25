-- Park management. Preserve the existing bookings, ledger and staff grants.
begin;
create schema mrp_private;
revoke all on schema mrp_private from public,anon,authenticated;
alter table public.employees
 add column department text not null default 'Operations',
 add column access_list text[],
 add column valid_through date;
alter table public.bookings
 add column hold_until timestamptz,
 add column cancellation_reason text,
 add column training boolean not null default false,
 add column arrived_at timestamptz,
 add column series_id uuid;
create table mrp_private.settings(id boolean primary key default true check(id),approval boolean not null default false);
insert into mrp_private.settings default values;
create table mrp_private.departments(name text primary key, allowed text[] not null);
insert into mrp_private.departments values
 ('Operations','{booking,payment,customer,inventory}'),('Reservations','{booking,customer}'),
 ('Cashier','{payment}'),('Equipment','{inventory}'),('Observer','{}');
create table mrp_private.revocations(sid uuid primary key,at_time timestamptz default now());
create function mrp_private.today() returns date language sql stable as $$
 select (now() at time zone 'Asia/Manila')::date
$$;
create function mrp_private.claims() returns jsonb language sql stable as $$
 select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb
$$;
create or replace function public.park_member() returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from public.employees where user_id=auth.uid() and active
   and (valid_through is null or valid_through>=mrp_private.today()))
 and (current_setting('request.jwt.claims',true) is null or
   exists(select from auth.sessions s where s.user_id=auth.uid()
    and s.id=(mrp_private.claims()->>'session_id')::uuid
    and not exists(select from mrp_private.revocations where sid=s.id)))
 and (coalesce(mrp_private.claims()->>'aal','')='aal2' or not exists(
 select from auth.mfa_factors f where f.user_id=auth.uid() and f.status='verified' and factor_type='totp'))
$$;
create function mrp_private.rights() returns text[] language sql stable security definer set search_path='' as $$
 select case when public.is_admin() then '{booking,payment,customer,inventory}'::text[]
 else coalesce(e.access_list,d.allowed) end from public.employees e join mrp_private.departments d on e.department=d.name
 where e.user_id=auth.uid() and public.park_member()
$$;
create function mrp_private.require_right(cap text) returns void language plpgsql security definer set search_path='' as $$
begin
 if not coalesce(cap=any(mrp_private.rights()),false) then raise exception 'Your department does not have permission for this action.';end if;
end $$;
create function mrp_private.guard_edit() returns trigger language plpgsql security definer set search_path='' as $$
begin
 perform mrp_private.require_right(case tg_table_name when 'customers' then 'customer' else 'inventory' end);
 if tg_op='DELETE' then return old;end if;
 return new;
end $$;
create trigger mrp_customer_access before insert or update on public.customers for each row execute function mrp_private.guard_edit();
create trigger mrp_item_access before insert or update or delete on public.equipment for each row execute function mrp_private.guard_edit();

-- A session block immediately removes access to park data, even before JWT expiry.
create function public.park_sessions() returns table(sid uuid,staff text,started timestamptz,device text,mine boolean,second_factor boolean)
language sql stable security definer set search_path='' as $$
 select s.id,e.full_name,s.created_at,left(s.user_agent,120),
 s.id=(mrp_private.claims()->>'session_id')::uuid,s.aal::text='aal2'
 from auth.sessions s join public.employees e on e.user_id=s.user_id
 where public.park_member() and (public.is_admin() or s.user_id=auth.uid())
 and not exists(select from mrp_private.revocations where sid=s.id)
 and (s.not_after is null or s.not_after>now()) order by s.created_at desc
$$;
create function public.park_disconnect(target uuid) returns void language plpgsql security definer set search_path='' as $$
begin
 if not exists(select from public.park_sessions() where sid=target and not mine)
 then raise exception 'Choose a different session';end if;
 insert into mrp_private.revocations(sid) values(target) on conflict do nothing;
 update public.park_signal set tick=tick+1;
end $$;

-- Short-lived application sign-in tickets. Never store email addresses, credentials or tokens here.
create table mrp_private.attempts(id uuid primary key default gen_random_uuid(),source text not null,
 started timestamptz default clock_timestamp(), result text not null default 'Started', challenge integer, answer_by timestamptz);
create index mrp_attempts_time on mrp_private.attempts(source,started);
create function public.park_login(ticket uuid default null, response integer default null, outcome text default null)
 returns jsonb language plpgsql security definer set search_path='' as $$
declare h jsonb:=coalesce(nullif(current_setting('request.headers',true),''),'{}')::jsonb;
 origin text; tries int; x int; y int; t uuid;
begin
 origin:=coalesce(nullif(h->>'cf-connecting-ip',''),nullif(split_part(h->>'x-forwarded-for',',',1),''),'local');
 perform pg_advisory_xact_lock(hashtextextended(origin,128));
 if outcome is not null then
  if outcome='Success' and auth.uid() is null then raise exception 'Sign in first';end if;
  update mrp_private.attempts set result=outcome where id=ticket and source=origin and result='Started'
   and outcome in ('Failed','Success') and started>now()-interval '3 minutes';
  return '{}'::jsonb;
 end if;
 select count(*) into tries from mrp_private.attempts where source=origin and started>now()-interval '10 minutes'
 and result in ('Started','Failed','Incorrect');
 if tries>=6 then return jsonb_build_object('blocked',true);end if;
 if tries>=3 then
  if ticket is not null then
   update mrp_private.attempts set result=case when response=challenge then 'Started' else 'Incorrect' end,challenge=null
    where id=ticket and result='Challenge' and source=origin and answer_by>now() and challenge is not null
    returning case when result='Started' then id end into t;
   if t is not null then return jsonb_build_object('ticket',t);end if;
  end if;
  x:=floor(random()*7)::int+2;y:=floor(random()*7)::int+2;
  delete from mrp_private.attempts where source=origin and result='Challenge';
  insert into mrp_private.attempts(source,result,challenge,answer_by) values(origin,'Challenge',x+y,now()+interval '2 minutes') returning id into t;
  return jsonb_build_object('question',format('%s + %s',x,y),'ticket',t);
 end if;
 insert into mrp_private.attempts(source) values(origin) returning id into t;
 return jsonb_build_object('ticket',t);
end $$;
revoke all on function public.park_login(uuid,integer,text) from public;
grant execute on function public.park_login(uuid,integer,text) to anon,authenticated;

create table mrp_private.queue(id uuid primary key default gen_random_uuid(),customer uuid references public.customers,
 facility text references public.venues, day date not null, starts time not null, ends time not null, title text not null,guests int not null check(guests>0),created timestamptz default now(),check(starts<ends));
create table mrp_private.files(id uuid primary key default gen_random_uuid(),booking uuid references public.bookings,
 receipt uuid references public.receipts,portrait uuid references public.employees(user_id),filename text not null,mime text not null,
 contents bytea not null,actor uuid not null,created timestamptz default now());
create unique index mrp_portrait on mrp_private.files(portrait);
create table mrp_private.closing(day date primary key, gross bigint not null,refunds bigint not null,actor uuid not null, created timestamptz default now());
create table mrp_private.corrections(id uuid primary key default gen_random_uuid(),receipt uuid not null references public.receipts,
 reason text not null, actor uuid not null,created timestamptz default now(),decision text,reviewer uuid,reviewed timestamptz);
create unique index mrp_correction_once on mrp_private.corrections(receipt) where decision is distinct from 'Rejected';
create table mrp_private.stock_events(id uuid primary key default gen_random_uuid(),item uuid references public.equipment,
 booking uuid references public.bookings,kind text not null,quantity int not null check(quantity>0),note text not null,
 due date,actor uuid not null,created timestamptz default now(),resolved timestamptz);
create table mrp_private.backups(day date primary key, payload jsonb not null, checked timestamptz);
create function mrp_private.guard_payment() returns trigger language plpgsql security definer set search_path='' as $$
begin
 perform mrp_private.require_right('payment');
 perform pg_advisory_xact_lock(418742);
 if exists(select from mrp_private.closing where day=mrp_private.today()) then raise exception 'The cashier day is closed. Record this on the next open day.'; end if;
 return new;
end $$;
create trigger mrp_check_ledger before insert on public.receipts for each row execute function mrp_private.guard_payment();

-- Preserve the existing validated transaction as a private implementation.
alter function public.save_park_booking(jsonb) rename to mrp_booking_core;
revoke execute on function public.mrp_booking_core(jsonb) from public,anon,authenticated;
create function public.save_park_booking(p jsonb) returns uuid language plpgsql security definer set search_path='' as $$
declare b public.bookings; bid uuid:=(p->>'id')::uuid; target text; old_status text; hold timestamptz;
 n int:=coalesce((p->>'occurrences')::int,1); i int; first_id uuid; sid uuid; q jsonb; who uuid;
begin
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
 if p ? 'queueId' then delete from mrp_private.queue where id=(p->>'queueId')::uuid and customer=who;
 if not found then raise exception 'Waitlist entry changed. Refresh and try again.';end if;end if;
 return first_id;
end $$;
revoke execute on function public.save_park_booking(jsonb) from public,anon;
grant execute on function public.save_park_booking(jsonb) to authenticated;


create function public.park_action(cmd text,p jsonb) returns void language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); key_id uuid:=(p->>'id')::uuid; bid uuid:=(p->>'booking')::uuid;
 note text:=nullif(trim(p->>'note'),''); qty int:=(p->>'quantity')::int; due date:=nullif(p->>'due','')::date;
 department_name text:=p->>'department'; rights text[]; rc public.receipts; req mrp_private.corrections; bk public.bookings;
 cash bigint; refunds_out bigint; file_data bytea; mime_type text:=p->>'mime'; isboss boolean:=public.is_admin();
begin
 if not public.park_member() then raise exception 'Active staff only';end if;
 perform pg_advisory_xact_lock(418742);
 if cmd in ('access','department','approval','decide','close','training') and not isboss then raise exception 'Administrator required.';end if;
 if cmd in ('wait','remove','arrive') then perform mrp_private.require_right('booking');end if;
 if cmd in ('Loan','Damage','Maintenance','resolve') then perform mrp_private.require_right('inventory');end if;
 if cmd in ('access','department') then
  if p ? 'rights' then
   rights:=array(select jsonb_array_elements_text(p->'rights'));
   if not (rights <@ array['booking','payment','customer','inventory']) then raise exception 'Unknown permission'; end if;
  end if;
  if cmd='access' then
   if not exists(select from mrp_private.departments where name=department_name) then raise exception 'Choose a department';end if;
   update public.employees set access_list=rights,valid_through=due,department=department_name where user_id=key_id and role='employee' and user_id<>uid;
   if not found then raise exception 'Select an employee.';end if;
  else
   if length(trim(department_name)) not between 1 and 50 then raise exception 'Name the department';end if;
   insert into mrp_private.departments values(trim(department_name),rights)
    on conflict(name) do update set allowed=excluded.allowed;
  end if;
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

create function public.park_file(fid uuid) returns jsonb language sql security definer stable set search_path='' as $$
 select jsonb_build_object('mime',mime,'filename',filename,'content',encode(contents,'base64'))
 from mrp_private.files where id=fid and public.park_member()
$$;
create function public.park_overview() returns jsonb language plpgsql security definer stable set search_path='' as $$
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
 'departments',(select jsonb_agg(d order by name) from mrp_private.departments d),
 'attempts',coalesce((select jsonb_agg(t) from (select started,a.result from mrp_private.attempts a where a.result in ('Failed','Success','Incorrect') order by started desc limit 50)t),'[]'),
 'backup',(select max(checked) from mrp_private.backups),
 'tasks',coalesce((select jsonb_agg(t) from (select actor,action,count(*) n from public.activity where at_time>=date_trunc('month',now() at time zone 'Asia/Manila') at time zone 'Asia/Manila' group by actor,action)t),'[]'));
 end if;
 return result;
end $$;
do $$ declare f regprocedure; begin
 foreach f in array array['public.park_overview()'::regprocedure,'public.park_file(uuid)'::regprocedure,
 'public.park_action(text,jsonb)'::regprocedure,'public.park_disconnect(uuid)'::regprocedure,'public.park_sessions()'::regprocedure] loop
 execute format('revoke all on function %s from public,anon',f);
 execute format('grant execute on function %s to authenticated',f);
 end loop;
end $$;
-- Expire only opted-in, unpaid holds. Leave paid reservations for manual review.
create function mrp_private.expire_holds() returns void language plpgsql security definer set search_path='' as $$
begin
 perform pg_advisory_xact_lock(418742);
 update public.bookings set status='cancelled',cancellation_reason='Unpaid hold expired',hold_until=null
 where not archived and status='pending' and coalesce(paid_cents,0)=0 and hold_until<=now();
end $$;


-- Seven daily data snapshots. Rehydrate rows in isolation before publishing a snapshot.
-- Uploaded files are copied once per version, independent of the daily metadata.
create table mrp_private.file_backup(id uuid,created timestamptz,contents bytea,primary key(id,created));
create function mrp_private.snapshot() returns void language plpgsql security definer set search_path='' as $$
declare table_name text; bundle jsonb:='{}'; part jsonb; checked_rows bigint;
begin
 perform pg_advisory_xact_lock(418742);
 foreach table_name in array array['public.bookings','public.receipts','public.equipment','public.customers','public.venues',
  'public.closures','public.profiles','public.employees','public.activity','mrp_private.departments','mrp_private.queue',
  'mrp_private.stock_events','mrp_private.settings','mrp_private.closing','mrp_private.corrections'] loop
  execute format('select coalesce(jsonb_agg(t),''[]'') from %s t',table_name::regclass) into part;
  execute format('select count(*) from jsonb_populate_recordset(null::%s,$1) t',table_name::regclass) into checked_rows using part;
  if checked_rows<>jsonb_array_length(part) then raise exception 'Snapshot readback failed';end if;
  bundle:=bundle||jsonb_build_object(table_name,part);
 end loop;
 insert into mrp_private.file_backup select id,created,contents from mrp_private.files on conflict do nothing;
 bundle:=bundle||jsonb_build_object('files',coalesce((select jsonb_agg(to_jsonb(f)-'contents') from mrp_private.files f),'[]'));
 insert into mrp_private.backups values(mrp_private.today(),bundle,now())
 on conflict(day) do update set payload=excluded.payload,checked=now();
 delete from mrp_private.backups where day<mrp_private.today()-6;
 delete from mrp_private.file_backup f where not exists(select from mrp_private.backups b,
 jsonb_array_elements(b.payload->'files') x where (x->>'id')::uuid=f.id and (x->>'created')::timestamptz=f.created);
 delete from mrp_private.attempts where started<now()-interval '30 days';
 delete from mrp_private.revocations r where not exists(select from auth.sessions where id=r.sid);
end $$;
revoke all on all functions in schema mrp_private from public,anon,authenticated;
revoke all on all tables in schema mrp_private from public,anon,authenticated;
do $$ begin
 if exists(select from pg_available_extensions where name='pg_cron') then
  create extension if not exists pg_cron;
  perform cron.schedule('mrp-hold-expiry','* * * * *','select mrp_private.expire_holds()');
  perform cron.schedule('mrp-daily-restore-check','0 18 * * *','select mrp_private.snapshot()');
 end if;
end $$;
do $$ declare t regclass; begin
 for t in select oid::regclass from pg_class where relnamespace='mrp_private'::regnamespace and relkind='r' loop
  execute format('alter table %s enable row level security',t);
 end loop;
end $$;
select mrp_private.snapshot();
notify pgrst,'reload schema';
commit;
