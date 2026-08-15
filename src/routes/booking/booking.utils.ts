// Turning untrusted JSON into a booking, and a booking row back into JSON.
// Nothing in here touches the database or decides a rule.

import { BadRequestError } from '../../lib/errors.ts';
import { isIsoDate, minutesToHHMM, parseHHMM } from '../../lib/time.ts';
import { endMin, type BookingLike } from '../../rules.ts';

export type BookingInput = {
  date: string;
  startMin: number;
  durationMin: number;
  student: string;
  tutorId: string;
  roomId: string;
  pairId: string | null;
  note: string;
};

const required = (value: unknown, field: string): string => {
  if (typeof value !== 'string' || !value.trim()) throw new BadRequestError(`${field} is required`);
  return value.trim();
};

/** Strict on the way in: a booking that parses is one the rules can be trusted to judge. */
export function parseBookingInput(body: Record<string, unknown>): BookingInput {
  const date = required(body.date, 'date');
  if (!isIsoDate(date)) throw new BadRequestError('date must be YYYY-MM-DD');

  const durationMin = Number(body.duration_min);
  if (durationMin !== 60 && durationMin !== 90) throw new BadRequestError('duration_min must be 60 or 90');

  let startMin: number;
  try {
    startMin = parseHHMM(required(body.start_time, 'start_time'));
  } catch (err) {
    throw new BadRequestError((err as Error).message);
  }

  return {
    date,
    startMin,
    durationMin,
    student: required(body.student, 'student'),
    tutorId: required(body.tutor_id, 'tutor_id'),
    roomId: required(body.room_id, 'room_id'),
    pairId: typeof body.pair_id === 'string' && body.pair_id.trim() ? body.pair_id.trim() : null,
    note: typeof body.note === 'string' ? body.note : '',
  };
}

/**
 * A move sends only what changes; everything else is inherited from the row being
 * replaced, so a caller cannot blank a field by omitting it.
 */
export function mergeForMove(body: Record<string, unknown>, current: BookingRow): Record<string, unknown> {
  return {
    date: body.date ?? current.date,
    start_time: body.start_time ?? minutesToHHMM(current.startMin),
    duration_min: body.duration_min ?? current.durationMin,
    student: body.student ?? current.student,
    tutor_id: body.tutor_id ?? current.tutorId,
    room_id: body.room_id ?? current.roomId,
    pair_id: body.pair_id ?? current.pairId,
    note: body.note ?? current.note,
  };
}

export type BookingRow = BookingLike & {
  cancelledAt: Date | null;
  note: string;
  source?: string;
  createdAt?: Date;
};

/** The shape the front desk sees: times as clock times, ids as ids. */
export function toView(b: BookingRow) {
  return {
    id: b.id,
    date: b.date,
    start_time: minutesToHHMM(b.startMin),
    end_time: minutesToHHMM(endMin(b)),
    duration_min: b.durationMin,
    student: b.student,
    tutor_id: b.tutorId,
    room_id: b.roomId,
    status: b.status,
    pair_id: b.pairId ?? null,
    superseded_by: b.supersededById ?? null,
    note: b.note,
  };
}

/** Ids stay readable (B0001) rather than uuids: Mai reads them aloud on the phone. */
export const formatId = (sequence: number): string => `B${String(sequence).padStart(4, '0')}`;

/** A cancellation reason is appended, never written over the original note. */
export const appendReason = (note: string, reason: string): string =>
  reason ? `${note} | cancelled: ${reason}`.replace(/^ \| /, '') : note;
