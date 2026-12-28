-- Disposable database only. No external connections.
begin;
insert into auth.users(id,email,raw_app_meta_data) values
 ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','owner@example.invalid','{"mrp_staff":true}'),
 ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb','team@example.invalid','{"mrp_staff":true}');
update public.employees set role='admin' where email='owner@example.invalid';
update public.profiles set role='admin' where id='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
do $$
declare
 a uuid:='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'; e uuid:='bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
 b uuid; c uuid; i uuid; rid uuid; k uuid; q jsonb; p jsonb; r jsonb;
 retired text; d date:=mrp_private.today(); sid uuid:=gen_random_uuid(); second_sid uuid:=gen_random_uuid();
begin
 -- A second row exposes unscoped sync updates even without Supabase's safe-update check.
 insert into public.park_signal(id,tick) values(2,0);
 insert into auth.sessions(id,user_id) values(sid,a),(second_sid,e);
 perform set_config('request.jwt.claim.sub',a::text,true);
 set local role authenticated;
 if public.park_overview() ? 'departments' then raise exception 'Department list still present';end if;
 begin perform public.park_action('department','{"department":"Visitors","rights":[]}'); raise exception 'Old department command still active';
 exception when others then if sqlerrm <> 'Unknown operation.' then raise;end if;end;
 perform public.park_action('access',jsonb_build_object('id',e,'rights',array['booking'],'due',''));
 if (select access_list from public.employees where user_id=e) is distinct from array['booking']
    or exists(select from public.employees where user_id=e and valid_through is not null)
 then raise exception 'Booking-only permissions did not save';end if;
 if (select tick from public.park_signal where id=2)<>0 then raise exception 'Permission save changed an unrelated sync row';end if;
 perform public.park_action('access',jsonb_build_object('id',e,'rights','[]'::jsonb));
 perform set_config('request.jwt.claim.sub',e::text,true);
 if not public.park_member() or public.park_overview()->'rights'<>'[]' then raise exception 'view only';end if;
 begin perform public.save_customer('Example','','');raise exception 'role';
 exception when others then if sqlerrm not like 'You do not have permission%' then raise;end if;end;
 perform set_config('request.jwt.claim.sub',a::text,true);
 perform public.park_action('access',jsonb_build_object('id',e,'rights',array['booking','payment','customer','inventory']));
 perform public.park_action('approval','{"enabled":true}');
 perform set_config('request.jwt.claim.sub',e::text,true);
 c:=public.save_customer('Example','','');
 insert into public.equipment(name,stock,owner_id) values('Table',10,e) returning id into i;
 p:=jsonb_build_object('customerId',c,'name','Class','remarks','','facility','Park Pavilion','date',d,'start','08:00','end','10:00','guests',5,'token',gen_random_uuid(),'total',10000,'reservation',0,'paid',0,'status','confirmed','gear',jsonb_build_object(i::text,3),'method','Cash','occurrences',2);
 begin perform public.save_park_booking(p); raise exception 'approval';exception when others then if sqlerrm not like 'Administrator approval%' then raise;end if;end;
 b:=public.save_park_booking(p||'{"status":"pending"}');
 if (select count(*) from public.bookings where series_id is not null)<>2 then raise exception 'series';end if;
 perform set_config('request.jwt.claim.sub',a::text,true);
 select jsonb_build_object('id',id,'revision',revision,'quick','confirmed') into q from public.bookings where id=b;
 perform public.save_park_booking(q);
 perform public.park_action('arrive',jsonb_build_object('id',b));
 perform public.park_action('Loan',jsonb_build_object('id',i,'booking',b,'quantity',2,'due',d,'note','Desk'));
 select public.park_overview()->'stock'->0 into q;
 perform public.park_action('resolve',jsonb_build_object('id',q->>'id'));
 if not exists(select from public.bookings where id=b and returned and arrived_at is not null) then raise exception 'loan';end if;
 perform public.park_action('Damage',jsonb_build_object('id',i,'quantity',1,'note','Leg'));
 perform public.park_action('Maintenance',jsonb_build_object('id',i,'quantity',1,'note','Check','due',d));
 if not exists(select from public.equipment where id=i and damaged=1) then raise exception 'damage';end if;
 perform set_config('request.jwt.claim.sub',e::text,true);
 perform public.record_money(b,5000,'Cash','001',gen_random_uuid());
 select id into rid from public.receipts where booking=b;
 perform public.park_action('upload',jsonb_build_object('id',rid,'booking',b,'filename','test.jpg','mime','image/jpeg','content','/9j/2Q=='));
 k:=(public.park_overview()->'files'->0->>'id')::uuid;
 if public.park_file(k)->>'content' is distinct from '/9j/2Q==' then raise exception 'attachment';end if;
 perform set_config('request.jwt.claim.sub',a::text,true);
 foreach retired in array array['wait','remove','correction','decide'] loop
  begin
   perform public.park_action(retired,jsonb_build_object('id',rid,'note','Test'));
   raise exception 'Retired command still active';
  exception when others then if sqlerrm <> 'Unknown operation.' then raise;end if;end;
 end loop;
 begin perform public.save_park_booking(p||jsonb_build_object('queueId',gen_random_uuid()));raise exception 'stale booking';
 exception when others then if sqlerrm not like 'Refresh%' then raise;end if;end;
 if (public.park_overview()-array['rights','approval','stock','files','closed']) <> '{}'::jsonb then raise exception 'unexpected overview data';end if;
 perform public.record_money(b,-5000,'Cash','Refund 001',gen_random_uuid());
 if (select sum(amount) from public.receipts where booking=b)<>0 then raise exception 'refund';end if;
 perform public.park_action('close',jsonb_build_object('due',d,'gross',5000,'refunds',5000));
 begin perform public.record_money(b,100,'Cash','002',gen_random_uuid());raise exception 'close';exception when others then if sqlerrm not like 'The cashier day%' then raise;end if;end;
 select jsonb_build_object('id',id,'revision',revision,'moveTo',d+14) into q from public.bookings where id<>b;
 perform public.save_park_booking(q);
 perform public.park_action('access',jsonb_build_object('id',e,'rights',array['inventory'],'due',d-1));
 perform set_config('request.jwt.claim.sub',e::text,true);
 if public.park_member() then raise exception 'expiry';end if;
 perform set_config('request.jwt.claim.sub',a::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('session_id',sid,'aal','aal1')::text,true);
 perform public.park_disconnect(second_sid);
 if exists(select from public.park_sessions() ses where ses.sid=second_sid) then raise exception 'revocation';end if;
 reset role;
 if (select tick from public.park_signal where id=2)<>0 then raise exception 'Unrelated sync row changed';end if;
 insert into auth.mfa_factors(user_id,status,factor_type) values(a,'verified','totp');
 if public.park_member() then raise exception 'mfa';end if;
 perform set_config('request.jwt.claims',jsonb_build_object('session_id',sid,'aal','aal2')::text,true);
 if not public.park_member() then raise exception 'mfa2';end if;
 update public.bookings set hold_until=now()-interval '1 minute' where id<>b;
 perform mrp_private.expire_holds();
 if exists(select from public.bookings where status='pending') then raise exception 'expiry';end if;
 perform mrp_private.snapshot();
 if not exists(select from mrp_private.backups where day=d and jsonb_array_length(payload->'public.bookings')=2) then raise exception 'backup';end if;
 create temporary table restored(like public.bookings including constraints);
 insert into restored select x.* from mrp_private.backups bkp cross join lateral jsonb_populate_recordset(null::public.bookings,bkp.payload->'public.bookings')x where day=d;
 if exists(select * from public.bookings except select * from restored) then raise exception 'restore';end if;
 set local role anon;
 for n in 1..3 loop
  r:=public.park_login();
  perform public.park_login((r->>'ticket')::uuid,null,'Failed');
 end loop;
 r:=public.park_login();
 if not (r?'question') then raise exception 'missing human check';end if;
 for n in 1..3 loop r:=public.park_login((r->>'ticket')::uuid,0);end loop;
 if public.park_login()->>'blocked' is distinct from 'true' then raise exception 'throttle';end if;
end $$;
rollback;
