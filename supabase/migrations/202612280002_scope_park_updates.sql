-- Limit writes to the park's single sync and approval records.
-- Patch only the affected statements, preserving all existing access checks.
do $scope$
declare
  fn regprocedure;
  definition text;
  signal_sql constant text := 'update public.park_signal set tick=tick+1';
  approval_sql constant text := 'update mrp_private.settings set approval=(p->>''enabled'')::boolean';
begin
  foreach fn in array array['public.park_action(text,jsonb)'::regprocedure,
                            'public.park_disconnect(uuid)'::regprocedure] loop
    definition := pg_get_functiondef(fn);
    definition := replace(definition, signal_sql || ';', signal_sql || ' where id=1;');
    definition := replace(definition, approval_sql || ';', approval_sql || ' where id=true;');
    if strpos(definition, signal_sql || ' where id=1;') = 0 or
       (fn = 'public.park_action(text,jsonb)'::regprocedure and
        strpos(definition, approval_sql || ' where id=true;') = 0) then
      raise exception 'Unexpected function definition for %', fn;
    end if;
    execute definition;
  end loop;
end $scope$;
