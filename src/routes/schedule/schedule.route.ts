// /schedule and /changes — the two things somebody reads rather than writes.

import { Router } from 'express';
import type { ScheduleService } from './schedule.service.ts';

export const schedulePaths = ['GET /schedule?date=', 'GET /changes?since='];

export function scheduleRoutes(schedule: ScheduleService): Router {
  const router = Router();

  router.get('/schedule', async (req, res) => {
    res.json(await schedule.day(String(req.query.date ?? '')));
  });

  router.get('/changes', async (req, res) => {
    const since = req.query.since ? String(req.query.since) : schedule.defaultSince();
    res.json(await schedule.changes(since));
  });

  return router;
}
