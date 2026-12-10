// ✅ Unit Tests – auth-guard.spec.ts
// The renewal logic itself (expired token, refresh, network failures) is covered with the real services in
// ../auth/ensure-session.spec.ts; here the guard's own decisions are checked.
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { UrlTree } from '@angular/router';
import { RouterTestingModule } from '@angular/router/testing';
import { firstValueFrom, isObservable } from 'rxjs';

import { AuthGuard } from './auth-guard';
import { AuthService } from '../auth/auth.service';
import { SESSION_HINT_KEY } from '../auth/session-hint';

describe('AuthGuard', () => {
  let authServiceSpy: jasmine.SpyObj<AuthService>;

  beforeEach(() => {
    localStorage.removeItem(SESSION_HINT_KEY);
    authServiceSpy = jasmine.createSpyObj('AuthService', ['validateSession', 'getAccessToken', 'hasFreshAccessToken']);
    authServiceSpy.hasFreshAccessToken.and.returnValue(false);
    authServiceSpy.getAccessToken.and.returnValue(null);

    TestBed.configureTestingModule({
      imports: [RouterTestingModule],
      providers: [provideHttpClient(), provideHttpClientTesting(), { provide: AuthService, useValue: authServiceSpy }]
    });
  });

  async function run(url: string): Promise<unknown> {
    const outcome = TestBed.runInInjectionContext(() => AuthGuard({} as never, { url } as never));
    return isObservable(outcome) ? firstValueFrom(outcome) : outcome;
  }

  it('lets a person with a usable token through', async () => {
    authServiceSpy.hasFreshAccessToken.and.returnValue(true);

    expect(await run('/profile')).toBeTrue();
    expect(authServiceSpy.validateSession).toHaveBeenCalled();
  });

  it('sends a visitor with no session to the login page', async () => {
    const result = await run('/profile');

    expect(result).toBeInstanceOf(UrlTree);
    expect((result as UrlTree).toString()).toContain('/auth/login');
  });

  it('keeps the original link as returnUrl', async () => {
    const result = await run('/meine-anzeigen');

    expect((result as UrlTree).queryParams['returnUrl']).toBe('/meine-anzeigen');
  });
});
