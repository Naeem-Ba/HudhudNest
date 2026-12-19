import { Injectable } from '@angular/core';

import { writeSessionHint } from '../auth/session-hint';
import { safeRemoveItem } from './safe-storage';

export interface AuthTokenResponse {
  accessToken?: string | null;
  AccessToken?: string | null;
  token?: string | null;
  Token?: string | null;
  expiresIn?: number | null;
  ExpiresIn?: number | null;
}

/**
 * RELEASE-BLOCKERS-AR.md B-13: the refresh token is no longer handled here at all — it
 * travels only in an HttpOnly `refresh_token` cookie the browser manages invisibly to
 * JavaScript (see the backend's RefreshTokenCookie). Before this fix it was persisted to
 * sessionStorage, readable by any script that ever ran on the page — including an XSS
 * payload, which is exactly what B-13 flagged.
 *
 * Only the access token is kept here, in memory only, exactly as before. It does not survive
 * a page reload by design; app.config.ts's restoreSession() mints a fresh one from the
 * ambient cookie on every boot instead of reading anything out of storage.
 */
@Injectable({ providedIn: 'root' })
export class TokenStorageService {
  private accessToken: string | null = null;
  /**
   * When the access token stops being usable, on THIS device's clock: now + the server's own `expiresIn`.
   * The `exp` claim is on the server's clock, so a phone whose clock runs ahead used to see every fresh token as
   * already expired. Null when the server gave no lifetime (the claim is then the only source).
   */
  private accessExpiresAtMs: number | null = null;
  /**
   * Counts how many times the local session was ended. A refresh remembers the number it started under and its answer
   * is thrown away when the number has moved on: a reply that arrives after sign-out must never write a token (or the
   * "signed in" hint) back, or the person who just signed out is signed in again.
   */
  private sessionEpoch = 0;

  /** Taken before a refresh request leaves; give it back to storeRefreshedTokens(). */
  currentSessionEpoch(): number {
    return this.sessionEpoch;
  }

  /** True when the session this epoch belongs to has ended since. */
  isStaleEpoch(epoch: number): boolean {
    return epoch !== this.sessionEpoch;
  }

  /** Stores a refresh answer only while the session it was asked for is still the current one. */
  storeRefreshedTokens(response: AuthTokenResponse, epoch: number): boolean {
    if (this.isStaleEpoch(epoch)) {
      return false;
    }
    this.storeTokens(response);
    return true;
  }

  storeTokens(response: AuthTokenResponse): void {
    const accessToken =
      response?.accessToken ?? response?.AccessToken ??
      response?.token ?? response?.Token ?? null;

    if (accessToken) {
      this.accessToken = accessToken;
      const lifetime = Number(response?.expiresIn ?? response?.ExpiresIn ?? 0);
      this.accessExpiresAtMs = Number.isFinite(lifetime) && lifetime > 0 ? Date.now() + lifetime * 1000 : null;
      // Every sign-in path stores its token here, so this is the one place that knows a session exists.
      writeSessionHint('yes');
    }
  }

  setAccessToken(token: string | null): void {
    this.accessToken = token;
    this.accessExpiresAtMs = null;
    if (token) {
      writeSessionHint('yes');
    }
  }

  getAccessToken(): string | null {
    return this.accessToken;
  }

  /**
   * Device-clock expiry recorded from the server's `expiresIn`, or null when unknown. Callers fall back to the
   * token's `exp` claim in that case.
   */
  getAccessExpiresAtMs(): number | null {
    return this.accessExpiresAtMs;
  }

  clear(): void {
    this.accessToken = null;
    this.accessExpiresAtMs = null;
    this.sessionEpoch++;

    // Defensive cleanup only: nothing writes these keys any more, but a browser that still
    // holds a value from before this migration must not keep offering it up indefinitely.
    for (const key of [
      'accessToken', 'token', 'refreshToken',
      'wohnungsapp_refresh', 'wohnungsapp_remember',
      'loggedUser', 'user'
    ]) {
      safeRemoveItem(key, 'local');
      safeRemoveItem(key, 'session');
    }
  }
}
