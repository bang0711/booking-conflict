import type { Db, Tx, Clock } from '../../lib/prisma.ts';
import { ConflictError, NotFoundError, BadRequestError } from '../../lib/errors.ts';
import { checkBooking, cancellationOutcome, isAfterCutOff, type BookingLike } from '../../rules.ts';
import { parseBookingInput, mergeForMove, formatId, appendReason, type BookingInput } from './booking.utils.ts';

export class BookingService {

  private readonly db: Db;
  private readonly now: Clock;

  constructor(db: Db, now: Clock) {
    this.db = db;
    this.now = now;
  }

  async create(body: Record<string, unknown>) {
    const input = parseBookingInput(body);

    return this.db.$transaction(async (tx) => {
      await this.assertTutorAndRoomExist(tx, input);

      const booking = await this.insert(tx, input);
      return { booking, after_cut_off: isAfterCutOff(booking.date, this.now()) };
    });
  }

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

  async move(id: string, body: Record<string, unknown>) {
    return this.db.$transaction(async (tx) => {
      const original = await this.find(tx, id);
      if (original.supersededById) throw new BadRequestError(`${id} was already moved to ${original.supersededById}`);
      if (original.status === 'cancelled') throw new BadRequestError(`${id} is cancelled; book a new lesson instead`);

      const input = parseBookingInput(mergeForMove(body, original));
      await this.assertTutorAndRoomExist(tx, input);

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

  private async assertTutorAndRoomExist(tx: Tx, input: Pick<BookingInput, 'tutorId' | 'roomId'>) {
    const [tutor, room] = await Promise.all([
      tx.tutor.findUnique({ where: { id: input.tutorId } }),
      tx.room.findUnique({ where: { id: input.roomId } }),
    ]);

    if (!tutor) throw new NotFoundError(`No tutor ${input.tutorId}`);
    if (!room) throw new NotFoundError(`No room ${input.roomId}`);
  }
}
