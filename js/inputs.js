// HTML text and quoted attributes only. Prefer textContent for plain text.
export const escapeHtml = (value) =>
  String(value ?? '').replace(
    /[&<>'"]/g,
    (character) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' })[character]
  );

// Only transport fields belonging to the booking form. Payment amounts, equipment,
// IDs and quick actions are supplied separately by the relevant workflow.
export function bookingFields(values) {
  const fields = [
    'name',
    'customerId',
    'customer',
    'customerEmail',
    'phone',
    'facility',
    'date',
    'start',
    'guests',
    'status',
    'remarks',
    'method',
    'receipt'
  ];
  return Object.fromEntries(
    fields.filter((key) => Object.hasOwn(values, key)).map((key) => [key, values[key]])
  );
}
