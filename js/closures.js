import { shift } from './operations.js';

export function closureFor(rows, day, facility) {
  return rows.find(
    (c) => day >= c.starts && day <= c.ends && (!c.facility || c.facility === facility)
  );
}

// Empty calendar filters include every venue. A null closure facility covers the park.
export function closuresOn(rows, day, filter = '') {
  return rows.filter(
    (c) => day >= c.starts && day <= c.ends && (!filter || !c.facility || c.facility === filter)
  );
}

export function closureLabel(rows, venues, filter = '') {
  if (!rows.length) return '';
  if (filter || rows.some((c) => !c.facility)) return 'Closed';
  const closed = new Set(rows.map((c) => c.facility));
  return venues.length && venues.every((v) => closed.has(v.name)) ? 'Closed' : 'Partial';
}

export function bookingClosure(rows, day, facility, count = 1, interval = 'weekly') {
  if (!day || !rows.length) return;
  // Match the database's limit and daily/weekly recurrence rules.
  for (let i = 0; i < Math.min(count, 12); i++) {
    const date = i ? shift(day, i * (interval === 'daily' ? 1 : 7)) : day;
    const closure = closureFor(rows, date, facility);
    if (closure) return { date, closure };
  }
}
