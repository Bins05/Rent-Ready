const currency = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' });
export const peso = (value) => currency.format(value);

function cents(value) {
  if (!/^\d+(?:\.\d{1,2})?$/.test(value)) throw Error('Enter pesos with up to two decimal places.');
  const [pesos, fraction = ''] = value.split('.');
  const amount = Number(pesos) * 100 + Number(fraction.padEnd(2, '0'));
  if (amount > 2147483647) throw Error('The maximum amount is ₱21,474,836.47.');
  return amount;
}

// The reservation is part of the cumulative amount received.
export function paymentAmounts({ total, reservation, paid }, unrecorded = false) {
  const charge = cents(total);
  const deposit = cents(reservation || '0');
  const received = paid ? cents(paid) : unrecorded && !reservation ? null : deposit;
  if (received < deposit) throw Error('Total paid must include the reservation payment.');
  if (received > charge) throw Error('Total paid cannot exceed the booking total.');
  return { total_cents: charge, reservation_cents: deposit, paid_cents: received };
}
