import { test } from 'node:test';
import assert from 'node:assert/strict';
import { windowStats, rollup, checkPassword } from '../js/park.js';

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
  const stats = windowStats(state, base.rawDate, 'Day');
  assert.equal(stats.count, 2);
  assert.equal(stats.collected, 12400);
  assert.equal(stats.utilization[0].hours, 3);
  assert.equal(stats.utilization[0].percent, 12.5);
  state.customers[0].archived = true;
  assert.equal(windowStats(state, base.rawDate, 'Month').collected, 0);
  assert.deepEqual(rollup(state, '2026').at(-1), ['Year', 10125, 1, 10124]);
});
test('New passphrases require length and variety within the byte limit', () => {
  for (const input of ['short', 'abcabcabcabcabcabc', '🎨'.repeat(18) + 'abcdef'])
    assert.throws(() => checkPassword(input));
  assert.doesNotThrow(() => checkPassword('clear sunny river path'));
});
