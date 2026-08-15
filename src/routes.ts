// The write path. Every route that changes something goes through checkBooking
// first, inside one transaction, so "check then insert" cannot interleave with
// another request. There is no general update endpoint — see DECISIONS.md.

import { prisma, now } from './db.ts';
import {
  checkBooking,
  cancellationOutcome,
  isAfterCutOff,
  parseHHMM,
  minutesToHHMM,
  endMin,
  holdsSlot,
  type BookingLike,
  type Violation,
} from './rules.ts';

export type Result = { status: number; body: unknown };

const ok = (body: unknown, status = 200): Result => ({ status, body });
const conflict = (violations: Violation[]): Result => ({
  status: 409,
  body: {
    error: 'conflict',
    message: 'This change would break a centre rule, so it was not saved.',
    violations,
  },
});
const badRequest = (message: string): Result => ({ status: 400, body: { error: 'bad_request', message } });
const notFound = (message: string): Result => ({ status: 404, body: { error: 'not_found', message } });

/** Rows that could possibly clash: same date, plus the tutor's other days are irrelevant. */
async function sameDay(date: string, excludeIds: string[] = []): Promise<BookingLike[]> {
  const rows = await prisma.booking.findMany({ where: { date } });
  return rows.filter((r) => !excludeIds.includes(r.id));
}

type BookingInput = {
  date?: unknown;
  start_time?: unknown;
  duration_min?: unknown;
  student?: unknown;
  tutor_id?: unknown;
  room_id?: unknown;
  pair_id?: unknown;
  note?: unknown;
};

function parseInput(body: BookingInput) {
  const str = (v: unknown, field: string): string => {
    if (typeof v !== 'string' || !v.trim()) throw new Error(`${field} is required`);
    return v.trim();
  };
  const date = str(body.date, 'date');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('date must be YYYY-MM-DD');
  const durationMin = Number(body.duration_min);
  if (durationMin !== 60 && durationMin !== 90) throw new Error('duration_min must be 60 or 90');
  return {
    date,
    startMin: parseHHMM(str(body.start_time, 'start_time')),
    durationMin,
    student: str(body.student, 'student'),
    tutorId: str(body.tutor_id, 'tutor_id'),
    roomId: str(body.room_id, 'room_id'),
    pairId: typeof body.pair_id === 'string' && body.pair_id.trim() ? body.pair_id.trim() : null,
    note: typeof body.note === 'string' ? body.note : '',
  };
}

/** Ids stay readable (B0001) rather than uuids: Mai reads them aloud on the phone. */
const nextId = async (tx: Tx): Promise<string> => {
  const count = await tx.booking.count();
  return `B${String(count + 1).padStart(4, '0')}`;
};

type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

export async function createBooking(body: BookingInput): Promise<Result> {
  let input: ReturnType<typeof parseInput>;
  try {
    input = parseInput(body);
  } catch (err) {
    return badRequest((err as Error).message);
  }

  return prisma.$transaction(async (tx) => {
    if (!(await tx.tutor.findUnique({ where: { id: input.tutorId } })))
      return notFound(`No tutor ${input.tutorId}`);
    if (!(await tx.room.findUnique({ where: { id: input.roomId } })))
      return notFound(`No room ${input.roomId}`);

    const candidate: BookingLike = { id: await nextId(tx), status: 'booked', ...input };
    const violations = checkBooking(candidate, await tx.booking.findMany({ where: { date: input.date } }));
    if (violations.length) return conflict(violations);

    const created = await tx.booking.create({ data: { ...candidate, source: 'api', note: input.note } });
    return ok({ booking: view(created), after_cut_off: isAfterCutOff(created.date, now()) }, 201);
  });
}

export async function cancelBooking(id: string, reason: string): Promise<Result> {
  return prisma.$transaction(async (tx) => {
    const booking = await tx.booking.findUnique({ where: { id } });
    if (!booking) return notFound(`No booking ${id}`);
    if (booking.status === 'cancelled') return badRequest(`${id} is already cancelled`);

    const outcome = cancellationOutcome(booking.date, booking.startMin, now());
    const updated = await tx.booking.update({
      where: { id },
      data: {
        status: 'cancelled',
        cancelledAt: now(),
        note: reason ? `${booking.note} | cancelled: ${reason}`.replace(/^ \| /, '') : booking.note,
      },
    });

    return ok({
      booking: view(updated),
      ...outcome,
      after_cut_off: isAfterCutOff(booking.date, now()),
      // The room and the slot are free again; a no-show would not free them.
      frees_slot: true,
    });
  });
}

