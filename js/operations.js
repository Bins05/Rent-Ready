export const localDate = (stamp) =>
  stamp ? new Date(stamp).toLocaleDateString('sv-SE', { timeZone: 'Asia/Manila' }) : '';
export const timestamp = (stamp) =>
  stamp
    ? new Date(stamp).toLocaleString('en-PH', {
        dateStyle: 'medium',
        timeStyle: 'short',
        timeZone: 'Asia/Manila'
      })
    : 'Opening balance';
export const shift = (day, n) =>
  new Date(Date.parse(day + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
export const weekStart = (day) => shift(day, -new Date(day).getUTCDay());
export const active = (b) => !b.archived && ['Pending', 'Confirmed'].includes(b.status);

// Keep the schedule intact when a contact leaves the directory.
// Only current, linked bookings contribute to dashboard money figures.
export function linkedBookings(bookings, customers) {
  const ids = new Set(customers.filter((c) => !c.archived).map((c) => c.id));
  return bookings.filter((b) => !b.archived && b.customerId && ids.has(b.customerId));
}

export function dashboardBookings(bookings, customers) {
  const current = bookings.filter((b) => !b.archived);
  const valueCents = linkedBookings(current, customers).reduce(
    (sum, b) => (b.status === 'Confirmed' || b.status === 'Completed' ? sum + b.totalCents : sum),
    0
  );
  return { current, valueCents };
}

export function dashboardCollections({ bookings, customers, receipts, failed = [] }, today) {
  if (failed.some((name) => ['bookings', 'customers', 'receipts', 'connection'].includes(name)))
    return null;
  const ids = new Set(linkedBookings(bookings, customers).map((b) => b.id));
  let todayCents = 0;
  const byMonth = new Map();
  for (const r of receipts) {
    if (!r.recorded || !ids.has(r.booking)) continue;
    const date = localDate(r.recorded);
    if (date === today) todayCents += r.amount;
    const month = date.slice(0, 7);
    byMonth.set(month, (byMonth.get(month) ?? 0) + r.amount);
  }
  return { todayCents, byMonth };
}

export const slot = (b) =>
  b.start === '00:00' && b.end === '24:00' ? 'All day' : b.start + ' – ' + b.end;
export const overlaps = (a, b) => a.start < b.end && a.end > b.start;
export function reserved(rows, id, start = '00:00', end = '24:00') {
  const busy = rows.filter(
    (b) => active(b) && !b.returned && b.gear[id] && overlaps(b, { start, end })
  );
  return Math.max(
    0,
    ...busy.map((b) =>
      busy.reduce((n, r) => n + (r.start <= b.start && r.end > b.start ? r.gear[id] : 0), 0)
    )
  );
}
export const total = (rows) => rows.reduce((n, r) => n + r.amount, 0);
export function paymentState(b, rows) {
  if (b.totalCents === 0 && !rows.length) return 'No charge';
  if (b.paidCents === null) return 'Not recorded';
  if (b.paidCents === 0 && rows.some((r) => r.amount < 0)) return 'Refunded';
  if (b.paidCents === b.totalCents) return 'Fully paid';
  return b.paidCents ? 'Partial' : 'Unpaid';
}
export function period(day, mode) {
  if (mode === 'All dates') return { start: null, end: null };
  const start =
    mode === 'Week'
      ? weekStart(day)
      : mode === 'Month'
        ? day.slice(0, 7) + '-01'
        : mode === 'Year'
          ? day.slice(0, 4) + '-01-01'
          : day;
  const end =
    mode === 'Week'
      ? shift(start, 6)
      : mode === 'Month'
        ? new Date(Date.UTC(+day.slice(0, 4), +day.slice(5, 7), 0)).toISOString().slice(0, 10)
        : mode === 'Year'
          ? day.slice(0, 4) + '-12-31'
          : day;
  return { start, end };
}
export function sharedRemaining(rows, venue, start, end, id) {
  if (!venue?.occupancy_limit || venue.single_use || !start || !end || start >= end) return null;
  const busy = rows.filter(
    (b) => b.id !== id && b.facility === venue.name && active(b) && overlaps(b, { start, end })
  );
  if (busy.some((b) => !b.guests)) return 0;
  const peak = Math.max(
    0,
    ...busy.map((b) =>
      busy.reduce((n, r) => n + (r.start <= b.start && b.start < r.end ? r.guests : 0), 0)
    )
  );
  return venue.occupancy_limit - peak;
}

export const tooEarly = (date, end, now = Date.now()) => {
  if (!date || !end) return false;
  const midnight = ['00:00', '24:00'].includes(end);
  const finish = midnight ? shift(date, 1) + 'T00:00' : date + 'T' + end;
  return Date.parse(finish + ':00+08:00') > now;
};

export const unresolved = (b) =>
  b.status !== 'Cancelled' &&
  b.totalCents > 0 &&
  (b.paidCents === null || b.paidCents < b.totalCents);

export function matchingCustomer(rows, { name, email, phone }, id) {
  const clean = (value) => (value || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const digits = (value) => (value || '').replace(/\D/g, '');
  return rows.find(
    (c) =>
      c.id !== id &&
      clean(c.name) === clean(name) &&
      ((clean(email) && clean(c.email) === clean(email)) ||
        (digits(phone) && digits(c.phone) === digits(phone)) ||
        (!clean(email) && !digits(phone) && !clean(c.email) && !digits(c.phone)))
  );
}

function inPeriod(day, start, end) {
  return Boolean(day) && (!start || day >= start) && (!end || day <= end);
}

// The schedule and event reports follow the booked date, including reschedules.
export function bookingsInPeriod(bookings, { start, end }, archived = false) {
  return bookings.filter(
    (b) => Boolean(b.archived) === archived && inPeriod(b.rawDate, start, end)
  );
}

export function facilitySummary(venues, bookings) {
  const groups = new Map(venues.map((v) => [v.name, []]));
  for (const b of bookings) {
    const name = b.facility || 'Unspecified';
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name).push(b);
  }
  const summarize = (name, entries) => ({
    name,
    count: entries.length,
    cancelled: entries.filter((b) => b.status === 'Cancelled').length,
    guests: entries.reduce((n, b) => n + (b.status === 'Cancelled' ? 0 : b.guests || 0), 0),
    paidCents: entries.reduce((n, b) => n + (b.paidCents ?? 0), 0),
    unverified: entries.filter((b) => b.paidCents == null && b.totalCents > 0).length
  });
  return {
    facilities: Array.from(groups, ([name, entries]) => summarize(name, entries)),
    totals: summarize('All facilities', bookings)
  };
}

export function reportData(kind, start, end, state, cashier = {}) {
  const rows = bookingsInPeriod(state.bookings, { start, end }, kind === 'Archived balances');
  // The receipt ledger keeps its own Manila payment dates, including archived bookings.
  const receipts = state.receipts.filter((r) => inPeriod(localDate(r.recorded), start, end));
  const byId = new Map(state.bookings.map((b) => [b.id, b]));
  const ref = (id) => byId.get(id)?.reference || '';
  const employee = (id) => state.employees.find((e) => e.userId === id)?.name || 'Former staff';
  if (kind === 'Daily reconciliation') {
    const deposits = total(receipts.filter((r) => r.kind === 'Reservation'));
    const payments = total(receipts.filter((r) => r.kind === 'Payment'));
    const refunds = -total(receipts.filter((r) => r.amount < 0)) || 0;
    const comparison = (label, system, actual) => [
      label,
      '',
      '',
      system / 100,
      actual == null ? 'Not entered' : actual / 100,
      actual == null ? 'Check' : (system - actual) / 100
    ];
    return [
      ['Entry', 'Booking', 'OR / refund ref.', 'System PHP', 'Cashier PHP', 'Difference PHP'],
      ...receipts.map((r) => [
        r.kind,
        ref(r.booking),
        r.receipt || 'Missing',
        r.amount / 100,
        '',
        ''
      ]),
      ['Reservation payments', '', '', deposits / 100, '', ''],
      ['Other payments', '', '', payments / 100, '', ''],
      comparison('Gross receipts', deposits + payments, cashier.gross),
      comparison('Refunds issued', refunds, cashier.refunds),
      comparison(
        'Net collections',
        total(receipts),
        cashier.gross == null || cashier.refunds == null ? null : cashier.gross - cashier.refunds
      )
    ];
  }
  if (kind === 'Staff transactions') {
    const byStaff = new Map();
    for (const receipt of receipts) {
      if (!byStaff.has(receipt.actor)) byStaff.set(receipt.actor, []);
      byStaff.get(receipt.actor).push(receipt);
    }
    const summary = (name, entries) => [
      name,
      entries.length,
      total(entries.filter((r) => r.amount > 0)) / 100,
      -total(entries.filter((r) => r.amount < 0)) / 100 || 0,
      total(entries) / 100
    ];
    return [
      ['Staff', 'Transactions', 'Collected PHP', 'Refunded PHP', 'Net PHP'],
      ...Array.from(byStaff, ([id, entries]) => summary(employee(id), entries)),
      summary('All staff', receipts)
    ];
  }
  if (kind === 'Collections')
    return [
      ['Recorded', 'Reference', 'Facility', 'Staff', 'Type', 'OR', 'Refund ref.', 'Method', 'PHP'],
      ...receipts.map((r) => [
        timestamp(r.recorded),
        ref(r.booking),
        byId.get(r.booking)?.facility || r.facility || 'Unspecified',
        employee(r.actor),
        r.kind,
        r.amount > 0 ? r.receipt || 'Missing' : '',
        r.amount < 0 ? r.receipt || 'Missing' : '',
        r.method,
        r.amount / 100
      ]),
      ['Net collections', '', '', '', '', '', '', '', total(receipts) / 100]
    ];
  if (kind === 'Facilities') {
    const { facilities, totals } = facilitySummary(state.venues, rows);
    const line = (g) => [g.name, g.count, g.cancelled, g.guests, g.paidCents / 100, g.unverified];
    return [
      ['Facility', 'Bookings', 'Cancelled', 'Guests', 'Recorded paid PHP', 'Unverified payments'],
      ...facilities.map(line),
      line(totals)
    ];
  }
  if (kind === 'Equipment')
    return [
      ['Equipment', 'Bookings', 'Units assigned', 'Damaged now', 'Missing now'],
      ...state.equipment.map((i) => {
        const used = rows.filter((b) => b.gear[i.id] && b.status !== 'Cancelled');
        return [
          i.name,
          used.length,
          used.reduce((n, b) => n + b.gear[i.id], 0),
          i.damaged,
          i.missing
        ];
      })
    ];
  const results = rows.filter((b) =>
    kind === 'Cancelled'
      ? b.status === 'Cancelled'
      : ['Outstanding', 'Archived balances'].includes(kind)
        ? unresolved(b)
        : true
  );
  const finance = state.role === 'admin' && kind !== 'Cancelled';
  return [
    [
      'Reference',
      'Date',
      'Time',
      'Facility',
      'Event',
      'Guests',
      'Customer',
      'Status',
      ...(finance ? ['Total PHP', 'Paid PHP', 'Due PHP'] : [])
    ],
    ...results.map((b) => [
      b.reference,
      b.rawDate,
      slot(b),
      b.facility || 'Unspecified',
      b.name || '',
      b.guests ?? '',
      b.customer,
      b.status,
      ...(finance
        ? [
            b.total,
            b.paidCents === null ? 'Not recorded' : b.paidCents / 100,
            b.status === 'Cancelled'
              ? '-'
              : b.totalCents === 0
                ? 0
                : b.paidCents === null
                  ? 'Not recorded'
                  : (b.totalCents - b.paidCents) / 100
          ]
        : [])
    ])
  ];
}
