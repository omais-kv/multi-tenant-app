/** Returns true when `value` is a valid IANA timezone recognized by Intl. */
export function isValidIanaTimeZone(value: string): boolean {
  const tz = String(value || '').trim();
  if (!tz) return false;
  try {
    Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

function resolveFormatTimeZone(timeZone?: string | null): string | undefined {
  const tz = String(timeZone || '').trim();
  return tz && isValidIanaTimeZone(tz) ? tz : undefined;
}

/** Calendar day key (YYYY-MM-DD) in the given IANA timezone (falls back to runtime default). */
function calendarDayKey(date: Date, timeZone?: string): string {
  return new Intl.DateTimeFormat('en-CA', {
    ...(timeZone ? { timeZone } : {}),
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

/**
 * Display label for last activity, e.g. `Last active today, 10:20 PM`
 * or `Last active Mar 11, 10:20 PM`, using the workspace/profile timezone.
 */
export function formatLastActiveLabel(
  value: Date | string | null | undefined,
  timeZone?: string | null,
): string | null {
  if (value == null || value === '') return null;

  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;

  const tz = resolveFormatTimeZone(timeZone);
  const time = new Intl.DateTimeFormat('en-US', {
    ...(tz ? { timeZone: tz } : {}),
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(date);

  if (calendarDayKey(date, tz) === calendarDayKey(new Date(), tz)) {
    return `Last active today, ${time}`;
  }

  const day = new Intl.DateTimeFormat('en-US', {
    ...(tz ? { timeZone: tz } : {}),
    month: 'short',
    day: 'numeric',
  }).format(date);

  return `Last active ${day}, ${time}`;
}
