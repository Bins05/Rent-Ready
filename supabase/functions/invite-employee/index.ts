import { createClient } from 'npm:@supabase/supabase-js@2.119.0';
const headers = {
  'Access-Control-Allow-Origin': 'https://rent-ready-kohl.vercel.app',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Cache-Control': 'no-store'
};
const reply = (status: number, body: object) => Response.json(body, { status, headers });
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers });
  if (req.method !== 'POST') return reply(405, { error: 'POST required' });
  try {
    const db = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
      { auth: { persistSession: false, autoRefreshToken: false } }
    );
    const token = req.headers.get('Authorization')?.match(/^Bearer (.+)$/i)?.[1];
    if (!token) return reply(401, { error: 'Sign in first' });
    const {
      data: { user }
    } = await db.auth.getUser(token);
    if (!user) return reply(401, { error: 'Sign in again' });
    const sessionClient = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_ANON_KEY')!,
      {
        auth: { persistSession: false, autoRefreshToken: false },
        global: { headers: { Authorization: 'Bearer ' + token } }
      }
    );
    const { data: authorized } = await sessionClient.rpc('is_admin');
    if (authorized !== true)
      return reply(403, {
        error: 'Sign in as an active administrator and verify your authenticator.'
      });
    const { data: profile } = await db.from('profiles').select('role').eq('id', user.id).single();
    if (profile?.role !== 'admin') return reply(403, { error: 'Admin access required' });
    const { data: caller } = await db
      .from('employees')
      .select('active,role')
      .eq('user_id', user.id)
      .single();
    if (!caller?.active || caller.role !== 'admin')
      return reply(403, { error: 'Active administrator required' });
    const payload = await req.json();
    const name = String(payload.name ?? '').trim();
    const username = String(payload.username ?? '')
      .trim()
      .toLowerCase();
    const password = payload.password;
    if (
      !payload.reset &&
      (!name || name.length > 90 || !/^[a-z0-9][a-z0-9_-]{2,31}$/.test(username))
    )
      return reply(400, { error: 'Check the full name and username.' });
    if (
      typeof password !== 'string' ||
      password.trim().length < 14 ||
      new Set(password.toLowerCase()).size < 6 ||
      new TextEncoder().encode(password).length > 72
    )
      return reply(400, {
        error: 'Use at least 14 varied characters and at most 72 bytes for the password.'
      });
    if (payload.reset) {
      const id = payload.reset;
      if (typeof id !== 'string' || id === user.id || !/^[-0-9a-f]{36}$/i.test(id))
        return reply(400, { error: 'Select an employee' });
      const { data: staff } = await db
        .from('employees')
        .select('role,active')
        .eq('user_id', id)
        .single();
      const { data: target } = await db.from('profiles').select('role').eq('id', id).single();
      if (!staff?.active || staff.role !== 'employee' || target?.role !== 'employee')
        return reply(403, { error: 'Only active employees can be reset' });
      const { data: account, error: lookup } = await db.auth.admin.getUserById(id);
      if (lookup || !account.user?.email?.endsWith('@staff.rave.invalid'))
        return reply(403, { error: 'Use email recovery for this account' });
      const { error: failed } = await db.auth.admin.updateUserById(id, { password });
      return failed ? reply(400, { error: 'Reset failed' }) : reply(200, { reset: true });
    }
    const { error } = await db.auth.admin.createUser({
      email: username + '@staff.rave.invalid',
      password,
      email_confirm: true,
      app_metadata: { mrp_staff: true },
      user_metadata: { full_name: name }
    });
    if (error)
      return reply(400, {
        error: ['email_exists', 'user_already_exists'].includes(error.code ?? '')
          ? 'Username already taken.'
          : error.message
      });
    return reply(201, { username });
  } catch {
    return reply(500, { error: 'Could not create the employee' });
  }
});
