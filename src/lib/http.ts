// The transport. Knows about methods, paths and status codes, and nothing about
// tutors, rooms or cancellation windows.

import type { IncomingMessage } from 'node:http';
import { HttpError } from './errors.ts';

export type Result = { status: number; body: unknown };

export type RequestContext = {
  params: Record<string, string>;
  query: URLSearchParams;
  body: Record<string, unknown>;
};

export type Handler = (ctx: RequestContext) => Promise<Result> | Result;

type Compiled = { method: string; regex: RegExp; keys: string[]; handler: Handler };

export const ok = (body: unknown, status = 200): Result => ({ status, body });

/** 'POST /bookings/:id/cancel' -> a regex plus the names of its parameters. */
function compile(method: string, pattern: string): Omit<Compiled, 'handler'> {
  const keys: string[] = [];
  const source = pattern
    .split('/')
    .map((segment) => {
      if (!segment.startsWith(':')) return segment.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      keys.push(segment.slice(1));
      return '([^/]+)';
    })
    .join('/');
  return { method, regex: new RegExp(`^${source}$`), keys };
}

/**
 * Base class for a group of endpoints. A subclass declares what it serves in
 * `routes` and gets matching, parameter extraction and error translation for free.
 */
export abstract class Router {
  /** Keyed by 'METHOD /path/:param'. */
  protected abstract table(): Record<string, Handler>;

  private compiled?: Compiled[];

  private get definitions(): Compiled[] {
    if (!this.compiled) {
      this.compiled = Object.entries(this.table()).map(([key, handler]) => {
        const [method, pattern] = key.split(' ');
        return { ...compile(method!, pattern!), handler };
      });
    }
    return this.compiled;
  }

  /** The paths this router serves, for the 404 body and for tests. */
  paths(): string[] {
    return Object.keys(this.table());
  }

  /** Returns null when this router serves nothing at that path, so a parent can try the next one. */
  async dispatch(
    method: string,
    path: string,
    query: URLSearchParams,
    body: Record<string, unknown>,
  ): Promise<Result | null> {
    for (const route of this.definitions) {
      if (route.method !== method) continue;
      const match = route.regex.exec(path);
      if (!match) continue;

      const params = Object.fromEntries(route.keys.map((key, i) => [key, decodeURIComponent(match[i + 1]!)]));
      try {
        return await route.handler({ params, query, body });
      } catch (err) {
        if (err instanceof HttpError) return toResult(err);
        throw err;
      }
    }
    return null; // no match here; the parent router tries the next one
  }
}

export const toResult = (err: HttpError): Result => ({
  status: err.status,
  body: { error: err.code, message: err.message, ...err.details() },
});

export async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  if (!chunks.length) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new SyntaxError('Request body is not valid JSON');
  }
}
