// The one place that says what this API is made of.
//
// Adding a resource means writing its folder and adding two lines here — nothing
// else in the codebase needs to know it exists.

import { Router } from 'express';
import type { Db, Clock } from '../lib/prisma.ts';
import { BookingService } from './booking/booking.service.ts';
import { bookingRoutes, bookingPaths } from './booking/booking.route.ts';
import { ScheduleService } from './schedule/schedule.service.ts';
import { scheduleRoutes, schedulePaths } from './schedule/schedule.route.ts';

/** Every path the API serves. Used in the 404 body, and the closest thing to docs. */
export const paths = ['GET /health', ...bookingPaths, ...schedulePaths].sort();

export function createRouter(db: Db, now: Clock): Router {
  const router = Router();

  router.get('/health', (_req, res) => {
    res.json({ ok: true, now: now().toISOString() });
  });

  router.use(bookingRoutes(new BookingService(db, now)));
  router.use(scheduleRoutes(new ScheduleService(db, now)));

  return router;
}
