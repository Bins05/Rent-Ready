import { test } from 'node:test';
import assert from 'node:assert/strict';
import { paymentAmounts } from '../js/payments.js';
const amounts = (reservation, paid) => paymentAmounts({ total: '1200.55', reservation, paid });
test('amounts use centavos and never add a deposit twice', () => {
  assert.deepEqual(amounts('200.05', '900.10'), {
    total_cents: 120055,
    reservation_cents: 20005,
    paid_cents: 90010
  });
  assert.equal(amounts('200.05', '').paid_cents, 20005);
  assert.equal(amounts('', '1200.55').paid_cents, 120055);
  assert.equal(amounts('', '').paid_cents, 0);
});
test('unknown historical payments stay distinct from zero', () => {
  assert.equal(paymentAmounts({ total: '80', reservation: '', paid: '' }, true).paid_cents, null);
  assert.equal(paymentAmounts({ total: '80', reservation: '', paid: '0' }, true).paid_cents, 0);
});
test('rejects inconsistent, negative and out-of-range amounts', () => {
  for (const pair of [
    ['500', '100'],
    ['', '1200.56'],
    ['-1', ''],
    ['', '3.001'],
    ['', '21474836.48']
  ])
    assert.throws(() => amounts(...pair));
});
