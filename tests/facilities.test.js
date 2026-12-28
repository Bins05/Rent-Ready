import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bookingsInPeriod, facilitySummary, period, reportData } from '../js/operations.js';
import { official } from '../js/park.js';

const pool = 'New Kiddie Pool';
const park = 'Park Pavilion';
const december = period('2026-12-28', 'Month');
const january = period('2027-01-02', 'Month');
const all = period('2026-12-28', 'All dates');
function fixture() {
  const bookings = Array.from({ length: 9 }, (_, i) => ({
    id: i + 1,
    reference: 'MRP-' + (i + 1),
    facility: i < 6 ? pool : [park, 'Amphitheater', 'Senior Citizen Park'][i - 6],
    guests: i ? 100 : 40,
    rawDate: '2027-01-' + String(i + 2).padStart(2, '0'),
    start: '08:00',
    end: '10:00',
    status: i ? 'Pending' : 'Confirmed',
    totalCents: 1000000,
    paidCents: i < 6 ? 462500 : null
  }));
  return {
    role: 'admin',
    employees: [],
    bookings,
    venues: [pool, park, 'Amphitheater', 'Senior Citizen Park', 'Round Pool'].map((name) => ({
      name
    })),
    receipts: bookings.slice(0, 6).map((b) => ({
      booking: b.id,
      facility: b.facility,
      amount: b.paidCents,
      kind: 'Reservation',
      recorded: '2026-12-28T01:00:00Z'
    }))
  };
}
const report = (state, kind, { start, end } = all) => reportData(kind, start, end, official(state));
test('all dates and January agree on bookings, guests, advance payments and unknown amounts', () => {
  const state = fixture();
  for (const range of [all, january]) {
    const rows = bookingsInPeriod(state.bookings, range);
    assert.equal(rows.length, 9);
    const { facilities, totals } = facilitySummary(state.venues, rows);
    assert.equal(facilities.find((f) => f.name === pool).count, 6);
    assert.equal(facilities.find((f) => f.name === 'Round Pool').count, 0);
    assert.equal(totals.guests, 840);
    assert.equal(report(state, 'Bookings', range).length - 1, rows.length);
    assert.deepEqual(report(state, 'Facilities', range).at(-1), [
      'All facilities',
      9,
      0,
      840,
      27750,
      3
    ]);
  }
  assert.equal(report(state, 'Facilities', december).at(-1)[1], 0);
  assert.equal(report(state, 'Collections', december).at(-1).at(-1), 27750);
  assert.equal(report(state, 'Collections', january).at(-1).at(-1), 0);
});

test('rescheduling and moving an event updates both facilities without redating its receipt', () => {
  const state = fixture();
  Object.assign(state.bookings[0], { facility: park, rawDate: '2027-02-01' });
  const february = period('2027-02-01', 'Day');
  assert.equal(report(state, 'Facilities', january)[1][1], 5);
  assert.deepEqual(report(state, 'Facilities', february)[2], [park, 1, 0, 40, 4625, 0]);
  assert.equal(report(state, 'Bookings', february)[1][3], park);
  assert.equal(report(state, 'Collections', december)[1][2], park);
  assert.equal(report(state, 'Collections', february).length, 2);
});

test('cancelled bookings remain visible until archived, with no scheduled guests', () => {
  const state = fixture();
  const b = state.bookings[0];
  b.status = 'Cancelled';
  assert.deepEqual(report(state, 'Facilities')[1], [pool, 6, 1, 500, 27750, 0]);
  assert.equal(report(state, 'Cancelled').length, 2);
  b.archived = true;
  assert.deepEqual(report(state, 'Facilities')[1], [pool, 5, 0, 500, 23125, 0]);
  assert.equal(report(state, 'Cancelled').length, 1);
  assert.equal(report(state, 'Collections').at(-1).at(-1), 27750);
  b.archived = false;
  b.status = 'Completed';
  assert.deepEqual(report(state, 'Facilities')[1], [pool, 6, 0, 540, 27750, 0]);
});

test('training, archived balances, legacy venues and explicit zero payments are distinct', () => {
  const state = fixture();
  state.bookings[0].training = true;
  Object.assign(state.bookings[1], { archived: true, status: 'Completed' });
  Object.assign(state.bookings[6], { facility: 'Former venue', paidCents: 0 });
  assert.equal(report(state, 'Archived balances')[1][0], 'MRP-2');
  assert.equal(report(state, 'Bookings').length - 1, 7);
  assert.equal(report(state, 'Collections').at(-1).at(-1), 23125);
  const rows = report(state, 'Facilities');
  assert.deepEqual(rows.at(-2), ['Former venue', 1, 0, 100, 0, 0]);
  assert.deepEqual(rows.at(-1), ['All facilities', 7, 0, 700, 18500, 2]);
});
