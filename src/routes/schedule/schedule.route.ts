// /schedule and /changes — the two things somebody reads rather than writes.

import { Router } from 'express';
import { BaseRouter } from '../../lib/http.ts';
import type { ScheduleService } from './schedule.service.ts';

export class ScheduleRouter extends BaseRouter {
  private readonly schedule: ScheduleService;

  constructor(schedule: ScheduleService) {
    super();
    this.schedule = schedule;
  }

  paths(): string[] {
    return ['GET /schedule?date=', 'GET /changes?since='];
  }

  build(): Router {
    const router = Router();

    router.get('/schedule', async (req, res) => {
      res.json(await this.schedule.day(String(req.query.date ?? '')));
    });

    router.get('/changes', async (req, res) => {
      const since = req.query.since ? String(req.query.since) : this.schedule.defaultSince();
      res.json(await this.schedule.changes(since));
    });

    return router;
  }
}
