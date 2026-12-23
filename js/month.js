export const parkToday = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Manila' });
export function monthDays(date, offset = 0) {
  const [year, month] = date.split('-').map(Number);
  const first = new Date(Date.UTC(year, month - 1 + offset, 1));
  const last = new Date(Date.UTC(year, month + offset, 0));
  const prefix = first.toISOString().slice(0, 7);
  return {
    prefix,
    label: first.toLocaleDateString('en-PH', { month: 'long', year: 'numeric', timeZone: 'UTC' }),
    cells: Array.from(
      { length: Math.ceil((first.getUTCDay() + last.getUTCDate()) / 7) * 7 },
      (_, i) => {
        const day = i - first.getUTCDay() + 1;
        return day < 1 || day > last.getUTCDate()
          ? null
          : prefix + '-' + String(day).padStart(2, '0');
      }
    )
  };
}
