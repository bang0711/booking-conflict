import type { Db, Clock } from '../../lib/prisma.ts';
import { BadRequestError } from '../../lib/errors.ts';
import { isIsoDate } from '../../lib/time.ts';
import { isAfterCutOff } from '../../rules.ts';
import { toView } from '../booking/booking.utils.ts';
import { groupByTutor, classify } from './schedule.utils.ts';

export class ScheduleService {
  private readonly db: Db;
  private readonly now: Clock;

  constructor(db: Db, now: Clock) {
    this.db = db;
    this.now = now;
  }

  async day(date: string) {
    if (!isIsoDate(date)) throw new BadRequestError('date must be YYYY-MM-DD');

    const rows = await this.db.booking.findMany({ where: { date }, orderBy: [{ startMin: 'asc' }] });

    return {
      date,
      tutors: groupByTutor(rows),
      cancelled: rows.filter((b) => b.status === 'cancelled').map(toView),
      no_shows: rows.filter((b) => b.status === 'no_show').map(toView),
    };
  }

  async changes(since: string) {
    const at = new Date(since);
    if (Number.isNaN(at.getTime())) throw new BadRequestError('since must be an ISO timestamp');

    const rows = await this.db.booking.findMany({
      where: { OR: [{ createdAt: { gte: at } }, { cancelledAt: { gte: at } }] },
      orderBy: [{ createdAt: 'asc' }],
    });

    const replaced = await this.db.booking.findMany({ where: { supersededById: { not: null } } });
    const replacementIds = new Set(replaced.map((b) => b.supersededById!));

    return {
      since: at.toISOString(),
      now: this.now().toISOString(),
      changes: rows.map((b) => ({
        ...toView(b),
        kind: classify(b, replacementIds),
        after_cut_off: isAfterCutOff(b.date, this.now()),
      })),
    };
  }

  defaultSince(): string {
    return new Date(this.now().getTime() - 86_400_000).toISOString();
  }
}
