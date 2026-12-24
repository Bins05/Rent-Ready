-- Isolated test database only. Fixtures and changes roll back together.
begin;
insert into auth.users(id,email,raw_app_meta_data) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','admin@test.invalid','{"mrp_staff":true}'),('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb','staff@test.invalid','{"mrp_staff":true}');
update public.employees set role='admin' where email='admin@test.invalid';
update public.profiles set role='admin' where id='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';

do $$ declare a uuid;e uuid;b uuid;i uuid;p jsonb; v bigint; begin
 select user_id into strict a from public.employees where user_id='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' and active;
 select user_id into strict e from public.employees where user_id='bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb' and active;
 set local role authenticated;
 perform set_config('request.jwt.claim.sub',e::text,true);
 insert into public.equipment(name,stock,owner_id) values('Temporary',10,e) returning id into i;
 p:=jsonb_build_object('name','Schedule check','customer','Temporary','date','2097-02-03','facility','Rizal Pavilion','start','08:00','end','10:00','guests',1,'token',gen_random_uuid(),'reservation',3000,'paid',3000,'total',10000,'status','pending','remarks','','gear',jsonb_build_object(i::text,6),'method','Cash','receipt','0003');
 b:=public.save_park_booking(p);
 if public.save_park_booking(p)<>b then raise exception 'duplicate';end if;
 p:=p||jsonb_build_object('token',gen_random_uuid());
 begin perform public.save_park_booking(p);raise exception 'collision';exception when others then if sqlerrm not like 'This facility already%' then raise;end if;end;
 begin perform public.save_park_booking(p||'{"facility":"Round Pool"}');raise exception 'stock';exception when others then if sqlerrm not like 'Not enough%' then raise;end if;end;
 perform public.save_park_booking(p||'{"start":"10:00","end":"12:00"}');
 perform public.record_money(b,7000,'GCash','0007',gen_random_uuid());
 begin perform public.record_money(b,-100,'Cash',null,gen_random_uuid());raise exception 'staff refund';exception when others then if sqlerrm not like 'Refunds require%' then raise; end if;end;
 if exists(select from public.activity) then raise exception 'audit leaked';end if;
 perform set_config('request.jwt.claim.sub',a::text,true);
 perform public.record_money(b,-9000,'Cash','R01',gen_random_uuid());
 select revision into strict v from public.bookings where id=b and paid_cents=1000;
 perform public.save_park_booking(p||jsonb_build_object('id',b,'revision',v,'date','2097-02-04'));
 insert into public.closures(starts,ends,reason) values('2097-02-05','2097-02-06','Temporary');
 begin perform public.save_park_booking(p||jsonb_build_object('date','2097-02-05','token',gen_random_uuid()));raise exception 'closure';exception when others then if sqlerrm not like 'This facility is closed%' then raise;end if;end;
 if not exists(select from public.booking_history(b)) or not exists(select from public.staff_logins()) then raise exception 'missing history';end if;
 perform public.staff_state(e,false);
 perform set_config('request.jwt.claim.sub',e::text,true);
 if public.park_member() or exists(select from public.bookings) then raise exception 'access remained';end if;
end $$;
rollback;
