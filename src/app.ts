import express from 'express';
import { prisma, now } from './lib/prisma.ts';
import { errorHandler, notFoundHandler } from './lib/http.ts';
import { createRouter, paths } from './routes/index.ts';

const app = express();

app.use(express.json());

app.use((req, _res, next) => {
  req.body ??= {};
  next();
});

app.use(createRouter(prisma, now));
app.use(notFoundHandler(paths));
app.use(errorHandler);

export default app;
