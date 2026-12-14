import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { of } from 'rxjs';

import { HudhudAiApiService } from '../../core/api/hudhud-ai-api.service';
import { FAB_BODY_CLASS, HudhudAiLauncherComponent } from './hudhud-ai-launcher.component';

@Component({ standalone: true, template: '' })
class Page {}

describe('HudhudAiLauncherComponent: body class that lets the footer keep clear of the button', () => {
  async function setup(enabled: boolean) {
    TestBed.configureTestingModule({
      imports: [HudhudAiLauncherComponent, TranslateModule.forRoot()],
      providers: [
        provideRouter([{ path: 'home', component: Page }, { path: 'admin/users', component: Page }]),
        { provide: HudhudAiApiService, useValue: { status: () => of({ enabled, guestsEnabled: enabled, modelAvailable: enabled, maxMessageCharacters: 800 }) } }
      ]
    });
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/home');
    const fixture = TestBed.createComponent(HudhudAiLauncherComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    return { fixture, router };
  }

  afterEach(() => document.body.classList.remove(FAB_BODY_CLASS));

  it('is set while the button is on the page', async () => {
    const { fixture } = await setup(true);
    expect(fixture.nativeElement.querySelector('[data-testid="ai-fab"]')).not.toBeNull();
    expect(document.body.classList).toContain(FAB_BODY_CLASS);
  });

  it('is not set while the assistant is switched off (the default): pages keep their normal height', async () => {
    const { fixture } = await setup(false);
    expect(fixture.nativeElement.querySelector('[data-testid="ai-fab"]')).toBeNull();
    expect(document.body.classList).not.toContain(FAB_BODY_CLASS);
  });

  it('follows the page: removed where the button is hidden (admin), back where it shows', async () => {
    const { fixture, router } = await setup(true);
    await router.navigateByUrl('/admin/users');
    fixture.detectChanges();
    await fixture.whenStable();
    expect(document.body.classList).not.toContain(FAB_BODY_CLASS);
    await router.navigateByUrl('/home');
    fixture.detectChanges();
    await fixture.whenStable();
    expect(document.body.classList).toContain(FAB_BODY_CLASS);
  });

  it('is removed when the launcher goes away', async () => {
    const { fixture } = await setup(true);
    fixture.destroy();
    expect(document.body.classList).not.toContain(FAB_BODY_CLASS);
  });
});
