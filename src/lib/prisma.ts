import { PrismaClient } from '@prisma/client';

export const prisma = new PrismaClient();

export type Db = PrismaClient;
/** A transaction handle: the same surface minus the transaction methods. */
export type Tx = Parameters<Parameters<PrismaClient['$transaction']>[0]>[0];

/**
 * The seed week is 2026-03-03 to 2026-03-10. Anything that asks "what time is it"
 * gets this, not the wall clock, so the demo says the same thing next year.
 * Friday 2026-03-06 09:00 local: a teaching day, and the day tutor T1 is over the limit.
 */
export const PINNED_NOW = new Date(process.env.PINNED_NOW ?? '2026-03-06T09:00:00+07:00');

export type Clock = () => Date;

export const now: Clock = () => PINNED_NOW;
