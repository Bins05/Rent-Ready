-- invite-employee checks the verified caller ID and role before creating a user.
grant select (id, role) on public.profiles to service_role;
