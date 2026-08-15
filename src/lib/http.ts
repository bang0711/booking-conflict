// Express glue. Two middlewares and a base class, all of it about transport.
//
// Express 5 forwards a rejected promise from a handler to the error middleware,
// so route handlers can be plain async functions and every HttpError a service
// throws lands in one place.

import type { Router as ExpressRouter, Request, Response, NextFunction } from 'express';
import { HttpError } from './errors.ts';

/** A group of endpoints for one resource. */
export abstract class BaseRouter {
  /** The Express router this group serves. */
  abstract build(): ExpressRouter;

  /** The paths it serves, for the 404 body and as the closest thing to docs. */
  abstract paths(): string[];
}

/** Turns a thrown HttpError into its status code; anything else is a real 500. */
export function errorHandler(err: unknown, _req: Request, res: Response, next: NextFunction): void {
  if (res.headersSent) return next(err);

  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.code, message: err.message, ...err.details() });
    return;
  }

  // express.json() rejects a malformed body with its own SyntaxError.
  if (err instanceof SyntaxError && 'body' in err) {
    res.status(400).json({ error: 'bad_request', message: 'Request body is not valid JSON' });
    return;
  }

  console.error(err);
  res.status(500).json({ error: 'server_error', message: (err as Error).message });
}

/** A 404 that tells you what the API does serve. */
export const notFoundHandler =
  (paths: () => string[]) =>
  (req: Request, res: Response): void => {
    res.status(404).json({
      error: 'not_found',
      message: `No route for ${req.method} ${req.path}`,
      routes: paths(),
    });
  };
