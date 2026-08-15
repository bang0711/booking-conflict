// Everything the front desk can *do* to a booking.
//
// The service owns the rules and the transaction; it throws ConflictError rather
// than returning a status code, so the same object would work behind a CLI or a
// nightly job. Every write checks and inserts inside one transaction, so
// check-then-insert cannot interleave with a second request.

import type { Db, Tx, Clock } from '../../lib/prisma.ts';
import { ConflictError, NotFoundError, BadRequestError } from '../../lib/errors.ts';
import { checkBooking, cancellationOutcome, isAfterCutOff, type BookingLike } from '../../rules.ts';
import { parseBookingInput, mergeForMove, formatId, appendReason, type BookingInput } from './booking.utils.ts';

export class BookingService {
  // Explicit fields rather than constructor parameter properties: Node runs this
  // TypeScript by stripping types, and a parameter property is not a type.
  private readonly db: Db;
  private readonly now: Clock;

  constructor(db: Db, now: Clock) {
    this.db = db;
    this.now = now;
  }

  /** Creates a booking, or refuses with every rule it would break. */
  async create(body: Record<string, unknown>) {
    const input = parseBookingInput(body);

    return this.db.$transaction(async (tx) => {
      await this.assertTutorAndRoomExist(tx, input);

      const booking = await this.insert(tx, input);
      return { booking, after_cut_off: isAfterCutOff(booking.date, this.now()) };
    });
  }

  /**
   * Cancelling frees the room and the slot; the 4-hour window decides who pays.
   * The row keeps everything it had — this is a state change, not an erasure.
   */
  async cancel(id: string, reason: string) {
    return this.db.$transaction(async (tx) => {
      const booking = await this.find(tx, id);
      if (booking.status === 'cancelled') throw new BadRequestError(`${id} is already cancelled`);

      const outcome = cancellationOutcome(booking.date, booking.startMin, this.now());
      const updated = await tx.booking.update({
        where: { id },
        data: {
          status: 'cancelled',
          cancelledAt: this.now(),
          note: appendReason(booking.note, reason),
        },
      });

      return {
        booking: updated,
        ...outcome,
        after_cut_off: isAfterCutOff(booking.date, this.now()),
        frees_slot: true, // a no-show would not
      };
    });
  }

  /**
   * Moving writes a new row and points the old one at it. Nothing is edited in
   * place, so the message the tutor already got stays readable next to the
   * correction that replaced it.
   */
  async move(id: string, body: Record<string, unknown>) {
    return this.db.$transaction(async (tx) => {
      const original = await this.find(tx, id);
      if (original.supersededById) throw new BadRequestError(`${id} was already moved to ${original.supersededById}`);
      if (original.status === 'cancelled') throw new BadRequestError(`${id} is cancelled; book a new lesson instead`);

      const input = parseBookingInput(mergeForMove(body, original));
      await this.assertTutorAndRoomExist(tx, input);

      // A lesson never conflicts with the version of itself it replaces.
      const replacement = await this.insert(tx, input, [original.id]);
      await tx.booking.update({ where: { id }, data: { supersededById: replacement.id } });

      const mustTell =
        isAfterCutOff(replacement.date, this.now()) || isAfterCutOff(original.date, this.now());

      return {
        moved_from: { ...original, supersededById: replacement.id },
        booking: replacement,
        after_cut_off: isAfterCutOff(replacement.date, this.now()),
        tutor_must_be_told: mustTell,
      };
    });
  }

  /** Check against the day's other lessons, then write. The only place rows are created. */
  private async insert(tx: Tx, input: BookingInput, ignoreIds: string[] = []) {
    const [sameDay, total] = await Promise.all([
      tx.booking.findMany({ where: { date: input.date } }),
      tx.booking.count(),
    ]);

    const existing: BookingLike[] = sameDay.filter((b) => !ignoreIds.includes(b.id));
    const candidate: BookingLike = { id: formatId(total + 1), status: 'booked', ...input };
    const violations = checkBooking(candidate, existing);
    if (violations.length) throw new ConflictError(violations);

    return tx.booking.create({ data: { ...candidate, source: 'api', note: input.note } });
  }

  private async find(tx: Tx, id: string) {
    const booking = await tx.booking.findUnique({ where: { id } });
    if (!booking) throw new NotFoundError(`No booking ${id}`);
    return booking;
  }

  /**
   * Both lookups are issued together, then judged in a fixed order: throwing from
   * inside Promise.all would report whichever query happened to fail first, so a
   * request with a bad tutor *and* a bad room would blame a different one each run.
   */
  private async assertTutorAndRoomExist(tx: Tx, input: Pick<BookingInput, 'tutorId' | 'roomId'>) {
    const [tutor, room] = await Promise.all([
      tx.tutor.findUnique({ where: { id: input.tutorId } }),
      tx.room.findUnique({ where: { id: input.roomId } }),
    ]);

    if (!tutor) throw new NotFoundError(`No tutor ${input.tutorId}`);
    if (!room) throw new NotFoundError(`No room ${input.roomId}`);
  }
}
