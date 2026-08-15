// Every rule that needs to look at more than one row.
//
// These are pure functions over a list of bookings, deliberately: the same code
// checks a write on the way in (src/routes.ts) and audits the spreadsheet export
// on the way in from the CSV (src/seed.ts). If the audit and the API could drift,
// the audit would stop being evidence.

export const TUTOR_DAILY_LIMIT = 6; // brief: "no tutor may be given more than 6 bookings in a single day"
export const FREE_CANCELLATION_HOURS = 4; // brief: free up to 4 hours before the start
export const CUT_OFF_MIN = 16 * 60; // brief: tomorrow's schedule is final at 16:00 today
export const CLOSED_WEEKDAY = 1; // Monday. The centre teaches Tuesday to Sunday.
export const MAX_PAIR_SIZE = 2; // an exam pair is two students, not a class

export type BookingLike = {
  id: string;
  date: string; // YYYY-MM-DD, local
  startMin: number;
  durationMin: number;
  student: string;
  tutorId: string;
  roomId: string;
  status: string;
  supersededById?: string | null;
  pairId?: string | null;
};

export type Violation = {
  rule:
    | 'centre_closed'
    | 'tutor_double_booked'
    | 'room_double_booked'
    | 'student_double_booked'
    | 'tutor_daily_limit'
    | 'pair_too_large';
  message: string;
  bookingId: string;
  conflictingIds: string[];
};

/** A cancelled lesson frees the room and the slot. A no-show frees neither. */
export function holdsSlot(b: BookingLike): boolean {
  return b.status !== 'cancelled' && !b.supersededById;
}

export const endMin = (b: BookingLike): number => b.startMin + b.durationMin;

/** Half-open intervals: a 10:00-11:00 lesson does not clash with an 11:00 start. */
export function overlaps(a: BookingLike, b: BookingLike): boolean {
  return a.date === b.date && a.startMin < endMin(b) && b.startMin < endMin(a);
}

/** Weekday of a YYYY-MM-DD local date. Parsed as UTC so the host clock cannot shift it. */
export function weekdayOf(date: string): number {
  return new Date(`${date}T00:00:00Z`).getUTCDay();
}

export const isClosedDay = (date: string): boolean => weekdayOf(date) === CLOSED_WEEKDAY;

/** The instant a lesson starts, in the centre's timezone. */
export function startInstant(date: string, startMin: number): Date {
  const h = String(Math.floor(startMin / 60)).padStart(2, '0');
  const m = String(startMin % 60).padStart(2, '0');
  return new Date(`${date}T${h}:${m}:00+07:00`);
}

