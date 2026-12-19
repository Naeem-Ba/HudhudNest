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
   * Identifies the current session: it moves when the local session ends (clear()) and when somebody signs in
   * (storeTokens()). Work that answers later for "this session" (a refresh, a push registration, a start-up check)
   * remembers the number it started under and is thrown away, with no side effect at all, when the number has moved on:
   * a reply that arrives after sign-out must never write a token (or the "signed in" hint) back, and one that arrives
   * after somebody else signed in must never clear or replace THEIR session.
   */
  private sessionEpoch = 0;

  /** Taken before any work that answers later for "this session" (refresh, push registration, ...). */
  currentSessionEpoch(): number {
    return this.sessionEpoch;
  }

  /**
   * True when the session this epoch belongs to is not the current one any more: it ended (sign-out, the server said
   * so) or somebody signed in since. The ONE test every late answer must pass before it changes anything.
   */
  isStaleEpoch(epoch: number): boolean {
    return epoch !== this.sessionEpoch;
  }

  /** Stores a refresh answer only while the session it was asked for is still the current one. */
  storeRefreshedTokens(response: AuthTokenResponse, epoch: number): boolean {
    if (this.isStaleEpoch(epoch)) {
      return false;
    }
    this.writeTokens(response);
    return true;
  }

  /**
   * A sign-in (e-mail, phone, Google, Apple, or the session restored at start-up): the person holding this token is a
   * new session, so everything still on its way for the previous one (or for "nobody") is stale from this moment.
   * Renewing the token of the SAME session goes through storeRefreshedTokens, which does not move the epoch.
   */
  storeTokens(response: AuthTokenResponse): void {
    if (this.writeTokens(response)) {
      this.sessionEpoch++;
    }
  }

  private writeTokens(response: AuthTokenResponse): boolean {
    const accessToken =
      response?.accessToken ?? response?.AccessToken ??
      response?.token ?? response?.Token ?? null;

    if (!accessToken) {
      return false;
    }

    this.accessToken = accessToken;
    const lifetime = Number(response?.expiresIn ?? response?.ExpiresIn ?? 0);
    this.accessExpiresAtMs = Number.isFinite(lifetime) && lifetime > 0 ? Date.now() + lifetime * 1000 : null;
    // Every sign-in path stores its token here, so this is the one place that knows a session exists.
    writeSessionHint('yes');
    return true;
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

/**
 * What a piece of work ends with when the session it was started for is no longer the current one. It carries no
 * information about the server and must never be treated as "the session is over": the caller drops the work and
 * touches nothing.
 */
export class StaleSessionError extends Error {
  constructor() {
    super('The session this work was started for has ended.');
    this.name = 'StaleSessionError';
  }
}

export function isStaleSessionError(error: unknown): error is StaleSessionError {
  return error instanceof StaleSessionError;
}
