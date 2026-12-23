begin;

-- Validate new choices without relabeling older bookings or blocking remarks/status edits.
alter table public.bookings drop constraint bookings_facility_check;

create function public.check_park_facility()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new.facility is not distinct from old.facility then
    return new;
  end if;
  if new.facility is null or new.facility not in (
    'Rizal Pavilion',
    'Senior Citizen Park',
    'Amphitheater',
    'Boating Lagoon',
    'Cardio Area',
    'Pet Park',
    'Heritage Park',
    'New Kiddie Pool',
    'Round Pool'
  ) then
    raise exception 'Choose a current park facility' using errcode = '23514';
  end if;
  return new;
end $$;

create trigger check_park_facility before insert or update of facility on public.bookings
for each row execute function public.check_park_facility();

commit;
