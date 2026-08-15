// Services throw these; the HTTP layer turns them into status codes.
//
// The point of the split: a service says "this booking clashes with L033", not
// "409". If the front desk ever gets a CLI or a scheduled job, the rules travel
// with it and nothing has to learn what a status code is.

import type { Violation } from '../rules.ts';

export abstract class HttpError extends Error {
  abstract readonly status: number;
  abstract readonly code: string;

  /** Extra fields merged into the JSON body. */
  details(): Record<string, unknown> {
    return {};
  }
}

export class BadRequestError extends HttpError {
  readonly status = 400;
  readonly code = 'bad_request';
}

export class NotFoundError extends HttpError {
  readonly status = 404;
  readonly code = 'not_found';
}

/**
 * A change that would break a centre rule. Carries the rules broken and the
 * lessons in the way — a refusal that just says "conflict" moves the argument to
 * the phone; one that names L033 ends it.
 */
export class ConflictError extends HttpError {
  readonly status = 409;
  readonly code = 'conflict';

  readonly violations: Violation[];

  constructor(violations: Violation[]) {
    super('This change would break a centre rule, so it was not saved.');
    this.violations = violations;
  }

  override details() {
    return { violations: this.violations };
  }
}
