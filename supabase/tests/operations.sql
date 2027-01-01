-- Isolated test database only. Fixtures and changes roll back together.
begin;
insert into auth.users(id,email,raw_app_meta_data) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','admin@test.invalid','{"mrp_staff":true}'),('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb','staff@test.invalid','{"mrp_staff":true}');
update public.employees set role='admin' where email='admin@test.invalid';
update public.profiles set role='admin' where id='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';

do $$ declare a uuid;e uuid;b uuid;i uuid;p jsonb; v bigint; c uuid; other uuid; q jsonb; begin
 select user_id into strict a from public.employees where user_id='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' and active;
 select user_id into strict e from public.employees where user_id='bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb' and active;
 set local role authenticated;
 perform set_config('request.jwt.claim.sub',e::text,true);
 -- Ordinary punctuation must round-trip as data in parameterized operations.
 c:=public.save_customer('O''Connor & Sons','office@example.invalid','');
 if not exists(select from public.customers where id=c and full_name='O''Connor & Sons')
 then raise exception 'Customer name did not round-trip';end if;
 begin
  perform public.set_employee_role((select id from public.employees where user_id=e),'admin');
  raise exception 'Staff role change must require an administrator';
 exception when others then if sqlerrm not like 'Admin access required%' then raise;end if;end;
 insert into public.equipment(name,stock,owner_id) values('Temporary',10,e) returning id into i;
 p:=jsonb_build_object('name','Teachers'' Day & Family Picnic','customer','Temporary','date','2097-02-03','facility','Park Pavilion','start','08:00','end','10:00','guests',1,'token',gen_random_uuid(),'reservation',3000,'paid',3000,'total',10000,'status','pending','remarks','Table labels <A> & "B"','gear',jsonb_build_object(i::text,6),'method','Cash','receipt','0003');
 b:=public.save_park_booking(p);
 if not exists(select from public.bookings where id=b and event_name=p->>'name' and remarks=p->>'remarks')
 then raise exception 'Reservation text did not round-trip';end if;
 if public.save_park_booking(p)<>b then raise exception 'duplicate';end if;
 p:=p||jsonb_build_object('token',gen_random_uuid(),'receipt','0005');
 begin perform public.save_park_booking(p);raise exception 'collision';exception when others then if sqlerrm not like 'This facility already%' then raise;end if;end;
 begin perform public.save_park_booking(p||'{"facility":"Round Pool"}');raise exception 'stock';exception when others then if sqlerrm not like 'Not enough%' then raise;end if;end;
 perform public.save_park_booking(p||'{"start":"10:00","end":"12:00","receipt":"0004"}');
 begin perform public.record_money(b,100,'Cash',' 000 4 ',gen_random_uuid());raise exception 'duplicate receipt';exception when others then if sqlerrm not like 'Cashier OR already%' then raise;end if;end;
 begin perform public.record_money(b,100,'Cash',' ',gen_random_uuid());raise exception 'missing receipt';exception when others then if sqlerrm not like 'Enter the cashier%' then raise;end if;end;
 select customer_id,revision into strict c,v from public.bookings where id=b;
 begin perform public.set_customer_archive(c,true);raise exception 'staff archive';exception when insufficient_privilege then null;when others then if sqlerrm not like 'Administrator%' then raise;end if;end;
 begin perform public.save_park_booking(jsonb_build_object('id',b,'revision',v,'quick','completed'));raise exception 'completed early';exception when others then if sqlerrm not like 'Complete the booking%' then raise;end if;end;
 perform public.save_park_booking(jsonb_build_object('id',b,'revision',v,'return',true));
 select revision into strict v from public.bookings where id=b and returned;
 begin perform public.save_park_booking(p||jsonb_build_object('id',b,'revision',v,'receipt','0003','facility','Round Pool','start','10:00','end','11:00'));raise exception 'reschedule over stock';exception when others then if sqlerrm not like 'Not enough%' then raise;end if;end;
 perform public.record_money(b,7000,'GCash','0007',gen_random_uuid());
 begin perform public.record_money(b,-100,'Cash',null,gen_random_uuid());raise exception 'staff refund';exception when others then if sqlerrm not like 'Refunds require%' then raise; end if;end;
 if exists(select from public.activity) then raise exception 'audit leaked';end if;
 perform set_config('request.jwt.claim.sub',a::text,true);
 perform public.record_money(b,-9000,'Cash','R01',gen_random_uuid());
 select revision into strict v from public.bookings where id=b and paid_cents=1000 and or_number='0007';
 perform public.save_park_booking(p||jsonb_build_object('id',b,'revision',v,'date','2097-02-04','receipt','0007'));
 if (select returned from public.bookings where id=b) then raise exception 'stock not reserved again';end if;
 update public.venues set single_use=false,occupancy_limit=10 where name='Round Pool';
 q:=p||'{"facility":"Round Pool","guests":6,"gear":{},"receipt":"D1","paid":4000}';
 other:=public.save_park_booking(q||jsonb_build_object('token',gen_random_uuid()));
 if (select sum(amount) from public.receipts where booking=other)<>4000 then raise exception 'initial split';end if;
 q:=q||'{"receipt":"","paid":0,"reservation":0}';
 perform public.save_park_booking(q||jsonb_build_object('start','10:00','end','12:00','token',gen_random_uuid()));
 q:=q||jsonb_build_object('start','09:00','end','11:00','token',gen_random_uuid());
 begin perform public.save_park_booking(q);raise exception 'over peak';exception when others then if sqlerrm not like 'Check combined%' then raise;end if;end;
 perform public.save_park_booking(q||'{"guests":4}');
 begin update public.venues set occupancy_limit=9 where name='Round Pool';raise exception 'lower than peak';exception when others then if sqlerrm not like 'Check combined%' then raise;end if;end;
 insert into public.closures(starts,ends,reason) values('2097-02-05','2097-02-06','Temporary');
 begin perform public.save_park_booking(p||jsonb_build_object('date','2097-02-05','token',gen_random_uuid()));raise exception 'closure';exception when others then if sqlerrm not like 'This facility is closed%' then raise;end if;end;
 if not exists(select from public.booking_history(b)) or not exists(select from public.staff_logins()) then raise exception 'missing history';end if;
 -- Completing a booking or typing an OR number never creates a receipt.
 p:=p||jsonb_build_object('date','2020-02-02','status','completed','paid',null,'reservation',0,'receipt','000031-A','token',gen_random_uuid());
 b:=public.save_park_booking(p);
 select revision into strict v from public.bookings
  where id=b and paid_cents is null and or_number='000031-A' and status='completed';
 perform public.save_park_booking(jsonb_build_object('id',b,'revision',v,'markUnpaid',true));
 if not exists(select from public.bookings where id=b and paid_cents=0)
    or exists(select from public.receipts where booking=b) then raise exception 'zero created a receipt';end if;
 perform public.record_money(b,4000,'Cash','000031-A',gen_random_uuid(),true);
 perform public.record_money(b,6000,'Cash','000032-B',gen_random_uuid());
 select revision into strict v from public.bookings where id=b and paid_cents=10000 and status='completed';
 if (select count(*) from public.receipts where booking=b and receipt in ('000031-A','000032-B'))<>2
 then raise exception 'missing cashier OR';end if;
 begin
  perform public.save_park_booking(jsonb_build_object('id',b,'revision',v,'markUnpaid',true));
  raise exception 'paid booking reset';
 exception when others then if sqlerrm not like 'Check the current payment%' then raise;end if;end;
 begin
  perform public.save_park_booking(p||jsonb_build_object('reservation',10,'token',gen_random_uuid()));
  raise exception 'deposit without paid amount';
 exception when others then if sqlerrm not like 'Check payments%' then raise;end if;end;
 -- Archiving the directory entry must not delete the paid reservation or its ledger.
 perform public.save_park_booking(jsonb_build_object('id',b,'revision',v,'archived',true));
 update public.customers set phone='123-456' where id=c;
 begin perform public.save_customer(' temporary ','','123456');raise exception 'duplicate customer';exception when others then if sqlerrm not like 'Matching customer%' then raise;end if;end;
 perform public.set_customer_archive(c,true);
 if not exists(select from public.customers where id=c and archived) then raise exception 'missing archived contact';end if;
 begin delete from public.customers where id=c;raise exception 'hard delete';exception when insufficient_privilege then null;end;
 perform public.set_customer_archive(c,false);
 if not exists(select from public.bookings where id=b and archived and customer_id=c and paid_cents=10000)
    or (select sum(amount) from public.receipts where booking=b) is distinct from 10000
 then raise exception 'archived customer changed booking or receipt history';end if;
 perform public.staff_state(e,false);
 perform set_config('request.jwt.claim.sub',e::text,true);
 if public.park_member() or exists(select from public.bookings) then raise exception 'access remained';end if;
