alter table public.bookings add column if not exists facility text check (facility in ('Gym', 'Pool Area', 'Zoo', 'Event Place'));
notify pgrst, 'reload schema';
