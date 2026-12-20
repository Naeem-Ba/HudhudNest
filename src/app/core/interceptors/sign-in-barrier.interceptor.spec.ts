// R-04: a sign-in must not overtake the answer of a sign-out that is still on the wire (the answer's Set-Cookie would
// delete the new session's refresh cookie). These specs prove the ORDER the client puts the two requests in, with the
// real AuthService and interceptor and only the network faked. That a late answer really deletes a newer cookie in a
// browser is shown separately (R04-cookie-race-chromium.txt); what happens in an Android WebView is not tested here.
import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed, fakeAsync, tick } from '@angular/core/testing';
import { Router } from '@angular/router';
import { Subject } from 'rxjs';

import { environment } from '../../../environments/environment';
import { AuthService } from '../auth/auth.service';
import { LOGOUT_BARRIER_MAX_WAIT_MS, LogoutBarrierService } from '../auth/logout-barrier.service';
import { SignInBarrierInterceptor } from './sign-in-barrier.interceptor';

describe('SignInBarrierInterceptor', () => {
  let http: HttpClient;
  let httpMock: HttpTestingController;
  let auth: AuthService;
  const api = (path: string) => `${environment.apiUrl}${path}`;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([SignInBarrierInterceptor])),
        provideHttpClientTesting(),
        { provide: Router, useValue: { url: '/home', navigateByUrl: () => Promise.resolve(true), routerState: { snapshot: { root: { routeConfig: null, firstChild: null } } } } }
      ]
    });
    http = TestBed.inject(HttpClient);
    httpMock = TestBed.inject(HttpTestingController);
    auth = TestBed.inject(AuthService);
  });

  afterEach(() => httpMock.verify());

  const logoutRequest = (): TestRequest => httpMock.expectOne(api('/auth/logout'));
  const signInAttempts = (): TestRequest[] => httpMock.match(api('/auth/login'));
  const startSignIn = (answers: string[] = []) =>
    http.post(api('/auth/login'), { email: 'b@example.test' }).subscribe({ next: () => answers.push('ok'), error: () => answers.push('error') });

  it('goes out in the same tick when no sign-out is pending', () => {
    startSignIn();

    expect(signInAttempts().length).toBe(1);
  });

  it('waits for a sign-out that has not answered, then goes out: the sign-out ANSWER comes first', () => {
    const order: string[] = [];
    auth.logout().subscribe(() => order.push('logout answered'));
    startSignIn();
    expect(signInAttempts().length).withContext('sign-in held back').toBe(0);

    logoutRequest().flush(null, { status: 204, statusText: 'No Content' });
    order.push('sign-in may go');
    const attempts = signInAttempts();

    expect(attempts.length).toBe(1);
    expect(order).toEqual(['logout answered', 'sign-in may go']);
  });

  for (const [name, answer] of [
    ['a server error', (r: TestRequest) => r.flush({}, { status: 500, statusText: 'x' })],
    ['an offline phone', (r: TestRequest) => r.error(new ProgressEvent('error'), { status: 0 })],
    ['a rejection (403)', (r: TestRequest) => r.flush({}, { status: 403, statusText: 'x' })]
  ] as const) {
    it(`a sign-out that fails with ${name} releases the sign-in at once`, () => {
      auth.logout().subscribe();
      startSignIn();
      expect(signInAttempts().length).toBe(0);

      answer(logoutRequest());

      expect(signInAttempts().length).toBe(1);
    });
  }

  it('a sign-out that never answers cannot hold the sign-in for ever: it is released at the cap', fakeAsync(() => {
    auth.logout().subscribe();
    startSignIn();
    tick(LOGOUT_BARRIER_MAX_WAIT_MS - 1);
    expect(signInAttempts().length).toBe(0);

    tick(1);

    expect(signInAttempts().length).toBe(1);
    logoutRequest().flush(null, { status: 204, statusText: 'No Content' }); // the late answer is still accepted
  }));

  it('repeated sign-in attempts all wait, none is lost and none is sent twice', () => {
    auth.logout().subscribe();
    startSignIn();
    startSignIn();
    startSignIn();
    expect(signInAttempts().length).toBe(0);

    logoutRequest().flush(null, { status: 204, statusText: 'No Content' });

    expect(signInAttempts().length).toBe(3);
  });

  it('a sign-out that is finished leaves nothing behind: the next sign-in is not delayed', () => {
    auth.logout().subscribe();
    logoutRequest().flush(null, { status: 204, statusText: 'No Content' });

    startSignIn();

    expect(signInAttempts().length).toBe(1);
  });

  it('two sign-outs in a row: the sign-in waits for both', () => {
    auth.logout().subscribe();
    const first = logoutRequest();
    auth.logout().subscribe();
    const second = httpMock.expectOne(api('/auth/logout'));
    startSignIn();

    first.flush(null, { status: 204, statusText: 'No Content' });
    expect(signInAttempts().length).toBe(0);
    second.flush(null, { status: 204, statusText: 'No Content' });

    expect(signInAttempts().length).toBe(1);
  });

  it('the sign-in is not changed on its way: same body, same method', () => {
    auth.logout().subscribe();
    startSignIn();
    logoutRequest().flush(null, { status: 204, statusText: 'No Content' });

    const [attempt] = signInAttempts();
    expect(attempt.request.method).toBe('POST');
    expect(attempt.request.body).toEqual({ email: 'b@example.test' });
  });

  it('the sign-in\'s own answer reaches its caller', () => {
    const answers: string[] = [];
    auth.logout().subscribe();
    startSignIn(answers);
    logoutRequest().flush(null, { status: 204, statusText: 'No Content' });

    signInAttempts()[0].flush({ accessToken: 'x' });

    expect(answers).toEqual(['ok']);
  });

  describe('which requests it holds', () => {
    const held = [
      '/auth/login', '/auth/social/google', '/auth/social/apple', '/auth/phone/login', '/auth/phone/registration/verify'
    ];
    for (const path of held) {
      it(`holds POST ${path}`, () => {
        auth.logout().subscribe();

        http.post(api(path), {}).subscribe({ error: () => undefined });

        httpMock.expectNone(api(path));
        logoutRequest().flush(null, { status: 204, statusText: 'No Content' });
        httpMock.expectOne(api(path)).flush({});
      });
    }

    it('does not hold anything else: reads, other auth calls, the sign-out itself, other hosts', () => {
      auth.logout().subscribe();
      const logout = logoutRequest();

      http.get(api('/favorites')).subscribe({ error: () => undefined });
      http.post(api('/auth/forgot-password'), {}).subscribe({ error: () => undefined });
      http.post(api('/auth/phone/registration/send-otp'), {}).subscribe({ error: () => undefined });
      http.get(api('/auth/login')).subscribe({ error: () => undefined });
      http.post('https://third-party.example/auth/login', {}).subscribe({ error: () => undefined });

      for (const url of [api('/favorites'), api('/auth/forgot-password'), api('/auth/phone/registration/send-otp'), api('/auth/login'), 'https://third-party.example/auth/login']) {
        httpMock.expectOne(url).flush({});
      }
      logout.flush(null, { status: 204, statusText: 'No Content' });
    });
  });

  describe('LogoutBarrierService', () => {
    it('releases when the tracked request completes or errors', () => {
      const barrier = TestBed.inject(LogoutBarrierService);
      for (const end of [(s: Subject<void>) => s.complete(), (s: Subject<void>) => s.error(new Error('x'))]) {
        const request = new Subject<void>();
        const released: string[] = [];
        barrier.track(request);
        barrier.whenClear().subscribe(() => released.push('clear'));
        expect(released).toEqual([]);

        end(request);

        expect(released).toEqual(['clear']);
      }
    });
  });
});