end $$;

-- A manual closure is shared, admin-controlled and enforced on both inserts and moves.
do $$
declare
  closure_id uuid;
  booking_id uuid;
  rev bigint;
  payload jsonb := jsonb_build_object('remarks','','name','Pool session','customer','Calendar test',
    'facility','Round Pool','date','2097-03-11','start','09:00','end','10:00','guests',1,
    'token',gen_random_uuid(),'status','pending','gear','{}'::jsonb,'total',10000,'reservation',0,'paid',0,'method','Cash','receipt','');
begin
  perform set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',true);
  insert into public.closures(facility,starts,ends,reason)
    values('Round Pool','2097-03-10','2097-03-11','Maintenance') returning id into closure_id;
  perform public.staff_state('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',true);
  perform set_config('request.jwt.claim.sub','bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',true);
  if not exists(select from public.closures where id=closure_id) then raise exception 'Missing shared closure';end if;
  delete from public.closures where id=closure_id;
  if found then raise exception 'Employee removed a closure';end if;
  begin
    insert into public.closures(starts,ends,reason) values('2097-03-15','2097-03-15','Test');
    raise exception 'Employee created a closure';
  exception when insufficient_privilege then null;end;
  begin
    perform public.save_park_booking(payload);
    raise exception 'Booking allowed on final closed day';
  exception when others then if sqlerrm not like 'This facility is closed%' then raise;end if;end;
  perform public.save_park_booking(payload||jsonb_build_object('facility','Park Pavilion','token',gen_random_uuid()));
  booking_id:=public.save_park_booking(payload||jsonb_build_object('date','2097-03-12','token',gen_random_uuid()));
  select revision into strict rev from public.bookings where id=booking_id;
  begin
    perform public.save_park_booking(jsonb_build_object('id',booking_id,'revision',rev,'moveTo','2097-03-10'));
    raise exception 'Move allowed on first closed day';
  exception when others then if sqlerrm not like 'This facility is closed%' then raise;end if;end;
  perform set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',true);
  begin
    insert into public.closures(starts,ends,reason) values('2097-03-12','2097-03-12','Test');
    raise exception 'Park closed over active booking';
  exception when others then if sqlerrm not like 'Reschedule or cancel%' then raise;end if;end;
  delete from public.closures where id=closure_id;
  perform public.save_park_booking(payload);
end $$;
rollback;
