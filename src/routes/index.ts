// The one place that says what this API is made of.
//
// Adding a resource means writing its folder and adding a line to `children` —
// nothing else in the codebase needs to know it exists.

import { Router } from 'express';
import { BaseRouter } from '../lib/http.ts';
import type { Db, Clock } from '../lib/prisma.ts';
import { BookingService } from './booking/booking.service.ts';
import { BookingRouter } from './booking/booking.route.ts';
import { ScheduleService } from './schedule/schedule.service.ts';
import { ScheduleRouter } from './schedule/schedule.route.ts';

export class AppRouter extends BaseRouter {
  private readonly children: BaseRouter[];
  private readonly now: Clock;

  constructor(db: Db, now: Clock) {
    super();
    this.now = now;
    this.children = [
      new BookingRouter(new BookingService(db, now)),
      new ScheduleRouter(new ScheduleService(db, now)),
    ];
  }

  /** Every path the API serves. Used in the 404 body. */
  paths(): string[] {
    return [...this.children.flatMap((child) => child.paths()), 'GET /health'].sort();
  }

  build(): Router {
    const router = Router();

    router.get('/health', (_req, res) => {
      res.json({ ok: true, now: this.now().toISOString() });
    });

    for (const child of this.children) router.use(child.build());

    return router;
  }
}