export const minutesToHHMM = (min: number): string =>
  `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;

export function parseHHMM(value: string): number {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value);
  if (!m) throw new Error(`start_time must be HH:MM, got ${JSON.stringify(value)}`);
  return Number(m[1]) * 60 + Number(m[2]);
}

/**
 * Two lessons may share a tutor and a room only when they are the same exam pair.
 * The receptionist does this most weeks and the centre is paid for it; the owner's
 * "never again" is about the *accidental* double booking. DECISIONS.md Q1.
 */
function isSamePair(a: BookingLike, b: BookingLike): boolean {
  return !!a.pairId && a.pairId === b.pairId;
}

/**
 * Check one booking against the ones already on the books.
 * `existing` should exclude the booking itself (and, when moving, the row being
 * superseded — a lesson never conflicts with the version of itself it replaces).
 */
export function checkBooking(candidate: BookingLike, existing: BookingLike[]): Violation[] {
  const found: Violation[] = [];
  const live = existing.filter(holdsSlot);

  if (isClosedDay(candidate.date)) {
    found.push({
      rule: 'centre_closed',
      message: `The centre is closed on Mondays; ${candidate.date} is a Monday.`,
      bookingId: candidate.id,
      conflictingIds: [],
    });
  }

  if (holdsSlot(candidate)) {
    const clashing = live.filter((b) => overlaps(candidate, b));

    const tutorClash = clashing.filter((b) => b.tutorId === candidate.tutorId && !isSamePair(candidate, b));
    if (tutorClash.length) {
      found.push({
        rule: 'tutor_double_booked',
        message: `Tutor ${candidate.tutorId} is already teaching at that time.`,
        bookingId: candidate.id,
        conflictingIds: tutorClash.map((b) => b.id),
      });
    }

    const roomClash = clashing.filter((b) => b.roomId === candidate.roomId && !isSamePair(candidate, b));
    if (roomClash.length) {
      found.push({
        rule: 'room_double_booked',
        message: `Room ${candidate.roomId} is already in use at that time.`,
        bookingId: candidate.id,
        conflictingIds: roomClash.map((b) => b.id),
      });
    }

    // A student is never in two places at once, pair or no pair — the pair is two
    // *different* students sharing a tutor.
    const studentClash = clashing.filter((b) => b.student === candidate.student);
    if (studentClash.length) {
      found.push({
        rule: 'student_double_booked',
        message: `${candidate.student} is already booked at that time.`,
        bookingId: candidate.id,
        conflictingIds: studentClash.map((b) => b.id),
      });
    }

    if (candidate.pairId) {
      const pairMembers = live.filter((b) => b.pairId === candidate.pairId);
      if (pairMembers.length + 1 > MAX_PAIR_SIZE) {
        found.push({
          rule: 'pair_too_large',
          message: `An exam pair holds ${MAX_PAIR_SIZE} students; this would make ${pairMembers.length + 1}.`,
          bookingId: candidate.id,
          conflictingIds: pairMembers.map((b) => b.id),
        });
      }
    }

    const sameDay = live.filter((b) => b.date === candidate.date && b.tutorId === candidate.tutorId);
    if (sameDay.length + 1 > TUTOR_DAILY_LIMIT) {
      found.push({
        rule: 'tutor_daily_limit',
        message: `Tutor ${candidate.tutorId} would have ${sameDay.length + 1} bookings on ${candidate.date}; the limit is ${TUTOR_DAILY_LIMIT}.`,
        bookingId: candidate.id,
        conflictingIds: sameDay.map((b) => b.id),
      });
    }
  }

  return found;
}

/** Audit a whole set of rows against each other. Used on the spreadsheet import. */
export function auditAll(bookings: BookingLike[]): Violation[] {
  const found: Violation[] = [];
  for (let i = 0; i < bookings.length; i++) {
    // Check each row against the rows before it, so a clashing pair is reported
    // once rather than twice.
    found.push(...checkBooking(bookings[i]!, bookings.slice(0, i)));
  }
  return found;
}

export type CancellationOutcome = {
  late: boolean;
  charge: 'full' | 'none';
  tutorPaid: boolean;
  hoursNotice: number;
};

/**
 * A family may cancel free of charge up to 4 hours before the lesson starts.
 * Inside that window the lesson is charged in full and the tutor is still paid.
 * Whether a *tutor's* cancellation should charge the family is an open question
 * for the owner — see DECISIONS.md Q3 — so this is deliberately blind to reason.
 */
export function cancellationOutcome(
  date: string,
  startMin: number,
  now: Date,
): CancellationOutcome {
  const hoursNotice = (startInstant(date, startMin).getTime() - now.getTime()) / 3_600_000;
  const late = hoursNotice < FREE_CANCELLATION_HOURS;
  return {
    late,
    charge: late ? 'full' : 'none',
    tutorPaid: late,
    hoursNotice: Math.round(hoursNotice * 100) / 100,
  };
}

/** True if this change lands after the tutor was already told what tomorrow looks like. */
export function isAfterCutOff(bookingDate: string, now: Date): boolean {
  const local = new Date(now.getTime() + 7 * 3_600_000); // Asia/Ho_Chi_Minh, no DST
  const today = local.toISOString().slice(0, 10);
  const nowMin = local.getUTCHours() * 60 + local.getUTCMinutes();
  if (bookingDate < today) return true; // today or earlier: the tutor is already standing there
  if (bookingDate === today) return true;
  const tomorrow = new Date(`${today}T00:00:00Z`);
  tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
  const isTomorrow = bookingDate === tomorrow.toISOString().slice(0, 10);
  return isTomorrow && nowMin >= CUT_OFF_MIN;
}
