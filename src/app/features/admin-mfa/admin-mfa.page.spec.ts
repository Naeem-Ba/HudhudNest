import { safeReturnUrl } from './admin-mfa.page';

describe('safeReturnUrl', () => {
  it('keeps same-site paths', () => expect(safeReturnUrl('/admin/users?x=1')).toBe('/admin/users?x=1'));
  it('rejects external and protocol-relative targets', () => {
    expect(safeReturnUrl('https://evil.example')).toBe('/home');
    expect(safeReturnUrl('//evil.example')).toBe('/home');
    expect(safeReturnUrl('/\\evil.example')).toBe('/home');
    expect(safeReturnUrl(null)).toBe('/home');
  });
});

import { HttpErrorResponse } from '@angular/common/http';
import { isAdminMfaRequired } from '../../core/interceptors/api-error.interceptor';

describe('isAdminMfaRequired', () => {
  it('matches only a 403 carrying ADMIN_MFA_REQUIRED', () => {
    expect(isAdminMfaRequired(new HttpErrorResponse({ status: 403, error: { code: 'ADMIN_MFA_REQUIRED' } }))).toBeTrue();
    expect(isAdminMfaRequired(new HttpErrorResponse({ status: 403, error: { code: 'OTHER' } }))).toBeFalse();
    expect(isAdminMfaRequired(new HttpErrorResponse({ status: 401, error: { code: 'ADMIN_MFA_REQUIRED' } }))).toBeFalse();
  });
});
