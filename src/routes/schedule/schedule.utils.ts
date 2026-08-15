import { checkBooking, holdsSlot, type BookingLike } from '../../rules.ts';
import { toView, type BookingRow } from '../booking/booking.utils.ts';

type TutorDay = {
  tutor_id: string;
  count: number;
  bookings: (ReturnType<typeof toView> & { flags: string[] })[];
};

export function groupByTutor(rows: BookingRow[]): TutorDay[] {
  const live = rows.filter(holdsSlot);
  const byTutor = new Map<string, TutorDay['bookings']>();

  for (const booking of live) {
    const others: BookingLike[] = live.filter((o) => o.id !== booking.id);
    const entry = { ...toView(booking), flags: checkBooking(booking, others).map((v) => v.rule) };
    byTutor.set(booking.tutorId, [...(byTutor.get(booking.tutorId) ?? []), entry]);
  }

  return [...byTutor.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([tutor_id, bookings]) => ({ tutor_id, count: bookings.length, bookings }));
}

export function classify(booking: BookingRow, replacementIds: Set<string>): 'created' | 'moved' | 'cancelled' {
  if (booking.status === 'cancelled') return 'cancelled';
  return replacementIds.has(booking.id) ? 'moved' : 'created';
}
