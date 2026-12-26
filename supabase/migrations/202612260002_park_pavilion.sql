begin;
select pg_advisory_xact_lock(418742);
lock table public.bookings, public.venues, public.closures, mrp_private.queue in share row exclusive mode;

create or replace function public.check_park_facility()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new.facility is not distinct from old.facility then
    return new;
  end if;
  if not exists(select from public.venues where name = new.facility) then
    raise exception 'Choose a current park facility' using errcode = '23514';
  end if;
  return new;
end $$;

-- Update both foreign keys in the same statement as the venue name.
with closures as (
  update public.closures set facility='Park Pavilion' where facility='Rizal Pavilion'
), requests as (
  update mrp_private.queue set facility='Park Pavilion' where facility='Rizal Pavilion'
)
update public.venues set name='Park Pavilion' where name='Rizal Pavilion';

-- A rename is not a reschedule. Preserve equipment return flags.
alter table public.bookings disable trigger guard_park_schedule;
update public.bookings set facility='Park Pavilion' where facility='Rizal Pavilion';
alter table public.bookings enable trigger guard_park_schedule;
commit;
