-- Additive rollout. Older clients can continue to call book_with_details.
-- To roll back, restore the previous frontend and retain payment data and validation.
begin;
alter table public.bookings
 add column if not exists or_number text check (length(or_number) <= 64),
 add column if not exists reservation_cents integer not null default 0 check (reservation_cents >= 0),
 add column if not exists paid_cents integer check (
   (paid_cents is null and reservation_cents = 0) or
   (paid_cents is not null and paid_cents between reservation_cents and total_cents)
 ),
 add column if not exists revision bigint not null default 0;

grant update(or_number,reservation_cents,paid_cents) on public.bookings to authenticated;

create or replace function public.bump_booking_revision()
returns trigger language plpgsql set search_path = '' as $$
begin
 new.revision := old.revision + 1;
 new.updated_at := now();
 return new;
end $$;
create or replace trigger bump_booking_revision before update on public.bookings
for each row execute function public.bump_booking_revision();

create or replace function public.book_with_payment(
 p_customer_id uuid,p_name text,p_email text,p_phone text,p_event text,
 p_facility text,p_date date,p_cents integer,p_status text,p_remarks text,
 p_or_number text,p_reservation integer,p_paid integer
) returns uuid language plpgsql security invoker set search_path = '' as $$
declare bid uuid;
begin
 bid := public.book_with_details(p_customer_id,p_name,p_email,p_phone,p_event,p_facility,p_date,p_cents,p_status,p_remarks);
 update public.bookings set or_number=nullif(trim(p_or_number),''),reservation_cents=p_reservation,paid_cents=p_paid where id=bid;
 if not found then raise exception 'Payment could not be saved'; end if;
 return bid;
end $$;
revoke execute on function public.book_with_payment(uuid,text,text,text,text,text,date,integer,text,text,text,integer,integer) from public,anon;
grant execute on function public.book_with_payment(uuid,text,text,text,text,text,date,integer,text,text,text,integer,integer) to authenticated;
notify pgrst, 'reload schema';
commit;
