import express from 'express';
import { prisma, now } from './lib/prisma.ts';
import { errorHandler, notFoundHandler } from './lib/http.ts';
import { createRouter, paths } from './routes/index.ts';

const app = express();

app.use(express.json());

// Express 5 leaves req.body undefined when there is no body at all. Every handler
// reads it, so it is defaulted once here rather than guarded in five places: a
// cancel with no JSON is a valid request, not a 500.
app.use((req, _res, next) => {
  req.body ??= {};
  next();
});

app.use(createRouter(prisma, now));
app.use(notFoundHandler(paths));
app.use(errorHandler);

export default app;