/**
 * Moving a lesson never edits the old row. It writes a new one and points the old
 * one at it, so the tutor's first message stays recoverable next to the correction.
 */
export async function moveBooking(id: string, body: BookingInput): Promise<Result> {
  return prisma.$transaction(async (tx) => {
    const original = await tx.booking.findUnique({ where: { id } });
    if (!original) return notFound(`No booking ${id}`);
    if (original.supersededById) return badRequest(`${id} was already moved to ${original.supersededById}`);
    if (original.status === 'cancelled') return badRequest(`${id} is cancelled; book a new lesson instead`);

    let input: ReturnType<typeof parseInput>;
    try {
      input = parseInput({
        date: body.date ?? original.date,
        start_time: body.start_time ?? minutesToHHMM(original.startMin),
        duration_min: body.duration_min ?? original.durationMin,
        student: body.student ?? original.student,
        tutor_id: body.tutor_id ?? original.tutorId,
        room_id: body.room_id ?? original.roomId,
        pair_id: body.pair_id ?? original.pairId,
        note: body.note ?? original.note,
      });
    } catch (err) {
      return badRequest((err as Error).message);
    }

    const candidate: BookingLike = { id: await nextId(tx), status: 'booked', ...input };
    // The row being replaced does not clash with its own replacement.
    const existing = (await tx.booking.findMany({ where: { date: input.date } })).filter((b) => b.id !== id);
    const violations = checkBooking(candidate, existing);
    if (violations.length) return conflict(violations);

    const created = await tx.booking.create({ data: { ...candidate, source: 'api', note: input.note } });
    await tx.booking.update({ where: { id }, data: { supersededById: created.id } });

    return ok(
      {
        moved_from: { ...view(original), superseded_by: created.id },
        booking: view(created),
        after_cut_off: isAfterCutOff(created.date, now()),
        tutor_must_be_told: isAfterCutOff(created.date, now()) || isAfterCutOff(original.date, now()),
      },
      201,
    );
  });
}

/** The owner's "open the laptop and see today". One day, grouped by tutor, in order. */
export async function schedule(date: string): Promise<Result> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return badRequest('date must be YYYY-MM-DD');
  const rows = await prisma.booking.findMany({ where: { date }, orderBy: [{ startMin: 'asc' }] });

  const live = rows.filter(holdsSlot);
  const byTutor = new Map<string, unknown[]>();
  for (const b of live) {
    if (!byTutor.has(b.tutorId)) byTutor.set(b.tutorId, []);
    const flags = checkBooking(b, live.filter((o) => o.id !== b.id)).map((v) => v.rule);
    byTutor.get(b.tutorId)!.push({ ...view(b), flags });
  }

  return ok({
    date,
    open: byTutor.size > 0 || rows.length > 0,
    tutors: [...byTutor.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([tutorId, bookings]) => ({ tutor_id: tutorId, count: bookings.length, bookings })),
    cancelled: rows.filter((b) => b.status === 'cancelled').map(view),
    no_shows: rows.filter((b) => b.status === 'no_show').map(view),
  });
}

/**
 * Everything that changed after a given instant — the answer to the tutor's
 * "I get a message, then a correction, and I do not know which one is real".
 */
export async function changes(since: string): Promise<Result> {
  const at = new Date(since);
  if (Number.isNaN(at.getTime())) return badRequest('since must be an ISO timestamp');

  const rows = await prisma.booking.findMany({
    where: { OR: [{ createdAt: { gte: at } }, { cancelledAt: { gte: at } }] },
    orderBy: [{ createdAt: 'asc' }],
  });

  // A row is a replacement if some older row points at it.
  const replacements = new Set(
    (await prisma.booking.findMany({ where: { supersededById: { not: null } } })).map((b) => b.supersededById!),
  );

  return ok({
    since: at.toISOString(),
    now: now().toISOString(),
    changes: rows.map((b) => ({
      ...view(b),
      kind: b.status === 'cancelled' ? 'cancelled' : replacements.has(b.id) ? 'moved' : 'created',
      after_cut_off: isAfterCutOff(b.date, now()),
    })),
  });
}

type Row = Awaited<ReturnType<typeof prisma.booking.findMany>>[number];

function view(b: Row) {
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
    pair_id: b.pairId,
    superseded_by: b.supersededById,
    note: b.note,
  };
}
