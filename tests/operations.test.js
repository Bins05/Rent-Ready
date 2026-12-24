import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  dashboardBookings,
  reserved,
  period,
  paymentState,
  localDate,
  reportData
} from '../js/operations.js';
test('availability uses the peak quantity, excluding released and adjacent slots', () => {
  const event = (start, end, status = 'Confirmed') => ({ start, end, status, gear: { chair: 4 } });
  const rows = [
    event('08:00', '10:00'),
    event('10:00', '12:00'),
    event('09:00', '11:00'),
    event('08:00', '14:00', 'Cancelled'),
    { ...event('08:00', '14:00'), returned: true }
  ];
  assert.equal(reserved(rows, 'chair'), 8);
  assert.equal(reserved(rows, 'chair', '12:00', '13:00'), 0);
});
test('Manila dates and net collections exclude undated balances', () => {
  assert.equal(localDate('2026-01-01T16:00:00Z'), '2026-01-02');
  assert.equal(period('2028-02-04', 'Month').end, '2028-02-29');
  assert.equal(paymentState({ paidCents: 0, totalCents: 500 }, [{ amount: -500 }]), 'Refunded');
  const receipts = [
    { amount: 500 },
    ...[300, -100].map((amount) => ({ recorded: '2026-01-01T16:00:00Z', amount }))
  ];
  assert.equal(
    reportData('Collections', '2026-01-02', '2026-01-02', { bookings: [], employees: [], receipts })
      .at(-1)
      .at(-1),
    2
  );
});

test('staff totals separate refunds and reconcile to the collections report', () => {
  const state = {
    bookings: [],
    employees: [
      { userId: 'a', name: 'Sam' },
      { userId: 'b', name: 'Kim' }
    ],
    receipts: [
      { actor: 'a', amount: 1050 },
      { actor: 'b', amount: 3500 },
      { actor: 'a', amount: -450 }
    ].map((r) => ({ ...r, recorded: '2026-12-24T05:00:00Z' }))
  };
  const report = (kind) => reportData(kind, '2026-12-24', '2026-12-24', state);
  const rows = report('Staff transactions');
  assert.deepEqual(rows[1], ['Sam', 2, 10.5, 4.5, 6]);
  assert.deepEqual(rows[2], ['Kim', 1, 35, 0, 35]);
  assert.equal(rows.at(-1).at(-1), report('Collections').at(-1).at(-1));
});

test('cashier totals determine payment status independently of booking status and OR number', () => {
  for (const status of ['Pending', 'Confirmed', 'Completed', 'Cancelled']) {
    const booking = { status, receipt: '0007-A', totalCents: 12500 };
    for (const [paidCents, expected] of [
      [null, 'Not recorded'],
      [0, 'Unpaid'],
      [2500, 'Partial'],
      [12500, 'Fully paid']
    ]) {
      assert.equal(paymentState({ ...booking, paidCents }, []), expected);
    }
  }
  assert.equal(paymentState({ totalCents: 0, paidCents: null }, []), 'No charge');
});

test('reports distinguish missing payments from confirmed zero receipts', () => {
  const date = '2026-12-24';
  const state = {
    role: 'admin',
    receipts: [],
    bookings: [null, 0].map((paidCents) => ({
      rawDate: date,
      status: 'Completed',
      totalCents: 12500,
      paidCents
    }))
  };
  const [, unverified, unpaid] = reportData('Outstanding', date, date, state);
  assert.deepEqual(unverified.slice(-2), ['Not recorded', 'Not recorded']);
  assert.deepEqual(unpaid.slice(-2), [0, 125]);
});

test('dashboard value counts only current, linked, confirmed or completed bookings in centavos', () => {
  const customer = { id: 'a' };
  const confirmed = { customerId: 'a', status: 'Confirmed', totalCents: 10001 };
  const completed = { ...confirmed, status: 'Completed', totalCents: 20002 };
  const rows = [
    confirmed,
    completed,
    { ...confirmed, status: 'Pending' },
    { ...confirmed, status: 'Cancelled' },
    { ...completed, archived: true },
    { ...completed, customerId: null },
    { ...completed, customerId: 'gone' }
  ];
  assert.equal(dashboardBookings(rows, [customer]).valueCents, 30003);
  assert.equal(dashboardBookings(rows, []).valueCents, 0);
  assert.equal(dashboardBookings([], [customer]).valueCents, 0);
});

test('deleting a customer keeps the reservation and receipts while archiving hides the booking', () => {
  const date = '2026-12-24';
  const booking = {
    id: 'b',
    reference: 'MRP-1',
    customerId: null,
    rawDate: date,
    status: 'Confirmed',
    totalCents: 1000000
  };
  const receipts = [{ booking: 'b', recorded: '2026-12-24T01:00:00Z', amount: 1000000 }];
  const result = dashboardBookings([booking], []);
  assert.equal(result.valueCents, 0);
  assert.deepEqual(result.current, [booking]);
  const archived = { ...booking, status: 'Completed', archived: true };
  assert.deepEqual(dashboardBookings([archived], []), { current: [], valueCents: 0 });
  const report = reportData('Collections', date, date, {
    bookings: [archived],
    receipts,
    employees: []
  });
  assert.equal(report.at(-1).at(-1), 10000);
  const restored = { ...archived, archived: false, customerId: 'c' };
  assert.equal(dashboardBookings([restored], [{ id: 'c' }]).valueCents, 1000000);
});
