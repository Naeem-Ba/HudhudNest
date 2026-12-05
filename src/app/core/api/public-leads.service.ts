import { HttpContext, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';

import { SKIP_ERROR_TOAST } from '../interceptors/api-error.interceptor';
import { PublicLeadResult, SubmitPublicLeadBody } from '../models/public-lead.model';
import { BackendApiService } from './backend-api.service';

/** What the form needs to know about a refused submission, without ever echoing the visitor's own data back. */
export type LeadSubmitFailure =
  | { kind: 'challenge'; siteKey: string | null }
  | { kind: 'limit' }
  | { kind: 'fields'; codes: string[] }
  | { kind: 'property' }
  | { kind: 'network' }
  | { kind: 'unknown' };

/** Public requests to buy or rent without an account (POST /api/public-leads). Anonymous by design. */
@Injectable({ providedIn: 'root' })
export class PublicLeadsService {
  private readonly api = inject(BackendApiService);

  /** The form shows its own errors and keeps what the visitor typed, so the global toast is skipped. */
  submit(body: SubmitPublicLeadBody): Observable<PublicLeadResult> {
    return this.api.post<PublicLeadResult>('/public-leads', body, { context: new HttpContext().set(SKIP_ERROR_TOAST, true) });
  }
}

/** Sorts an HTTP failure of the submission into the few cases the form reacts to differently. */
export function classifyLeadFailure(error: unknown): LeadSubmitFailure {
  if (!(error instanceof HttpErrorResponse)) return { kind: 'unknown' };
  if (error.status === 0) return { kind: 'network' };

  const body = (error.error ?? {}) as Record<string, unknown>;
  const code = typeof body['code'] === 'string' ? (body['code'] as string) : '';

  if (error.status === 428) {
    return { kind: 'challenge', siteKey: typeof body['siteKey'] === 'string' && body['siteKey'] ? (body['siteKey'] as string) : null };
  }
  if (error.status === 429 || code === 'LEAD_CLIENT_LIMIT' || code === 'LEAD_PHONE_LIMIT') return { kind: 'limit' };

  const fieldCodes = Array.isArray(body['errorCodes']) ? (body['errorCodes'] as unknown[]).filter((c): c is string => typeof c === 'string' && c !== '') : [];
  const codes = code ? [...fieldCodes, code] : fieldCodes;
  if (codes.some(c => c === 'PROPERTY_UNAVAILABLE' || c === 'PROPERTY_KIND_MISMATCH')) return { kind: 'property' };
  if (codes.length > 0) return { kind: 'fields', codes };
  return { kind: 'unknown' };
}
