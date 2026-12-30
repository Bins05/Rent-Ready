-- Opt-in only. No backfill, sender credentials or external calls during a booking transaction.
begin;
create table mrp_private.mail_sender(
  singleton boolean primary key default true check(singleton),
  address text, setup_hash bytea, expires timestamptz, worker_hash bytea, last_check timestamptz
);
insert into mrp_private.mail_sender default values;
create table mrp_private.booking_mail(
  booking uuid primary key references public.bookings(id) on delete cascade,
  recipient_hash bytea not null, reason text not null, state text not null,
  attempts int not null default 0, ticket uuid unique,
  changed timestamptz not null default now(), available timestamptz not null default now()
);
alter table mrp_private.mail_sender enable row level security;
alter table mrp_private.booking_mail enable row level security;
revoke all on mrp_private.mail_sender,mrp_private.booking_mail from public,anon,authenticated;

create function mrp_private.mail_hash(value text) returns bytea
language sql immutable strict set search_path='' as $$
 select sha256(convert_to(value,'UTF8'))
$$;

-- One recipient, always from the current linked customer. No caller-supplied destination.
create function mrp_private.mail_address(b public.bookings) returns text
language sql stable set search_path='' as $$
 select trim(c.email) from public.customers c where c.id=b.customer_id and not c.archived
 and not b.training and not b.archived and length(trim(c.email)) <= 254
 and trim(c.email) ~ '^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$'
$$;

-- Merge updates before pickup (including deposit + balance in a single booking).
create function mrp_private.queue_slip(b public.bookings, why text) returns void
language plpgsql set search_path='' as $$
declare recipient text:=mrp_private.mail_address(b);
begin
 if recipient is null then
   delete from mrp_private.booking_mail where booking=b.id;
   return;
 end if;
 insert into mrp_private.booking_mail(booking,recipient_hash,reason,state)
 values(b.id,mrp_private.mail_hash(recipient),why,'Queued')
 on conflict(booking) do update set recipient_hash=excluded.recipient_hash,
 reason=case when excluded.reason='Payment updated' and booking_mail.state='Queued'
 and booking_mail.reason in ('Booking received','Booking confirmed','Booking cancelled','Booking rescheduled')
 then booking_mail.reason else excluded.reason end,
 state='Queued',ticket=null,attempts=0,changed=now(),available=now();
end $$;

create function mrp_private.booking_mail_event() returns trigger
language plpgsql security definer set search_path='' as $$
declare why text;
begin
 if not exists(select from mrp_private.mail_sender where worker_hash is not null) then return new; end if;
 if new.training or new.archived or new.customer_id is null then
   delete from mrp_private.booking_mail where booking=new.id;
   return new;
 end if;
 if tg_op='INSERT' or new.status is distinct from old.status then
   why:=case new.status when 'cancelled' then 'Booking cancelled' when 'confirmed' then 'Booking confirmed'
     when 'pending' then 'Booking received' else 'Booking updated' end;
 elsif old.archived or old.training then return new;
 elsif (new.rental_date,new.starts,new.ends,new.facility) is distinct from
       (old.rental_date,old.starts,old.ends,old.facility) then why:='Booking rescheduled';
 elsif new.paid_cents is distinct from old.paid_cents then why:='Payment updated';
 elsif (new.customer_id,new.guests,new.total_cents,new.event_name,new.or_number) is distinct from
       (old.customer_id,old.guests,old.total_cents,old.event_name,old.or_number) then why:='Booking updated';
 else return new;
 end if;
 perform mrp_private.queue_slip(new,why);
 return new;
end $$;
create trigger queue_booking_slip after insert or update on public.bookings
 for each row execute function mrp_private.booking_mail_event();

