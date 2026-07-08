// Time helpers pinned to America/New_York. The scheduler fires on UTC cron
// at two candidate times; these decide which firing is 9 PM Sunday Eastern.
const TZ = 'America/New_York';
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function easternParts(date = new Date()) {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: TZ,
    hour12: false,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    weekday: 'short',
  });
  const parts = {};
  for (const p of fmt.formatToParts(date)) parts[p.type] = p.value;
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour: Number(parts.hour) % 24,
    minute: Number(parts.minute),
    weekday: parts.weekday,
  };
}

export function isSundayNinePmEastern(date = new Date()) {
  const p = easternParts(date);
  return p.weekday === 'Sun' && p.hour === 21;
}

export function easternDateString(date = new Date()) {
  const p = easternParts(date);
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}

// The Monday this batch belongs to. Sunday rolls forward to tomorrow (the
// batch generated Sunday night is Monday's queue); any other day maps back
// to the Monday of the current week.
export function weekKeyFor(date = new Date()) {
  const p = easternParts(date);
  const idx = DAYS.indexOf(p.weekday);
  const noonUtc = Date.UTC(p.year, p.month - 1, p.day, 12);
  const offsetDays = idx === 0 ? 1 : 1 - idx;
  const monday = new Date(noonUtc + offsetDays * 86400000);
  return monday.toISOString().slice(0, 10);
}
