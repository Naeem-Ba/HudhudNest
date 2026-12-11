// Growth engine P5: keeps the invitation code from a "?ref=CODE" link for 30 days so it can go with the
// sign-up. Only a well-formed code is kept; the API ignores unknown codes anyway.
import { Injectable, effect, inject } from '@angular/core';

import { MeasurementConsentService } from '../consent/measurement-consent.service';

const STORAGE_KEY = 'hudhudnest.referral.v1';
const WINDOW_MS = 30 * 24 * 60 * 60 * 1000;
const CODE_PATTERN = /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}$/;

interface StoredCode {
  readonly code: string;
  readonly capturedAt: number;
  /** Random id made when the code was captured; sent with the sign-up so the API logs can tie it to this visit. */
  readonly journeyId?: string;
}

@Injectable({ providedIn: 'root' })
export class ReferralCodeService {
  private readonly consent = inject(MeasurementConsentService);

  private memory: StoredCode | null = null;

  constructor() {
    // The code is captured on the very first navigation, before the visitor's country is known and before any
    // consent choice, so canPersist() is still false then. Keep it in memory, and write it to storage the moment
    // persisting becomes allowed (country resolved as "no consent needed", or consent granted). Nothing is ever
    // written while persisting is not allowed, so the consent rules are unchanged.
    effect(() => {
      if (this.consent.canPersist() && this.memory) {
        this.persist(this.memory);
      }
    });
  }

  /** Reads "ref" from the URL. A later valid link replaces the earlier one (the latest invitation wins). */
  captureFromUrl(url: string): void {
    let code: string | null = null;
    try {
      code = new URL(url).searchParams.get('ref');
    } catch {
      return;
    }
    const normalized = ReferralCodeService.normalize(code);
    if (normalized) {
      // The same code seen again (reload of the same link) keeps its journey id and original capture time.
      const previous = this.read();
      const same = previous?.code === normalized && Date.now() - previous.capturedAt <= WINDOW_MS;
      this.write(same && previous ? previous : { code: normalized, capturedAt: Date.now(), journeyId: ReferralCodeService.newJourneyId() });
    }
  }

  /** The kept code, or null when none was captured or it is older than 30 days. */
  current(): string | null {
    const stored = this.read();
    if (!stored || Date.now() - stored.capturedAt > WINDOW_MS) {
      return null;
    }
    return stored.code;
  }

  /** The id of this invitation visit, or undefined when none (or a stored value from before the id existed). */
  journeyId(): string | undefined {
    const stored = this.read();
    if (!stored || Date.now() - stored.capturedAt > WINDOW_MS) {
      return undefined;
    }
    return stored.journeyId;
  }

  /** The two fields that go into every sign-up request when a code is kept; empty object otherwise. */
  signUpFields(): { referralCode?: string; referralJourneyId?: string } {
    const code = this.current();
    if (!code) {
      return {};
    }
    const journey = this.journeyId();
    return journey ? { referralCode: code, referralJourneyId: journey } : { referralCode: code };
  }

  /** Call after a successful sign-up/sign-in: the invitation has been used (or cannot apply), so it must not leak to the next account on this device. */
  consume(): void {
    this.clear();
  }

  clear(): void {
    this.memory = null;
    try {
      window.localStorage?.removeItem(STORAGE_KEY);
    } catch {
      // storage unavailable
    }
  }

  static newJourneyId(): string {
    try {
      const id = globalThis.crypto?.randomUUID?.();
      if (id) return id;
    } catch {
      // fall through
    }
    return Array.from({ length: 16 }, () => Math.floor(Math.random() * 16).toString(16)).join('');
  }

  static normalize(value: string | null | undefined): string | null {
    const code = (value ?? '').trim().toUpperCase();
    return CODE_PATTERN.test(code) ? code : null;
  }

  private read(): StoredCode | null {
    try {
      const raw = window.localStorage?.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as StoredCode;
        if (typeof parsed?.code === 'string' && typeof parsed?.capturedAt === 'number') {
          return parsed;
        }
      }
    } catch {
      // fall back to memory
    }
    return this.memory;
  }

  private write(value: StoredCode): void {
    this.memory = value;
    // Kept on the device only with consent where the law requires it (MeasurementConsentService).
    if (this.consent.canPersist()) this.persist(value);
  }

  private persist(value: StoredCode): void {
    try {
      window.localStorage?.setItem(STORAGE_KEY, JSON.stringify(value));
    } catch {
      // memory only
    }
  }
}
