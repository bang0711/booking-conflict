// Shaping a day for someone who has to read it, not query it.

import { checkBooking, holdsSlot, type BookingLike } from '../../rules.ts';
import { toView, type BookingRow } from '../booking/booking.utils.ts';

export type TutorDay = {
  tutor_id: string;
  count: number;
  bookings: (ReturnType<typeof toView> & { flags: string[] })[];
};

/**
 * The owner's "see today": one block per tutor, in time order, with any rule the
 * lesson breaks attached to it. Existing rows are shown and flagged, never hidden —
 * the week the centre actually ran contains clashes, and pretending otherwise is
 * how the spreadsheet got here.
 */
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

export type ChangeKind = 'created' | 'moved' | 'cancelled';

export function classify(booking: BookingRow, replacementIds: Set<string>): ChangeKind {
  if (booking.status === 'cancelled') return 'cancelled';
  return replacementIds.has(booking.id) ? 'moved' : 'created';
}
