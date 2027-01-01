import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bookingClosure, closureFor, closureLabel, closuresOn } from '../js/closures.js';

const venues = [{ name: 'Round Pool' }, { name: 'Park Pavilion' }];
const date = '2027-07-02';
const pool = { starts: date, ends: date, facility: 'Round Pool' };
const park = { starts: '2027-07-05', ends: '2027-07-07', facility: null };
const rows = [pool, park];

test('calendar distinguishes a facility block from a park closure and honors filters', () => {
  const label = (day, filter) => closureLabel(closuresOn(rows, day, filter), venues, filter);
  assert.equal(label(date), 'Partial');
  assert.equal(label(date, 'Round Pool'), 'Closed');
  assert.equal(label(date, 'Park Pavilion'), '');
  assert.equal(label(park.starts), 'Closed');
  assert.equal(label(park.ends, 'Park Pavilion'), 'Closed');
  assert.equal(label('2027-07-08'), '');
  assert.equal(closureLabel([pool, { ...pool, facility: 'Park Pavilion' }], venues), 'Closed');
  assert.equal(closureLabel([pool, pool], venues), 'Partial');
});

test('a holiday remains bookable until the park or selected facility is blocked', () => {
  assert.equal(closureFor([], date, 'Round Pool'), undefined);
  assert.equal(closureFor(rows, date, 'Park Pavilion'), undefined);
  assert.equal(closureFor(rows, date, 'Round Pool'), pool);
  assert.equal(closureFor(rows, park.starts, 'Round Pool'), park);
  assert.equal(closureFor(rows, park.ends, 'Park Pavilion'), park);
  assert.equal(bookingClosure(rows, date, ''), undefined);
  assert.equal(bookingClosure(rows, park.starts, '').closure, park);
});

test('a booking series identifies its first blocked occurrence', () => {
  assert.deepEqual(bookingClosure(rows, '2027-06-25', 'Round Pool', 3, 'weekly'), {
    date,
    closure: pool
  });
  assert.deepEqual(bookingClosure(rows, '2027-07-01', 'Park Pavilion', 5, 'daily'), {
    date: park.starts,
    closure: park
  });
  assert.equal(bookingClosure(rows, '2027-07-01', 'Park Pavilion', 4, 'daily'), undefined);
  assert.equal(bookingClosure(rows, '', 'Round Pool', 2, 'weekly'), undefined);
});
