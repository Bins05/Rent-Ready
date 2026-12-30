import { test } from 'node:test';
import { readdirSync, readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';

// No project URL, credentials or real user data. The Auth shim supplies only the
// roles, user table and identity function needed by these migrations.
test('park data policy and booking workflows in disposable Postgres', async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
   create role anon;
   create role authenticated;
   create role service_role;
   create schema auth;
   create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb,
    raw_app_meta_data jsonb,last_sign_in_at timestamptz);
   create table auth.sessions(id uuid primary key,user_id uuid,created_at timestamptz,user_agent text,aal text,not_after timestamptz);
create table auth.mfa_factors(user_id uuid,status text,factor_type text);
create function auth.uid() returns uuid language sql as $$
     select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
   $$;
   grant usage on schema auth to authenticated;
   create publication supabase_realtime;
 `);
  const folder = new URL('../supabase/migrations/', import.meta.url);
  for (const file of readdirSync(folder)
    .filter((f) => f.endsWith('.sql'))
    .sort()) {
    await db.exec(readFileSync(new URL(file, folder), 'utf8'));
  }
  await t.test('row policies are enabled for staff, customers and operations', async () => {
    const expected = [
      'profiles',
      'employees',
      'equipment',
      'bookings',
      'customers',
      'receipts',
      'activity',
      'venues',
      'closures',
      'park_signal'
    ].sort();
    const result = await db.query(
      "select relname from pg_class where relnamespace='public'::regnamespace and relrowsecurity order by relname"
    );
    const enabled = new Set(result.rows.map((r) => r.relname));
    for (const table of expected) assert.ok(enabled.has(table), table);
    const privateTables = await db.query(
      "select relname,relrowsecurity from pg_class where relnamespace='mrp_private'::regnamespace and relkind='r'"
    );
    assert.ok(privateTables.rows.length > 0);
    for (const table of privateTables.rows) assert.ok(table.relrowsecurity, table.relname);
  });
  await t.test(
    'staff provisioning supports delayed app metadata and preserves restricted accounts',
    async () => {
      await db.exec('begin');
      try {
        const id = 'cccccccc-cccc-cccc-cccc-cccccccccccc';
        await db.query(
          `insert into auth.users(id,email,raw_user_meta_data)
        values($1,'tester@staff.rave.invalid','{"full_name":"Test Employee","mrp_staff":true}')`,
          [id]
        );
        const staff = async () =>
          (
            await db.query(
              `select full_name,role,active,access_list from public.employees where user_id=$1`,
              [id]
            )
          ).rows;
        assert.deepEqual(await staff(), []);
        const assign = () =>
          db.query(`update auth.users set raw_app_meta_data='{"mrp_staff":true}' where id=$1`, [
            id
          ]);
        await assign();
        assert.deepEqual(await staff(), [
          {
            full_name: 'Test Employee',
            role: 'employee',
            active: true,
            access_list: ['booking', 'payment', 'customer', 'inventory']
          }
        ]);
        await db.query(
          "update public.employees set active=false,access_list='{}' where user_id=$1",
          [id]
        );
        await assign();
        await db.query("update auth.users set raw_app_meta_data='{}' where id=$1", [id]);
        await assign();
        assert.deepEqual(await staff(), [
          { full_name: 'Test Employee', role: 'employee', active: false, access_list: [] }
        ]);
      } finally {
        await db.exec('rollback');
      }
    }
  );
  await t.test('only staff APIs can record payments and manage accounts', async () => {
    const permissions = await db.query(`select
    has_function_privilege('anon','public.save_park_booking(jsonb)','execute') as public_booking,
    has_function_privilege('anon','public.record_money(uuid,integer,text,text,uuid,boolean)','execute') as public_payment,
    has_function_privilege('anon','public.set_employee_role(uuid,text)','execute') as public_role,
    has_function_privilege('authenticated','public.post_park_money(uuid,integer,text,text,uuid,boolean,boolean)','execute') as private_helper,
    has_table_privilege('authenticated','public.receipts','insert,update,delete') as direct_ledger,
    has_table_privilege('authenticated','public.activity','insert,update,delete') as direct_log`);
    for (const [label, granted] of Object.entries(permissions.rows[0]))
      assert.equal(granted, false, label);
  });
  await t.test(
    'existing staff workflows, account deactivation and refund permissions',
    async () => {
      await db.exec(
        readFileSync(new URL('../supabase/tests/operations.sql', import.meta.url), 'utf8')
      );
    }
  );

  await t.test('management, reconciliation, MFA and isolated restore', async () => {
    await db.exec(
      readFileSync(new URL('../supabase/tests/management.sql', import.meta.url), 'utf8')
    );
  });

  await t.test('Gmail opt-in, authorization and current booking slips', async () => {
    await db.exec(
      readFileSync(new URL('../supabase/tests/booking_email.sql', import.meta.url), 'utf8')
    );
  });
});
