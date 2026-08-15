// Clock and calendar helpers, shared by the rules, the importer and the views.
//
// The centre works in wall-clock time in one city, so bookings store a local date
// and minutes-from-midnight. These functions are the only place that turns that
// into an instant.

export const TIMEZONE_OFFSET_HOURS = 7; // Asia/Ho_Chi_Minh, no DST

export const minutesToHHMM = (min: number): string =>
  `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;

export function parseHHMM(value: string): number {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value);
  if (!m) throw new Error(`start_time must be HH:MM, got ${JSON.stringify(value)}`);
  return Number(m[1]) * 60 + Number(m[2]);
}

/** Weekday of a YYYY-MM-DD local date. Parsed as UTC so the host clock cannot shift it. */
export const weekdayOf = (date: string): number => new Date(`${date}T00:00:00Z`).getUTCDay();

export const isIsoDate = (value: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(value);

/** The instant a lesson starts, in the centre's timezone. */
export function startInstant(date: string, startMin: number): Date {
  return new Date(`${date}T${minutesToHHMM(startMin)}:00+0${TIMEZONE_OFFSET_HOURS}:00`);
}

/** The centre's local view of an instant: its date and minutes past midnight. */
export function localParts(at: Date): { date: string; minutes: number } {
  const shifted = new Date(at.getTime() + TIMEZONE_OFFSET_HOURS * 3_600_000);
  return {
    date: shifted.toISOString().slice(0, 10),
    minutes: shifted.getUTCHours() * 60 + shifted.getUTCMinutes(),
  };
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
