import { active, period, localDate, slot } from './operations.js';
import { escapeHtml as esc } from './inputs.js';

export function official(state) {
  const training = new Set(state.bookings.filter((b) => b.training).map((b) => b.id));
  return {
    ...state,
    bookings: state.bookings.filter((b) => !b.training),
    receipts: state.receipts.filter((r) => !training.has(r.booking))
  };
}
export function windowStats(state, date, mode) {
  const { start, end } = period(date, mode);
  const inside = (d) => d >= start && d <= end;
  const data = official(state);
  const rows = data.bookings.filter(
    (b) => !b.archived && inside(b.rawDate) && b.status !== 'Cancelled'
  );
  const currentCustomers = new Set(data.customers.filter((c) => !c.archived).map((c) => c.id));
  const ids = new Set(
    data.bookings.filter((b) => !b.archived && currentCustomers.has(b.customerId)).map((b) => b.id)
  );
  const collected = data.receipts.reduce(
    (n, r) => n + (ids.has(r.booking) && inside(localDate(r.recorded)) ? r.amount : 0),
    0
  );
  const minutes = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  const hours = (Date.parse(end) - Date.parse(start) + 86400000) / 3600000;
  const utilization = data.venues
    .map((v) => {
      const ranges = rows
        .filter((b) => b.facility === v.name)
        .map((b) => [
          (Date.parse(b.rawDate) - Date.parse(start)) / 60000 + minutes(b.start),
          (Date.parse(b.rawDate) - Date.parse(start)) / 60000 + minutes(b.end)
        ])
        .sort((a, b) => a[0] - b[0]);
      let last = 0,
        used = 0;
      for (const [a, b] of ranges) {
        used += Math.max(0, b - Math.max(last, a));
        last = Math.max(last, b);
      }
      return {
        name: v.name,
        count: ranges.length,
        hours: used / 60,
        percent: (used * 100) / (60 * hours)
      };
    })
    .sort((a, b) => b.hours - a.hours);
  return { start, end, count: rows.length, collected, utilization };
}
export function timeline(venues, bookings, closures, day, filter) {
  return `<div class="time-chart"><div class="axis"><span>00</span><span>06</span><span>12</span><span>18</span><span>24</span></div>${venues
    .filter((v) => !filter || v.name === filter)
    .map((v) => {
      const closed = closures.find(
        (c) => (!c.facility || c.facility === v.name) && day >= c.starts && day <= c.ends
      );
      const rows = bookings.filter((b) => active(b) && b.rawDate === day && b.facility === v.name);
      const x = (t) => (parseInt(t) * 60 + Number(t.slice(3, 5))) / 6;
      return `<div><strong>${esc(v.name)}</strong><small>${closed ? 'Closed · ' + esc(closed.reason) : rows.length ? rows.map(slot).join(' · ') + (v.single_use ? '' : ' · Shared') : 'Open'}</small>
  <svg viewBox="0 0 240 7" role="img" aria-label="Reserved hours" preserveAspectRatio="none"><rect width="240" height="7" rx="2" fill="var(--line)"/>${closed ? '<rect width="240" height="7" fill="var(--danger)"/>' : rows.map((b) => `<rect x="${x(b.start)}" width="${x(b.end) - x(b.start)}" height="7" rx="1" fill="var(--brand)"/>`).join('')}<path d="M60 0v7M120 0v7M180 0v7" stroke="var(--surface)"/></svg></div>`;
    })
    .join('')}</div>`;
}
export function checkPassword(value) {
  if (
    value.trim().length < 14 ||
    new TextEncoder().encode(value).length > 72 ||
    new Set(value.toLowerCase()).size < 6
  )
    throw Error('Use a longer, varied passphrase of at least 14 characters and at most 72 bytes.');
}
export function rollup(state, year) {
  const data = official(state);
  const lines = Array.from({ length: 12 }, (_, i) => {
    const label = year + '-' + String(i + 1).padStart(2, '0');
    const entries = data.receipts.filter((r) => localDate(r.recorded).startsWith(label));
    const gross = entries.reduce((n, r) => n + Math.max(0, r.amount), 0),
      refunds = entries.reduce((n, r) => n - Math.min(0, r.amount), 0);
    return [label, gross, refunds, gross - refunds];
  });
  const totals = ['Year', ...[1, 2, 3].map((i) => lines.reduce((n, r) => n + r[i], 0))];
  return [
    ['Month', 'Collected PHP', 'Refunded PHP', 'Net PHP'],
    ...[...lines, totals].map(([label, ...amounts]) => [label, ...amounts.map((n) => n / 100)])
  ];
}