create function public.booking_sender(command text default 'status', gmail text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare s mrp_private.mail_sender; code text;
begin
 if not public.is_admin() then raise exception 'Admin access required'; end if;
 if command='prepare' then
   gmail:=lower(trim(gmail));
   if gmail is null or gmail !~ '^[a-z0-9.]{1,64}@gmail\.com$' then raise exception 'Enter the dedicated Gmail address.'; end if;
   code:=gen_random_uuid()::text||gen_random_uuid()::text;
   update mrp_private.mail_sender set address=gmail,setup_hash=mrp_private.mail_hash(code),
     expires=now()+interval '15 minutes' where singleton and worker_hash is null;
   if not found then raise exception 'Disconnect the current sender first.'; end if;
   return jsonb_build_object('code',code,'sender',gmail);
 elsif command='disconnect' then
   update mrp_private.mail_sender set address=null,setup_hash=null,expires=null,worker_hash=null,last_check=null where singleton;
   delete from mrp_private.booking_mail where state <> 'Sent';
 end if;
 select * into strict s from mrp_private.mail_sender;
 return jsonb_build_object('sender',s.address,'connected',s.worker_hash is not null,
   'lastCheck',s.last_check,'preparing',coalesce(s.expires>now(),false),
   'queued',(select count(*) from mrp_private.booking_mail where state='Queued'),
   'attention',(select count(*) from mrp_private.booking_mail where state='Failed'
     or (state='Sending' and changed<now()-interval '10 minutes')));
end $$;

create function public.booking_email(bid uuid, resend boolean default false, expected text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare b public.bookings; m mrp_private.booking_mail; recipient text; enabled boolean;
begin
 if not public.park_member() then raise exception 'Staff access required'; end if;
 if resend then
   perform mrp_private.require_right('booking');
   perform 1 from public.bookings where id=bid for update;
 end if;
 select * into strict b from public.bookings where id=bid;
 recipient:=mrp_private.mail_address(b);
 select worker_hash is not null into enabled from mrp_private.mail_sender;
 select * into m from mrp_private.booking_mail where booking=bid and recipient_hash=mrp_private.mail_hash(recipient);
 if m.state='Sending' and m.changed<now()-interval '10 minutes' then m.state:='Check Gmail';end if;
 if resend then
   if not enabled or recipient is null or recipient is distinct from expected then
     raise exception 'Check the sender and customer email, then reopen this booking.'; end if;
   if m.state in ('Sending','Queued') or m.changed>now()-interval '1 minute' then
     raise exception 'Already queued or recently sent. Check again in a minute.'; end if;
   perform mrp_private.queue_slip(b,'Reservation slip');
   return jsonb_build_object('state','Queued');
 end if;
 return jsonb_build_object('enabled',enabled,'email',recipient,'state',m.state,'changed',m.changed);
end $$;

-- The private Google script trades the single-use setup code for a scoped worker key.
-- No access to arbitrary addresses, staff notes, or historical bookings.
create function public.deliver_booking_email(command text, credential text, sender text,
  delivery uuid default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare m mrp_private.booking_mail; b public.bookings; recipient text; secret text;
begin
 if command='pair' then
   secret:=gen_random_uuid()::text||gen_random_uuid()::text;
   update mrp_private.mail_sender set worker_hash=mrp_private.mail_hash(secret),setup_hash=null,
      expires=null,last_check=now() where singleton and address=sender and expires>now()
      and setup_hash=mrp_private.mail_hash(credential) and worker_hash is null;
   if not found then raise exception 'Check Gmail address or generate a fresh setup script.';end if;
   return jsonb_build_object('key',secret);
 end if;
 if not exists(select from mrp_private.mail_sender where address=sender and
     worker_hash=mrp_private.mail_hash(credential)) then raise exception 'Sender disconnected'; end if;
 if command in ('sent','retry','failed') then
   update mrp_private.booking_mail set state=case when command='sent' then 'Sent'
     when command='retry' and attempts<3 then 'Queued' else 'Failed' end,
     available=now()+interval '5 minutes',changed=now(),ticket=null
   where ticket=delivery and state='Sending';
   return '{}'::jsonb;
 end if;
 if command<>'next' or command is null then raise exception 'Invalid action';end if;
 update mrp_private.mail_sender set last_check=now() where singleton and worker_hash=mrp_private.mail_hash(credential)
   and last_check<now()-interval '4 minutes';
 loop
   select * into m from mrp_private.booking_mail where state='Queued' and available<=now()
     order by changed limit 1 for update skip locked;
   if not found then return '{}'::jsonb;end if;
   select * into b from public.bookings where id=m.booking;
   recipient:=mrp_private.mail_address(b);
   if recipient is not null and mrp_private.mail_hash(recipient)=m.recipient_hash then exit; end if;
   delete from mrp_private.booking_mail where booking=m.booking;
 end loop;
 update mrp_private.booking_mail set state='Sending',ticket=gen_random_uuid(),changed=now(),attempts=attempts+1
   where booking=m.booking returning ticket into m.ticket;
 return jsonb_build_object('ticket',m.ticket,'to',recipient,'reason',m.reason,'reference',b.reference,
  'customer',b.customer_name,'event',b.event_name,'facility',b.facility,'date',b.rental_date,
  'start',left(b.starts::text,5),'end',left(b.ends::text,5),'guests',b.guests,'status',b.status,
  'total',b.total_cents,'paid',b.paid_cents,'deposit',b.reservation_cents,
  'receipts',(select jsonb_agg(jsonb_build_array(r.kind,r.receipt,r.amount) order by r.recorded,r.kind)
    from public.receipts r where r.booking=b.id));
end $$;

revoke all on function mrp_private.mail_hash(text),mrp_private.mail_address(public.bookings),
 mrp_private.queue_slip(public.bookings,text),mrp_private.booking_mail_event(),
 public.booking_sender(text,text),public.booking_email(uuid,boolean,text),
 public.deliver_booking_email(text,text,text,uuid) from public,anon,authenticated;
grant execute on function public.booking_sender(text,text),public.booking_email(uuid,boolean,text) to authenticated;
grant execute on function public.deliver_booking_email(text,text,text,uuid) to anon;
notify pgrst,'reload schema';
commit;
