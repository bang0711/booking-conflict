import { startInstant, weekdayOf, localParts, addDays } from './lib/time.ts';

export const TUTOR_DAILY_LIMIT = 6;
const FREE_CANCELLATION_HOURS = 4;
const CUT_OFF_MIN = 16 * 60;
const CLOSED_WEEKDAY = 1;
const MAX_PAIR_SIZE = 2;

export type BookingLike = {
  id: string;
  date: string;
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

export function holdsSlot(b: BookingLike): boolean {
  return b.status !== 'cancelled' && !b.supersededById;
}

export const endMin = (b: BookingLike): number => b.startMin + b.durationMin;

export function overlaps(a: BookingLike, b: BookingLike): boolean {
  return a.date === b.date && a.startMin < endMin(b) && b.startMin < endMin(a);
}

const isClosedDay = (date: string): boolean => weekdayOf(date) === CLOSED_WEEKDAY;

function isSamePair(a: BookingLike, b: BookingLike): boolean {
  return !!a.pairId && a.pairId === b.pairId;
}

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

export function auditAll(bookings: BookingLike[]): Violation[] {
  const found: Violation[] = [];
  for (let i = 0; i < bookings.length; i++) {
    found.push(...checkBooking(bookings[i]!, bookings.slice(0, i)));
  }
  return found;
}

export function cancellationOutcome(date: string, startMin: number, now: Date) {
  const hoursNotice = (startInstant(date, startMin).getTime() - now.getTime()) / 3_600_000;
  const late = hoursNotice < FREE_CANCELLATION_HOURS;
  return {
    late,
    charge: late ? 'full' : 'none',
    tutorPaid: late,
    hoursNotice: Math.round(hoursNotice * 100) / 100,
  };
}

export function isAfterCutOff(bookingDate: string, now: Date): boolean {
  const { date: today, minutes } = localParts(now);
  if (bookingDate <= today) return true; // today or earlier: the tutor is already standing there
  return bookingDate === addDays(today, 1) && minutes >= CUT_OFF_MIN;
}
