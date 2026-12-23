import { test } from 'node:test';
import assert from 'node:assert/strict';
import { monthDays } from '../js/month.js';
test('real month lengths and weekday positions', () => {
  for (const [date, start, count] of [
    ['2024-02-29', 4, 29],
    ['2026-02-01', 0, 28],
    ['2026-12-23', 2, 31],
    ['2026-08-31', 6, 31],
    ['2026-11-01', 0, 30]
  ]) {
    const { cells } = monthDays(date);
    assert.equal(cells.length % 7, 0);
    assert.equal(cells.filter(Boolean).length, count);
    assert.equal(cells[start], date.slice(0, 7) + '-01');
    assert.equal(cells[start + count - 1], date.slice(0, 7) + '-' + count);
  }
});
test('year boundaries', () => {
  assert.equal(monthDays('2026-12-31', 1).prefix, '2027-01');
  assert.equal(monthDays('2027-01-01', -1).prefix, '2026-12');
});
