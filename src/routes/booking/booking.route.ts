// /bookings — the three things the front desk actually does.
//
// Deliberately no PUT /bookings/:id: a general update would let a caller change a
// lesson silently, which is the exact failure the tutor describes. See DECISIONS.md.

import { Router, ok, type Handler } from '../../lib/http.ts';
import type { BookingService } from './booking.service.ts';
import { toView } from './booking.utils.ts';

export class BookingRouter extends Router {
  private readonly bookings: BookingService;

  constructor(bookings: BookingService) {
    super();
    this.bookings = bookings;
  }

  protected table(): Record<string, Handler> {
    return {
      'POST /bookings': async ({ body }) => {
        const { booking, after_cut_off } = await this.bookings.create(body);
        return ok({ booking: toView(booking), after_cut_off }, 201);
      },

      'POST /bookings/:id/cancel': async ({ params, body }) => {
        const { booking, ...outcome } = await this.bookings.cancel(params.id!, String(body.reason ?? ''));
        return ok({ booking: toView(booking), ...outcome });
      },

      'POST /bookings/:id/move': async ({ params, body }) => {
        const { moved_from, booking, ...rest } = await this.bookings.move(params.id!, body);
        return ok({ moved_from: toView(moved_from), booking: toView(booking), ...rest }, 201);
      },
    };
  }
}
