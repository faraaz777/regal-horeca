import 'server-only';

import { apiError } from '@/lib/server/http/apiResponse';

/**
 * Expected business failure (not found, duplicate, rule violated).
 *
 * Services throw this so the route can answer with the right status and a
 * message a buyer can act on. Anything else is an unexpected failure and is
 * answered with a generic 500; stack traces never reach the browser.
 */
export class PurchasingError extends Error {
  constructor(message, { status = 400, code = 'BAD_REQUEST' } = {}) {
    super(message);
    this.name = 'PurchasingError';
    this.status = status;
    this.code = code;
  }
}

/**
 * Mongo duplicate-key errors (code 11000) come from unique indexes such as
 * GSTIN. Translate them here so every service reports the same message.
 */
export function translateWriteError(error, duplicateMessage) {
  if (error?.code === 11000) {
    return new PurchasingError(duplicateMessage, { status: 409, code: 'DUPLICATE' });
  }
  return error;
}

/** Route-level handler: maps known errors to a response, hides the rest. */
export function errorResponse(error, fallbackMessage = 'Something went wrong. Please try again.') {
  if (error instanceof PurchasingError) {
    return apiError(error.message, { status: error.status, code: error.code });
  }
  console.error(fallbackMessage, error);
  return apiError(fallbackMessage, { status: 500, code: 'INTERNAL' });
}
