// Express. The server's whole job is JSON in, JSON out; what the API *is* lives
// in src/routes/index.ts.

import express, { type Express, type Router } from 'express';
import { prisma, now } from './lib/prisma.ts';
import { errorHandler, notFoundHandler } from './lib/http.ts';
import { createRouter, paths } from './routes/index.ts';

const PORT = Number(process.env.PORT ?? 3000);

/** Exported so src/demo.ts can drive the real HTTP surface on its own port. */
export function createApp(router: Router = createRouter(prisma, now)): Express {
  const app = express();

  app.use(express.json());
  // Express 5 leaves req.body undefined when there is no body at all. Every
  // handler reads it, so it is defaulted once here rather than guarded in five
  // places: a cancel with no JSON is a valid request, not a 500.
  app.use((req, _res, next) => {
    req.body ??= {};
    next();
  });
  app.use(router);
  app.use(notFoundHandler(paths));
  app.use(errorHandler);

  return app;
}

if (process.argv[1]?.endsWith('server.ts')) {
  const server = createApp().listen(PORT, () => {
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
