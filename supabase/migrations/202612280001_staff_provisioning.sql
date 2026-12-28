-- Auth can assign the trusted staff flag after inserting the login.
-- Only the first transition to staff should provision a directory entry.
begin;
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
declare label text := coalesce(nullif(btrim(new.raw_user_meta_data->>'full_name'), ''), new.email);
begin
  insert into public.profiles(id, full_name) values(new.id, label) on conflict (id) do nothing;
  if new.raw_app_meta_data->>'mrp_staff' = 'true' then
    insert into public.employees(user_id, full_name, email)
    values(new.id, label, new.email)
    on conflict (user_id) do nothing;
  end if;
  return new;
end;
$$;

create or replace trigger on_mrp_staff_assigned
after update of raw_app_meta_data on auth.users
for each row when (
  (old.raw_app_meta_data->>'mrp_staff') is distinct from 'true'
  and new.raw_app_meta_data->>'mrp_staff' = 'true'
)
execute function public.handle_new_user();
commit;
