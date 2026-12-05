import { Injectable, inject } from '@angular/core';
import { Observable, tap } from 'rxjs';
import { BackendApiService } from '../../core/api/backend-api.service';
import { TokenStorageService } from '../../core/services/token-storage.service';

export interface AdminMfaStatus { enrolled: boolean; verified: boolean }
export interface AdminMfaSetup { secret: string; otpAuthUri: string }

/** Security audit B-01: TOTP step-up for administrators (API: /api/auth/mfa/*). */
@Injectable({ providedIn: 'root' })
export class AdminMfaApiService {
  private readonly api = inject(BackendApiService);
  private readonly tokens = inject(TokenStorageService);

  status(): Observable<AdminMfaStatus> { return this.api.get<AdminMfaStatus>('/auth/mfa/status'); }
  setup(): Observable<AdminMfaSetup> { return this.api.post<AdminMfaSetup>('/auth/mfa/setup'); }
  confirm(code: string): Observable<{ recoveryCodes: string[] }> {
    return this.api.post<{ recoveryCodes: string[] }>('/auth/mfa/confirm', { code });
  }

  /** On success the new access token (carrying the mfa claim) replaces the current one. */
  verify(code: string): Observable<{ accessToken: string }> {
    return this.api.post<{ accessToken: string }>('/auth/mfa/verify', { code }).pipe(
      tap(res => { if (res?.accessToken) this.tokens.setAccessToken(res.accessToken); })
    );
  }
}
