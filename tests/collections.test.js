import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dashboardCollections, reportData } from '../js/operations.js';

const today = '2026-12-24';
const customer = { id: 'customer' };
const booking = { id: 'reservation', customerId: customer.id, status: 'Completed', rawDate: today };
const receipt = { booking: booking.id, amount: 1000000, recorded: '2026-12-24T06:10:00Z' };
const state = { bookings: [booking], customers: [customer], receipts: [receipt], employees: [] };

test('archiving, unlinking or deleting removes the ₱10,000 from both dashboard totals and preserves reports', () => {
  for (const changes of [
    { bookings: [{ ...booking, archived: true }] },
    { bookings: [] },
    { bookings: [{ ...booking, customerId: null }] },
    { customers: [{ ...customer, archived: true }] },
    { customers: [] }
  ]) {
    const data = { ...state, ...changes };
    const result = dashboardCollections(data, today);
    assert.equal(result.todayCents, 0);
    assert.equal(result.byMonth.get('2026-12') ?? 0, 0);
    assert.equal(reportData('Collections', today, today, data).at(-1).at(-1), 10000);
  }
  const restored = dashboardCollections(state, today);
  assert.equal(restored.todayCents, 1000000);
  assert.equal(restored.byMonth.get('2026-12'), 1000000);
});

test('keeps other receipts and refunds on their Manila dates and skips undated opening balances', () => {
  const data = {
    ...state,
    receipts: [
      receipt,
      { ...receipt, booking: 'archived' },
      { ...receipt, recorded: null },
      { ...receipt, amount: -10000 },
      { ...receipt, amount: 15000, recorded: '2026-12-31T16:00:00Z' }
    ]
  };
  const result = dashboardCollections(data, today);
  assert.equal(result.todayCents, 990000);
  assert.equal(result.byMonth.get('2026-12'), 990000);
  assert.equal(result.byMonth.get('2027-01'), 15000);
});
test('failed loads never report a zero balance', () => {
  for (const name of ['receipts', 'customers', 'bookings'])
    assert.equal(dashboardCollections({ ...state, failed: [name] }, today), null);
});
