import { PrismaClient } from '@prisma/client';

export const prisma = new PrismaClient();

export type Db = PrismaClient;

export type Tx = Parameters<Parameters<PrismaClient['$transaction']>[0]>[0];

const PINNED_NOW = new Date(process.env.PINNED_NOW ?? '2026-03-06T09:00:00+07:00');

export type Clock = () => Date;

export const now: Clock = () => PINNED_NOW;
