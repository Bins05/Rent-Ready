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
    const { data: profile } = await db.from('profiles').select('role').eq('id', user.id).single();
    if (profile?.role !== 'admin') return reply(403, { error: 'Admin access required' });
    const payload = await req.json();
    const name = String(payload.name ?? '').trim();
    const email = String(payload.email ?? '')
      .trim()
      .toLowerCase();
    if (!name || name.length > 90 || email.length > 254 || !/^\S+@\S+\.\S+$/.test(email))
      return reply(400, { error: 'Check name and email' });
    const { data, error } = await db.auth.admin.generateLink({
      type: 'invite',
      email,
      options: { data: { full_name: name }, redirectTo: 'https://rent-ready-kohl.vercel.app/' }
    });
    if (error) return reply(400, { error: error.message });
    return reply(200, { link: data.properties.action_link });
  } catch {
    return reply(500, { error: 'Could not create the invitation' });
  }
});
