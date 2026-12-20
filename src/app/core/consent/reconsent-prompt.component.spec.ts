import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { of } from 'rxjs';

import { ConsentApiService, ConsentRecord } from '../api/consent-api.service';
import { AuthService } from '../auth/auth.service';
import { ScrollLockService } from '../services/scroll-lock.service';
import { PRIVACY_POLICY_VERSION, TERMS_OF_SERVICE_VERSION } from '../models/consent-versions';
import { ReconsentPromptComponent, outdatedDocuments } from './reconsent-prompt.component';

describe('outdatedDocuments (re-consent after a material change)', () => {
  const record = (policyType: ConsentRecord['policyType'], policyVersion: string, isActive = true): ConsentRecord => ({
    id: policyType + policyVersion,
    policyType,
    policyVersion,
    consentedAtUtc: '2026-11-01T00:00:00Z',
    source: 'Web',
    withdrawnAtUtc: null,
    isActive
  });

  it('asks for both documents when only older versions were accepted', () => {
    expect(outdatedDocuments([record('TermsOfService', '2026-11-08'), record('PrivacyPolicy', '2026-11-08')])).toEqual([
      'TermsOfService',
      'PrivacyPolicy'
    ]);
  });

  it('asks for nothing when the current versions are actively recorded', () => {
    expect(outdatedDocuments([record('TermsOfService', TERMS_OF_SERVICE_VERSION), record('PrivacyPolicy', PRIVACY_POLICY_VERSION)])).toEqual([]);
  });

  it('a withdrawn current record does not count', () => {
    expect(outdatedDocuments([record('TermsOfService', TERMS_OF_SERVICE_VERSION, false), record('PrivacyPolicy', PRIVACY_POLICY_VERSION)])).toEqual([
      'TermsOfService'
    ]);
  });
});

describe('ReconsentPromptComponent and the layers above the page', () => {
  it('steps aside while a menu, drawer or dialog is open and comes back, still unanswered, when it closes', async () => {
    TestBed.configureTestingModule({
      imports: [ReconsentPromptComponent, TranslateModule.forRoot()],
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: { currentUser$: of({ id: 'u1' }) } },
        { provide: ConsentApiService, useValue: { getMine: () => of([]), record: () => of(void 0) } }
      ]
    });
    const fixture = TestBed.createComponent(ReconsentPromptComponent);
    fixture.componentInstance['pending'].set(['TermsOfService']);
    fixture.detectChanges();
    const card = () => fixture.nativeElement.querySelector('[data-testid="reconsent-prompt"]') as HTMLElement;
    const lock = TestBed.inject(ScrollLockService);

    expect(card().classList.contains('rc--behind-overlay')).toBeFalse();

    lock.lock(); // the side menu (or any dialog) opens
    fixture.detectChanges();
    expect(card().classList.contains('rc--behind-overlay')).toBeTrue();
    expect(getComputedStyle(card()).visibility).toBe('hidden');
    expect(getComputedStyle(card()).pointerEvents).toBe('none');

    lock.unlock(); // closed: the card is back, nothing was dismissed or answered
    fixture.detectChanges();
    expect(card()).not.toBeNull();
    expect(card().classList.contains('rc--behind-overlay')).toBeFalse();
    expect(getComputedStyle(card()).visibility).toBe('visible');
  });
});
