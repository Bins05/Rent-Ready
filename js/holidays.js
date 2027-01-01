// Use the Manila calendar key directly. No time-of-day or browser timezone conversion.
const regular = 'Regular holiday';
const special = 'Special non-working day';
const ph = (name, type = regular) => ({ name, type, scope: 'Philippines' });

const annual = {
  '01-01': ph('New Year’s Day'),
  '04-09': ph('Araw ng Kagitingan'),
  '05-01': ph('Labor Day'),
  '06-12': ph('Independence Day'),
  '08-21': ph('Ninoy Aquino Day', special),
  '11-01': ph('All Saints’ Day', special),
  '11-30': ph('Bonifacio Day'),
  '12-08': {
    ...ph('Feast of the Immaculate Conception', special),
    shortName: 'Immaculate Conception'
  },
  '12-25': ph('Christmas Day'),
  '12-30': ph('Rizal Day'),
  '12-31': ph('Last Day of the Year', special)
};

// RA 12062, effective after July 2024.
const pasigDay = { name: 'Araw ng Pasig', type: special, scope: 'Pasig City' };
const summit = { name: 'ASEAN Summit', type: special, scope: 'Metro Manila' };

// Keep year-specific declarations here. Only add Eid dates once proclaimed.
// Proclamations 1006 (2026), 1427 (2027), 1189, 1264 and 1447 (2026 additions).
const declared = {
  '2026-02-17': ph('Chinese New Year', special),
  '2026-03-20': ph('Eid’l Fitr'),
  '2026-04-02': ph('Maundy Thursday'),
  '2026-04-03': ph('Good Friday'),
  '2026-04-04': ph('Black Saturday', special),
  '2026-05-27': ph('Eid’l Adha'),
  '2026-11-16': summit,
  '2026-11-17': summit,
  '2026-11-18': summit,
  '2027-02-06': ph('Chinese New Year', special),
  '2027-03-25': ph('Maundy Thursday'),
  '2027-03-26': ph('Good Friday'),
  '2027-03-27': ph('Black Saturday', special)
};
const annualProclamations = {
  '02-25': {
    ...ph('EDSA People Power Revolution Anniversary', 'Special working day'),
    shortName: 'EDSA Day'
  },
  '11-02': ph('All Souls’ Day', special),
  '12-24': ph('Christmas Eve', special)
};

export function holidayOn(date) {
  const year = Number(date.slice(0, 4));
  const day = date.slice(5);
  if (declared[date]) return declared[date];
  if (day === '07-02' && year >= 2025) return pasigDay;
  // National Heroes Day is the last Monday in August.
  if (day >= '08-25' && day <= '08-31' && new Date(date).getUTCDay() === 1)
    return ph('National Heroes Day');
  if (year === 2026 || year === 2027) return annualProclamations[day] || annual[day];
  return annual[day];
}
