// node:http, no framework. The server's whole job is bytes in, bytes out; what
// the API *is* lives in src/routes/index.ts.

import { createServer, type Server } from 'node:http';
import { prisma, now } from './lib/prisma.ts';
import { readJson, type Result } from './lib/http.ts';
import { AppRouter } from './routes/index.ts';

const PORT = Number(process.env.PORT ?? 3000);

/** Exported so src/demo.ts can drive the real HTTP surface on its own port. */
export function createApp(router = new AppRouter(prisma, now)): Server {
  return createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    let result: Result;

    try {
      const body = await readJson(req);
      result = await router.handle(req.method ?? 'GET', url.pathname, url.searchParams, body);
    } catch (err) {
      if (err instanceof SyntaxError) {
        result = { status: 400, body: { error: 'bad_request', message: err.message } };
      } else {
        console.error(err);
        result = { status: 500, body: { error: 'server_error', message: (err as Error).message } };
      }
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
