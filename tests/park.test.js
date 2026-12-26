import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dashboardSummary, dashboard } from '../js/dashboard.js';
import { rollup, checkPassword } from '../js/park.js';

test('Dashboard counts current bookings, annual ledger retains archived receipts and excludes tests', () => {
  const base = {
    customerId: 'client',
    facility: 'Park',
    rawDate: '2026-12-25',
    status: 'Confirmed',
    start: '09:00',
    end: '11:00'
  };
  const state = {
    role: 'admin',
    closures: [],
    equipment: [],
    user: {},
    venues: [{ name: 'Park' }],
    customers: [{ id: 'client' }],
    bookings: [
      { ...base, id: 1 },
      { ...base, id: 2, start: '10:00', end: '12:00' },
      { ...base, id: 3, training: true },
      { ...base, id: 4, archived: true }
    ],
    receipts: [12500, -100, 88888, 1000000].map((amount, i) => ({
      amount,
      booking: i + 1,
      recorded: '2026-12-24T16:00:00Z'
    }))
  };
  const stats = dashboardSummary(state, base.rawDate);
  assert.deepEqual(
    stats.scheduled.map((b) => b.id),
    [1, 2]
  );
  assert.equal(stats.free, 0);
  assert.equal(stats.collections.todayCents, 12400);
  state.customers[0].archived = true;
  assert.equal(dashboardSummary(state, base.rawDate).collections.todayCents, 0);
  assert.deepEqual(rollup(state, '2026').at(-1), ['Year', 10125, 1, 10124]);
});
test('New passphrases require length and variety within the byte limit', () => {
  for (const input of ['short', 'abcabcabcabcabcabc', '🎨'.repeat(18) + 'abcdef'])
    assert.throws(() => checkPassword(input));
  assert.doesNotThrow(() => checkPassword('clear sunny river path'));
});

test('Dashboard filters bookings, respects closures and keeps admin figures private', () => {
  const today = '2026-12-26';
  const booking = {
    rawDate: today,
    facility: 'Park',
    start: '09:00',
    end: '10:00',
    status: 'Confirmed',
    totalCents: 5000,
    paidCents: 0,
    name: '<event>',
    customer: 'Guest',
    customerId: 'guest'
  };
  const state = {
    role: 'employee',
    user: { user_metadata: { hidden_widgets: ['daily', 'usage', 'recent'] } },
    bookings: [
      { ...booking, id: 1, rawDate: '2026-12-27' },
      { ...booking, id: 2 },
      { ...booking, id: 3, status: 'Cancelled' }
    ],
    customers: [{ id: 'guest' }],
    equipment: [],
    receipts: [],
    venues: [{ name: 'Park' }, { name: 'Pool' }],
    closures: [{ facility: 'Pool', starts: today, ends: today }]
  };
  const summary = dashboardSummary(state, today);
  assert.equal(summary.free, 0);
  assert.deepEqual(
    summary.upcoming.map((b) => b.id),
    [2, 1]
  );
  assert.equal(summary.collections, null);
  const html = dashboard(state, today, 'recent');
  assert.match(html, /&lt;event&gt;/);
  assert.doesNotMatch(html, /Net collected today|Booking value|Monthly net collections|>Recent</);
  assert.match(dashboard(state, today, 'balances'), /₱100.00 outstanding/);
  state.customers[0].archived = true;
  assert.equal(dashboardSummary(state, today).balances.length, 0);
  assert.equal(dashboardSummary(state, today).upcoming.length, 2);
});
