import type { Request, Response, NextFunction } from 'express';
import { HttpError } from './errors.ts';

export function errorHandler(err: unknown, _req: Request, res: Response, next: NextFunction): void {
  if (res.headersSent) return next(err);

  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.code, message: err.message, ...err.details() });
    return;
  }

  if (err instanceof SyntaxError && 'body' in err) {
    res.status(400).json({ error: 'bad_request', message: 'Request body is not valid JSON' });
    return;
  }

  console.error(err);
  res.status(500).json({ error: 'server_error', message: (err as Error).message });
}

export const notFoundHandler =
  (routes: string[]) =>
  (req: Request, res: Response): void => {
    res.status(404).json({ error: 'not_found', message: `No route for ${req.method} ${req.path}`, routes });
  };
