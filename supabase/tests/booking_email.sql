-- Disposable database only. No live sender or external calls.
begin;
insert into auth.users(id,email,raw_app_meta_data) values
 ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','admin@test.invalid','{"mrp_staff":true}'),
 ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb','employee@test.invalid','{"mrp_staff":true}');
update public.employees set role='admin' where email='admin@test.invalid';
update public.profiles set role='admin' where id='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
do $$
declare
 a text:='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
 e text:='bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
 sender text:='fictional.sender@gmail.com';
 destination text:='guest@example.invalid';
 code text; secret text; b uuid; p jsonb; job jsonb; old_ticket uuid; prior uuid;
begin
 insert into auth.sessions(id,user_id) values(a::uuid,a::uuid),(e::uuid,e::uuid);
 set local role authenticated;
 perform set_config('request.jwt.claim.sub',e,true);
 perform set_config('request.jwt.claims',jsonb_build_object('session_id',e)::text,true);
 begin
   perform public.booking_sender('prepare',sender);
   raise exception 'employee configured sender';
 exception when others then if sqlerrm <> 'Admin access required' then raise; end if;end;
 perform set_config('request.jwt.claim.sub',a,true);
 perform set_config('request.jwt.claims',jsonb_build_object('session_id',a)::text,true);
 p:=jsonb_build_object('customer','Guest','customerEmail',destination,'name','Visit',
   'date','2097-01-10','facility','Round Pool','start','10:00','end','11:00','guests',30,
   'status','confirmed','remarks','Private staff note','gear','{}'::jsonb,'paid',0,'reservation',0,'total',100000,'method','Cash');
 prior:=public.save_park_booking(p||jsonb_build_object('token',gen_random_uuid()));
 code:=public.booking_sender('prepare',sender)->>'code';
 set local role anon;
 begin
   perform public.deliver_booking_email('pair',code,'wrong@gmail.com');
   raise exception 'wrong account accepted';
 exception when others then if sqlerrm not like 'Check Gmail%' then raise;end if;end;
 secret:=public.deliver_booking_email('pair',code,sender)->>'key';
 begin
   perform public.deliver_booking_email('pair',code,sender);
   raise exception 'setup reused';
 exception when others then if sqlerrm not like 'Check Gmail%' then raise;end if;end;
 if public.deliver_booking_email('next',secret,sender)<>'{}'::jsonb then raise exception 'backfill'; end if;
 set local role authenticated;
 perform public.save_park_booking(p||jsonb_build_object('date','2097-01-11','training',true,'token',gen_random_uuid()));
 perform public.save_park_booking(p||jsonb_build_object('date','2097-01-12','customer','Walk In','customerEmail','','token',gen_random_uuid()));
 p:=p||jsonb_build_object('date','2097-01-13','token',gen_random_uuid(),'reservation',20000,'paid',30000,'receipt','0042');
 b:=public.save_park_booking(p);
 perform public.save_park_booking(p);
 if public.booking_sender()->>'queued' is distinct from '1' then raise exception 'queue count';end if;
 set local role anon;
 job:=public.deliver_booking_email('next',secret,sender);
 if job->>'reason' is distinct from 'Booking confirmed' or job->>'to' is distinct from destination
 or job->>'paid' is distinct from '30000' or job::text like '%Private staff note%' or job::text not like '%0042%'
 then raise exception 'incorrect slip';end if;
 old_ticket:=(job->>'ticket')::uuid;
 if public.deliver_booking_email('next',secret,sender)<>'{}'::jsonb then raise exception 'double claim';end if;
 set local role authenticated;
 perform public.save_park_booking(jsonb_build_object('id',b,'moveTo','2097-01-14','revision',(select revision from public.bookings where id=b)));
 set local role anon;
 perform public.deliver_booking_email('sent',secret,sender,old_ticket);
 job:=public.deliver_booking_email('next',secret,sender);
 if job->>'reason' is distinct from 'Booking rescheduled' or job->>'date' is distinct from '2097-01-14' then raise exception 'reschedule';end if;
 perform public.deliver_booking_email('sent',secret,sender,(job->>'ticket')::uuid);
 set local role authenticated;
 if public.booking_email(b)->>'state' is distinct from 'Sent' then raise exception 'missing ack';end if;
 perform public.booking_email(prior,true,destination);
 update public.customers set email='changed@example.invalid' where email=destination;
 set local role anon;
 if public.deliver_booking_email('next',secret,sender)<>'{}'::jsonb then raise exception 'sent to changed address';end if;
 set local role authenticated;
 perform public.booking_sender('disconnect');
 set local role anon;
 begin
   perform public.deliver_booking_email('next',secret,sender);
   raise exception 'revoked worker still active';
 exception when others then if sqlerrm <> 'Sender disconnected' then raise;end if;end;
end $$;
rollback;
