import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { escapeHtml, bookingFields } from '../js/inputs.js';

test('names and remarks are encoded as text while booking data retains punctuation', () => {
  const name = "O'Connor & Sons";
  const remarks = 'Bring "blue" chairs <20>';
  assert.equal(escapeHtml(name), 'O&#39;Connor &amp; Sons');
  assert.equal(escapeHtml(remarks), 'Bring &quot;blue&quot; chairs &lt;20&gt;');
  assert.equal(escapeHtml(null), '');
  assert.deepEqual(
    bookingFields({
      name,
      remarks,
      quick: 'pending',
      archived: true,
      role: 'employee',
      total: 10,
      token: 'unused',
      id: 'unused'
    }),
    { name, remarks }
  );
});

test('the browser policy limits scripts, form destinations and Supabase connections', () => {
  const config = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));
  const header = config.headers
    .find((h) => h.source === '/(.*)')
    .headers.find((h) => h.key === 'Content-Security-Policy');
  const directives = new Map(
    header.value.split(';').map((part) => {
      const [directive, ...values] = part.trim().split(/\s+/);
      return [directive, values];
    })
  );
  const provider = 'https://challenges.cloudflare.com';
  assert.deepEqual(directives.get('script-src'), ["'self'", provider]);
  assert.deepEqual(directives.get('frame-src'), [provider]);
  assert.deepEqual(directives.get('form-action'), ["'self'"]);
  for (const key of ['base-uri', 'frame-ancestors', 'object-src', 'script-src-attr'])
    assert.deepEqual(directives.get(key), ["'none'"]);
  const [self, https, wss] = directives.get('connect-src');
  assert.equal(self, "'self'");
  assert.equal(directives.get('connect-src').length, 3);
  assert.match(https, /^https:\/\/[a-z0-9]+\.supabase\.co$/);
  assert.equal(wss, https.replace('https:', 'wss:'));
});
