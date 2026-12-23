alter table public.bookings add column if not exists remarks text not null default '' check (length(remarks) <= 1500);

create or replace function public.book_with_details(
  p_customer_id uuid, p_name text, p_email text, p_phone text, p_event text,
  p_facility text, p_date date, p_cents integer, p_status text, p_remarks text
) returns uuid language plpgsql security invoker set search_path = ''
as $$
declare bid uuid;
begin
  bid := public.create_booking(p_customer_id,p_name,p_email,p_phone,p_event,p_facility,p_date,p_cents);
  update public.bookings set status=p_status, remarks=trim(coalesce(p_remarks,'')) where id=bid;
  if not found then raise exception 'Booking could not be saved'; end if;
  return bid;
end;
$$;
revoke execute on function public.book_with_details(uuid,text,text,text,text,text,date,integer,text,text) from public, anon;
grant execute on function public.book_with_details(uuid,text,text,text,text,text,date,integer,text,text) to authenticated;
notify pgrst, 'reload schema';
