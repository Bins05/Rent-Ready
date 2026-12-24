import { peso } from './payments.js';

const labels = {
  or_number: 'OR number',
  paid_cents: 'Total paid',
  reservation_cents: 'Reservation payment',
  total_cents: 'Booking total',
  daily_rate_cents: 'Daily rate',
  contact: 'Contact number',
  single_use: 'Exclusive use',
  gear: 'Equipment',
  price: 'Standard price',
  customer_id: 'Customer record'
};

const capitalize = (text) => text.charAt(0).toUpperCase() + text.slice(1);
const blank = (value) => value == null || (typeof value === 'string' && !value.trim());

function displayValue(key, value, equipment) {
  if (blank(value)) return 'Not recorded';
  if (key.endsWith('_cents') || key === 'price' || key === 'amount') return peso(value / 100);
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (key === 'status' || key === 'role') return capitalize(value);
  if (key === 'gear') {
    return (
      Object.entries(value)
        .map(([id, count]) => {
          const name = equipment.find((item) => item.id === id)?.name || 'Item ' + id.slice(0, 8);
          return name + ' × ' + (count ?? 'Not recorded');
        })
        .join(', ') || 'None'
    );
  }
  return String(value);
}

// Format the stored snapshots only for display. Zero and false are meaningful values.
export function historyLines(before, after, equipment = []) {
  if (!before || !after) {
    const record = after ?? before;
    if (!record) return [];
    if (record.kind && record.amount != null) {
      const receipt = record.receipt
        ? (record.kind === 'Refund' ? 'Reference ' : 'OR #') + record.receipt
        : '';
      return [[record.kind, peso(record.amount / 100), receipt].filter(Boolean).join(' · ')];
    }
    return [record.event_name || record.kind || record.reason].filter(Boolean);
  }

  const lines = [];
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (key === 'revision' || key === 'updated_at') continue;
    const from = before[key],
      to = after[key];
    if (from === to || (blank(from) && blank(to))) continue;
    const label = labels[key] ?? capitalize(key.replaceAll('_', ' '));
    const previous = displayValue(key, from, equipment);
    const current = displayValue(key, to, equipment);
    if (previous !== current) lines.push(`${label} · ${previous} → ${current}`);
  }
  return lines;
}
