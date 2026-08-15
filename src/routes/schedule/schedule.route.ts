// /schedule and /changes — the two things somebody reads rather than writes.

import { Router, ok, type Handler } from '../../lib/http.ts';
import type { ScheduleService } from './schedule.service.ts';

export class ScheduleRouter extends Router {
  private readonly schedule: ScheduleService;

  constructor(schedule: ScheduleService) {
    super();
    this.schedule = schedule;
  }

  protected table(): Record<string, Handler> {
    return {
      'GET /schedule': async ({ query }) => ok(await this.schedule.day(query.get('date') ?? '')),

      'GET /changes': async ({ query }) =>
        ok(await this.schedule.changes(query.get('since') ?? this.schedule.defaultSince())),
    };
  }
}
