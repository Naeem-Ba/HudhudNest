import { TestBed } from '@angular/core/testing';

import { MeasurementConsentService } from '../consent/measurement-consent.service';
import { ReferralCodeService } from './referral-code.service';

describe('ReferralCodeService (growth engine P5)', () => {
  let service: ReferralCodeService;

  beforeEach(() => {
    // Persisting needs the measurement consent where the law requires it (MeasurementConsentService); granted here.
    TestBed.inject(MeasurementConsentService).grant();
    service = TestBed.runInInjectionContext(() => new ReferralCodeService());
    service.clear();
  });

  afterEach(() => service.clear());

  it('keeps a well-formed code, upper-cased', () => {
    service.captureFromUrl('https://hudhudnest.com/auth/register?ref=abcd2345');
    expect(service.current()).toBe('ABCD2345');
  });

  it('ignores malformed codes and keeps the previous one', () => {
    service.captureFromUrl('https://hudhudnest.com/?ref=ABCD2345');
    service.captureFromUrl('https://hudhudnest.com/?ref=<script>');
    service.captureFromUrl('https://hudhudnest.com/?ref=ABCD0000');
    expect(service.current()).toBe('ABCD2345');
  });

  it('forgets a code older than 30 days', () => {
    window.localStorage.setItem('hudhudnest.referral.v1', JSON.stringify({ code: 'ABCD2345', capturedAt: Date.now() - 31 * 864e5 }));
    expect(service.current()).toBeNull();
  });

  it('makes a journey id when it captures, keeps it for the same link, and offers both sign-up fields', () => {
    service.captureFromUrl('https://hudhudnest.com/auth/register?ref=ABCD2345');
    const first = service.journeyId();
    expect(first).toBeTruthy();
    service.captureFromUrl('https://hudhudnest.com/auth/register?ref=ABCD2345&utm_source=x');
    expect(service.journeyId()).toBe(first);
    expect(service.signUpFields()).toEqual({ referralCode: 'ABCD2345', referralJourneyId: first });
    service.captureFromUrl('https://hudhudnest.com/?ref=JKMNPQRS');
    expect(service.journeyId()).not.toBe(first);
  });

  it('consume() forgets the code so it cannot leak to the next account on the device', () => {
    service.captureFromUrl('https://hudhudnest.com/?ref=ABCD2345');
    service.consume();
    expect(service.current()).toBeNull();
    expect(service.signUpFields()).toEqual({});
    expect(window.localStorage.getItem('hudhudnest.referral.v1')).toBeNull();
  });
});

// Audit finding P1-03 (2026-12-11): the code is captured on the first navigation, before the visitor's country is
// known and before any consent choice, so it was kept in memory only and never written to storage afterwards.
describe('ReferralCodeService persistence timing (P1-03)', () => {
  const KEY = 'hudhudnest.referral.v1';
  const CONSENT_KEY = 'hn.measurement.consent.v1';

  beforeEach(() => {
    window.localStorage.removeItem(KEY);
    window.localStorage.removeItem(CONSENT_KEY);
    TestBed.resetTestingModule();
  });

  afterEach(() => {
    window.localStorage.removeItem(KEY);
    window.localStorage.removeItem(CONSENT_KEY);
  });

  it('a first-time visitor in a country without a consent requirement: stored as soon as the country resolves', () => {
    const service = TestBed.inject(ReferralCodeService);
    const consent = TestBed.inject(MeasurementConsentService);
    service.captureFromUrl('https://hudhudnest.com/auth/register?ref=ABCD2345');
    TestBed.tick();
    expect(window.localStorage.getItem(KEY)).toBeNull(); // country unknown yet: nothing written

    consent.setCountry('SY');
    TestBed.tick();
    expect(window.localStorage.getItem(KEY)).toContain('ABCD2345');

    TestBed.resetTestingModule(); // closed the tab and came back: a new page load, no ?ref in the address
    expect(TestBed.inject(ReferralCodeService).current()).toBe('ABCD2345');
  });

  it('where consent is required nothing is stored until the visitor agrees, then it is stored once', () => {
    const service = TestBed.inject(ReferralCodeService);
    const consent = TestBed.inject(MeasurementConsentService);
    service.captureFromUrl('https://hudhudnest.com/?ref=ABCD2345');
    consent.setCountry('DE');
    TestBed.tick();
    expect(window.localStorage.getItem(KEY)).toBeNull();
    expect(service.current()).toBe('ABCD2345'); // still usable for this visit

    consent.grant();
    TestBed.tick();
    expect(window.localStorage.getItem(KEY)).toContain('ABCD2345');
  });

  it('a visitor who declined consent never gets the code written to storage', () => {
    const service = TestBed.inject(ReferralCodeService);
    const consent = TestBed.inject(MeasurementConsentService);
    consent.deny();
    service.captureFromUrl('https://hudhudnest.com/?ref=ABCD2345');
    TestBed.tick();
    expect(window.localStorage.getItem(KEY)).toBeNull();
    expect(service.current()).toBe('ABCD2345');
  });
});
