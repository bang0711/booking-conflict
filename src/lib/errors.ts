import type { Violation } from '../rules.ts';

export abstract class HttpError extends Error {
  abstract readonly status: number;
  abstract readonly code: string;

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
