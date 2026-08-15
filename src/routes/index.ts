// The one place that says what this API is made of.
//
// Adding a resource means writing its folder and adding a line to `children` —
// nothing else in the codebase needs to know it exists.

import { Router, ok, type Handler, type Result } from '../lib/http.ts';
import type { Db, Clock } from '../lib/prisma.ts';
import { BookingService } from './booking/booking.service.ts';
import { BookingRouter } from './booking/booking.route.ts';
import { ScheduleService } from './schedule/schedule.service.ts';
import { ScheduleRouter } from './schedule/schedule.route.ts';

export class AppRouter extends Router {
  private readonly children: Router[];
  private readonly now: Clock;

  constructor(db: Db, now: Clock) {
    super();
    this.now = now;
    this.children = [
      new BookingRouter(new BookingService(db, now)),
      new ScheduleRouter(new ScheduleService(db, now)),
    ];
  }

  protected table(): Record<string, Handler> {
    return {
      'GET /health': () => ok({ ok: true, now: this.now().toISOString() }),
    };
  }

  /** Children first, then this router's own routes, then an honest 404. */
  async handle(
    method: string,
    path: string,
    query: URLSearchParams,
    body: Record<string, unknown>,
  ): Promise<Result> {
    for (const router of [...this.children, this]) {
      const result = await router.dispatch(method, path, query, body);
      if (result) return result;
    }

    return {
      status: 404,
      body: { error: 'not_found', message: `No route for ${method} ${path}`, routes: this.allPaths() },
    };
  }

  /** Every path the API serves. Handy in the 404 body, and the closest thing to docs. */
  allPaths(): string[] {
    return [...this.children.flatMap((child) => child.paths()), ...this.paths()].sort();
  }
}
