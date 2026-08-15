import { Router } from 'express';
import type { BookingService } from './booking.service.ts';
import { toView } from './booking.utils.ts';

export const bookingPaths = ['POST /bookings', 'POST /bookings/:id/cancel', 'POST /bookings/:id/move'];

export function bookingRoutes(bookings: BookingService): Router {
  const router = Router();

  router.post('/bookings', async (req, res) => {
    const { booking, after_cut_off } = await bookings.create(req.body);
    res.status(201).json({ booking: toView(booking), after_cut_off });
  });

  router.post('/bookings/:id/cancel', async (req, res) => {
    const { booking, ...outcome } = await bookings.cancel(req.params.id!, String(req.body.reason ?? ''));
    res.json({ booking: toView(booking), ...outcome });
  });

  router.post('/bookings/:id/move', async (req, res) => {
    const { moved_from, booking, ...rest } = await bookings.move(req.params.id!, req.body);
    res.status(201).json({ moved_from: toView(moved_from), booking: toView(booking), ...rest });
  });

  return router;
}
