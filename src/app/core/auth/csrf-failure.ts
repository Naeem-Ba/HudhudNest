import { HttpErrorResponse } from '@angular/common/http';

/** The API answered 403 CSRF_VALIDATION_FAILED: the anti-forgery token we hold is stale (not a verdict on the session). */
export function isCsrfFailure(error: unknown): boolean {
  return (
    error instanceof HttpErrorResponse &&
    error.status === 403 &&
    (error.error as { code?: unknown } | null | undefined)?.code === 'CSRF_VALIDATION_FAILED'
  );
}
