import { test } from 'node:test';
import assert from 'node:assert/strict';
import { historyLines } from '../js/history.js';

test('cashier changes preserve OR digits, missing values and real zero amounts', () => {
  const before = { or_number: null, paid_cents: null, reservation_cents: 0 };
  const after = { or_number: '00123', paid_cents: 1000000, reservation_cents: 1000000 };
  assert.deepEqual(historyLines(before, after), [
    'OR number · Not recorded → 00123',
    'Total paid · Not recorded → ₱10,000.00',
    'Reservation payment · ₱0.00 → ₱10,000.00'
  ]);
  assert.equal(before.paid_cents, null);
  assert.equal(after.paid_cents, 1000000);
});

test('new, cleared and unchanged fields are distinguishable', () => {
  assert.deepEqual(
    historyLines(
      {
        contact: null,
        remarks: 'Old note',
        active: false,
        revision: 3,
        updated_at: 'old',
        phone: ''
      },
      {
        contact: '09123456789',
        remarks: null,
        active: true,
        revision: 4,
        updated_at: 'new',
        phone: null
      }
    ),
    [
      'Contact number · Not recorded → 09123456789',
      'Remarks · Old note → Not recorded',
      'Active · No → Yes'
    ]
  );
  assert.deepEqual(historyLines({ paid_cents: null }, { paid_cents: 0 }), [
    'Total paid · Not recorded → ₱0.00'
  ]);
});

test('missing snapshots and receipt records have readable summaries', () => {
  assert.deepEqual(historyLines(null, null), []);
  assert.deepEqual(historyLines({ event_name: 'Event' }, null), ['Event']);
  assert.deepEqual(historyLines(null, { kind: 'Reservation', receipt: '045', amount: 10050 }), [
    'Reservation · ₱100.50 · OR #045'
  ]);
  assert.deepEqual(historyLines(null, { kind: 'Refund', receipt: null, amount: -10050 }), [
    'Refund · -₱100.50'
  ]);
});

test('changes show equipment names and readable statuses', () => {
  assert.deepEqual(
    historyLines({ gear: {}, status: 'pending' }, { gear: { abc: 4 }, status: 'completed' }, [
      { id: 'abc', name: 'Chairs' }
    ]),
    ['Equipment · None → Chairs × 4', 'Status · Pending → Completed']
  );
});
