// node:http, no framework. Five routes do not need one, and a reviewer can read
// this file end to end without knowing anybody's decorator conventions.

import { createServer } from 'node:http';
import { prisma, now } from './db.ts';
import { createBooking, cancelBooking, moveBooking, schedule, changes, type Result } from './routes.ts';

const PORT = Number(process.env.PORT ?? 3000);

async function readJson(req: import('node:http').IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  if (!chunks.length) return {};
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

async function route(method: string, path: string, url: URL, body: Record<string, unknown>): Promise<Result> {
  const cancel = /^\/bookings\/([^/]+)\/cancel$/.exec(path);
  const move = /^\/bookings\/([^/]+)\/move$/.exec(path);

  if (method === 'POST' && path === '/bookings') return createBooking(body);
  if (method === 'POST' && cancel) return cancelBooking(cancel[1]!, String(body.reason ?? ''));
  if (method === 'POST' && move) return moveBooking(move[1]!, body);
  if (method === 'GET' && path === '/schedule') return schedule(url.searchParams.get('date') ?? '');
  if (method === 'GET' && path === '/changes')
    return changes(url.searchParams.get('since') ?? new Date(now().getTime() - 86_400_000).toISOString());
  if (method === 'GET' && path === '/health') return { status: 200, body: { ok: true, now: now().toISOString() } };

  return { status: 404, body: { error: 'not_found', message: `No route for ${method} ${path}` } };
}

/** Exported so src/demo.ts can drive the real HTTP surface on its own port. */
export function createApp() {
  return createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    let result: Result;
    try {
      result = await route(req.method ?? 'GET', url.pathname, url, await readJson(req));
    } catch (err) {
      console.error(err);
      result = { status: 500, body: { error: 'server_error', message: (err as Error).message } };
    }
    res.writeHead(result.status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(result.body, null, 2));
  });
}

if (process.argv[1]?.endsWith('server.ts')) {
  const server = createApp();
  server.listen(PORT, () => {
    console.log(`Bright Path scheduling API on http://localhost:${PORT}`);
    console.log(`Pinned "now" is ${now().toISOString()} (2026-03-06 09:00 in Da Nang).`);
  });

  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.on(signal, () => {
      server.close();
      void prisma.$disconnect().then(() => process.exit(0));
    });
  }
}
