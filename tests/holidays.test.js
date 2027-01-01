import { test } from 'node:test';
import assert from 'node:assert/strict';
import { holidayOn } from '../js/holidays.js';
import { monthDays } from '../js/month.js';

test('calendar marks proclaimed national dates and Pasig Day in 2027', () => {
  const dates = Array.from({ length: 12 }, (_, month) => monthDays('2027-01-01', month).cells)
    .flat()
    .filter((day) => day && holidayOn(day))
    .map((day) => day.slice(5));
  assert.deepEqual(dates, [
    '01-01',
    '02-06',
    '02-25',
    '03-25',
    '03-26',
    '03-27',
    '04-09',
    '05-01',
    '06-12',
    '07-02',
    '08-21',
    '08-30',
    '11-01',
    '11-02',
    '11-30',
    '12-08',
    '12-24',
    '12-25',
    '12-30',
    '12-31'
  ]);
  assert.equal(holidayOn('2027-02-25').type, 'Special working day');
  assert.equal(holidayOn('2027-03-26').type, 'Regular holiday');
  assert.equal(holidayOn('2027-03-27').type, 'Special non-working day');
});

test('January 1 remains a holiday when navigating across the year boundary', () => {
  for (const year of [2026, 2027, 2028]) {
    const january = monthDays(year - 1 + '-12-31', 1);
    const [first, second] = january.cells.filter(Boolean);
    assert.equal(first, year + '-01-01');
    assert.deepEqual(holidayOn(first), {
      name: 'New Year’s Day',
      scope: 'Philippines',
      type: 'Regular holiday'
    });
    assert.equal(holidayOn(second), undefined);
  }
});

test('July 2 is a recurring local holiday under RA 12062', () => {
  for (const year of [2025, 2026, 2027, 2028]) {
    assert.deepEqual(holidayOn(year + '-07-02'), {
      name: 'Araw ng Pasig',
      scope: 'Pasig City',
      type: 'Special non-working day'
    });
    assert.equal(holidayOn(year + '-07-03'), undefined);
  }
});

test('movable and one-time declarations stay in the correct year', () => {
  assert.equal(holidayOn('2026-03-20').name, 'Eid’l Fitr');
  assert.equal(holidayOn('2026-05-27').name, 'Eid’l Adha');
  for (const day of ['16', '17', '18']) {
    assert.equal(holidayOn('2026-11-' + day).scope, 'Metro Manila');
    assert.equal(holidayOn('2027-11-' + day), undefined);
  }
  assert.equal(holidayOn('2026-04-03').name, 'Good Friday');
  assert.equal(holidayOn('2027-03-26').name, 'Good Friday');
  assert.equal(holidayOn('2027-04-03'), undefined);
});

test('National Heroes Day follows the last Monday in August', () => {
  for (const day of ['2026-08-31', '2027-08-30', '2028-08-28']) {
    assert.equal(holidayOn(day).name, 'National Heroes Day');
  }
  assert.equal(holidayOn('2027-08-31'), undefined);
});
