import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { TranslateModule } from '@ngx-translate/core';
import { of, throwError } from 'rxjs';

import { SiteSocialLinksService } from '../../core/api/site-social-links.service';
import { ToastService } from '../../shared/services/toast.service';
import { AdminSocialLinksPage } from './admin-social-links.page';

describe('AdminSocialLinksPage', () => {
  let api: jasmine.SpyObj<SiteSocialLinksService>;
  let toast: jasmine.SpyObj<ToastService>;

  function create() {
    TestBed.configureTestingModule({
      imports: [AdminSocialLinksPage, TranslateModule.forRoot()],
      providers: [{ provide: SiteSocialLinksService, useValue: api }, { provide: ToastService, useValue: toast }]
    });
    const f = TestBed.createComponent(AdminSocialLinksPage);
    f.detectChanges();
    return f;
  }

  beforeEach(() => {
    api = jasmine.createSpyObj('SiteSocialLinksService', ['getAdmin', 'save']);
    toast = jasmine.createSpyObj('ToastService', ['success', 'error', 'info']);
    api.getAdmin.and.returnValue(of([{ platform: 'Facebook', url: 'https://www.facebook.com/x', isActive: true, sortOrder: 0, isConfigured: true }]));
  });

  it('shows all four platforms, empty and disabled unless configured (nothing is hard-coded)', () => {
    const f = create();
    const rows = f.componentInstance.rows();
    expect(rows.map(r => r.platform)).toEqual(['Facebook', 'Instagram', 'TikTok', 'YouTube', 'X']);
    expect(rows.find(r => r.platform === 'Instagram')).toEqual(jasmine.objectContaining({ url: '', isActive: false }));
    expect(rows.find(r => r.platform === 'Facebook')?.isActive).toBeTrue();
  });

  it('saves one platform with its address, switch and order', () => {
    api.save.and.returnValue(of({ platform: 'TikTok', url: 'https://www.tiktok.com/@x', isActive: true, sortOrder: 2, isConfigured: true }));
    const f = create();
    const row = f.componentInstance.rows().find(r => r.platform === 'TikTok')!;
    row.url = ' https://www.tiktok.com/@x ';
    row.isActive = true;
    row.sortOrder = 2;
    f.componentInstance.save(row);
    expect(api.save).toHaveBeenCalledWith('TikTok', { url: 'https://www.tiktok.com/@x', isActive: true, sortOrder: 2 });
    expect(toast.success).toHaveBeenCalled();
  });

  it('tells the administrator when the server refuses the address', () => {
    api.save.and.returnValue(throwError(() => new HttpErrorResponse({ status: 400, error: {} })));
    const f = create();
    f.componentInstance.save(f.componentInstance.rows()[1]);
    expect(toast.error).toHaveBeenCalled();
  });
});
