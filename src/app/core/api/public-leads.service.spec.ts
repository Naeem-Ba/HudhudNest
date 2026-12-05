import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';

import { environment } from '../../../environments/environment';
import { SubmitPublicLeadBody } from '../models/public-lead.model';
import { PublicLeadsService, classifyLeadFailure } from './public-leads.service';

const body: SubmitPublicLeadBody = {
  idempotencyKey: 'k'.repeat(20), kind: 'Buy', fullName: 'Test Person', phoneCountryCode: '+963', phone: '944123456',
  preferredContact: 'Phone', contactTime: 'Anytime', governorateId: 1, privacyConsent: true, marketingConsent: false
};

describe('PublicLeadsService', () => {
  let service: PublicLeadsService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    service = TestBed.inject(PublicLeadsService);
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  it('posts the request to /public-leads and returns the reference', done => {
    service.submit(body).subscribe(result => {
      expect(result).toEqual({ referenceCode: 'HN-ABCD2345', duplicate: false });
      done();
    });
    const req = http.expectOne(r => r.url.endsWith('/public-leads'));
    expect(req.request.method).toBe('POST');
    expect(req.request.body.idempotencyKey).toBe(body.idempotencyKey);
    req.flush({ referenceCode: 'HN-ABCD2345', duplicate: false });
    expect(environment.apiBaseUrl || environment.apiUrl).toBeDefined();
  });
});

describe('classifyLeadFailure', () => {
  const http = (status: number, error: unknown = {}) => new HttpErrorResponse({ status, error });

  it('recognises the human check (428) and keeps the site key the API sent', () => {
    expect(classifyLeadFailure(http(428, { code: 'LEAD_CHALLENGE_REQUIRED', siteKey: 'site-key' }))).toEqual({ kind: 'challenge', siteKey: 'site-key' });
    expect(classifyLeadFailure(http(428, { code: 'LEAD_CHALLENGE_REQUIRED' }))).toEqual({ kind: 'challenge', siteKey: null });
  });

  it('treats 429 and the limit codes as a limit, not as a field error', () => {
    expect(classifyLeadFailure(http(429))).toEqual({ kind: 'limit' });
    expect(classifyLeadFailure(http(422, { code: 'LEAD_PHONE_LIMIT' }))).toEqual({ kind: 'limit' });
  });

  it('collects the stable codes of a 422 so the form can translate them', () => {
    const failure = classifyLeadFailure(http(422, { errorCodes: ['NAME_REQUIRED', '', 'BUDGET_RANGE'] }));
    expect(failure).toEqual({ kind: 'fields', codes: ['NAME_REQUIRED', 'BUDGET_RANGE'] });
  });

  it('separates a listing that can no longer take requests', () => {
    expect(classifyLeadFailure(http(422, { errorCodes: ['PROPERTY_UNAVAILABLE'] }))).toEqual({ kind: 'property' });
    expect(classifyLeadFailure(http(422, { errorCodes: ['PROPERTY_KIND_MISMATCH'] }))).toEqual({ kind: 'property' });
  });

  it('maps a dropped connection and anything else', () => {
    expect(classifyLeadFailure(http(0))).toEqual({ kind: 'network' });
    expect(classifyLeadFailure(http(500))).toEqual({ kind: 'unknown' });
    expect(classifyLeadFailure(new Error('boom'))).toEqual({ kind: 'unknown' });
  });
});
