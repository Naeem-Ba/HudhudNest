import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, ChangeDetectorRef, Component, inject, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { AdminMfaApiService, AdminMfaSetup } from './admin-mfa-api.service';

/** Only same-site relative paths are followed after the step-up (no open redirect). */
export function safeReturnUrl(value: string | null | undefined): string {
  return value && value.startsWith('/') && !value.startsWith('//') && !value.includes('\\') ? value : '/home';
}

type Step = 'loading' | 'setup' | 'recovery' | 'verify';

@Component({
  selector: 'app-admin-mfa',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, FormsModule, TranslateModule],
  template: `
    <section class="mfa">
      <div class="mfa__card">
        <h1>{{ 'ADMIN_MFA.TITLE' | translate }}</h1>

        <ng-container *ngIf="step === 'setup'">
          <p>{{ 'ADMIN_MFA.SETUP_INTRO' | translate }}</p>
          <button *ngIf="!setup" class="btn btn--primary" type="button" (click)="begin()" [disabled]="busy">
            {{ 'ADMIN_MFA.SETUP_START' | translate }}
          </button>
          <ng-container *ngIf="setup">
            <p>{{ 'ADMIN_MFA.SETUP_KEY' | translate }}</p>
            <code dir="ltr" class="mfa__secret">{{ setup.secret }}</code>
            <label>{{ 'ADMIN_MFA.CODE_LABEL' | translate }}
              <input dir="ltr" inputmode="numeric" autocomplete="one-time-code" [(ngModel)]="code" maxlength="12" />
            </label>
            <button class="btn btn--primary" type="button" (click)="confirm()" [disabled]="busy || !code.trim()">
              {{ 'ADMIN_MFA.CONFIRM' | translate }}
            </button>
          </ng-container>
        </ng-container>

        <ng-container *ngIf="step === 'recovery'">
          <p>{{ 'ADMIN_MFA.RECOVERY_INTRO' | translate }}</p>
          <ul dir="ltr" class="mfa__codes"><li *ngFor="let c of recoveryCodes">{{ c }}</li></ul>
          <button class="btn btn--primary" type="button" (click)="step = 'verify'; code = ''">
            {{ 'ADMIN_MFA.RECOVERY_SAVED' | translate }}
          </button>
        </ng-container>

        <ng-container *ngIf="step === 'verify'">
          <p>{{ 'ADMIN_MFA.VERIFY_INTRO' | translate }}</p>
          <label>{{ 'ADMIN_MFA.CODE_LABEL' | translate }}
            <input dir="ltr" inputmode="numeric" autocomplete="one-time-code" [(ngModel)]="code" maxlength="12"
                   (keyup.enter)="verify()" />
          </label>
          <button class="btn btn--primary" type="button" (click)="verify()" [disabled]="busy || !code.trim()">
            {{ 'ADMIN_MFA.VERIFY' | translate }}
          </button>
        </ng-container>

        <p *ngIf="error" class="mfa__error" role="alert">{{ error | translate }}</p>
      </div>
    </section>
  `,
  styles: [`
    .mfa { min-height: 60vh; display: grid; place-items: center; padding: clamp(1rem, 3vw, 2rem); }
    .mfa__card { width: min(480px, 100%); display: grid; gap: var(--space-4); padding: var(--space-8) var(--space-6);
      background: var(--surface); border: 1px solid var(--border); border-radius: var(--r-lg); box-shadow: var(--shadow-sm); }
    .mfa__secret { word-break: break-all; padding: var(--space-3); background: var(--surface-2, #f4f4f4); border-radius: var(--r-md, 8px); }
    .mfa__codes { columns: 2; padding-inline-start: var(--space-5); font-family: monospace; }
    .mfa input { width: 100%; }
    .mfa__error { color: var(--danger, #b00020); }
  `]
})
export class AdminMfaPage implements OnInit {
  private readonly api = inject(AdminMfaApiService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly cdr = inject(ChangeDetectorRef);

  step: Step = 'loading';
  setup: AdminMfaSetup | null = null;
  recoveryCodes: string[] = [];
  code = '';
  busy = false;
  error = '';

  ngOnInit(): void {
    this.api.status().subscribe({
      next: s => this.go(s.verified ? 'done' : s.enrolled ? 'verify' : 'setup'),
      error: () => this.fail('ADMIN_MFA.ERRORS.GENERIC')
    });
  }

  begin(): void {
    this.run(this.api.setup(), s => { this.setup = s; });
  }

  confirm(): void {
    this.run(this.api.confirm(this.code.trim()), r => { this.recoveryCodes = r.recoveryCodes; this.step = 'recovery'; });
  }

  verify(): void {
    this.run(this.api.verify(this.code.trim()), () => this.go('done'));
  }

  private go(next: Step | 'done'): void {
    if (next === 'done') {
      void this.router.navigateByUrl(safeReturnUrl(this.route.snapshot.queryParamMap.get('returnUrl')));
      return;
    }
    this.step = next;
    this.cdr.markForCheck();
  }

  private run<T>(obs: import('rxjs').Observable<T>, ok: (v: T) => void): void {
    this.busy = true; this.error = '';
    obs.subscribe({
      next: v => { this.busy = false; ok(v); this.cdr.markForCheck(); },
      error: (e: { status?: number }) => {
        this.busy = false;
        this.fail(e?.status === 423 ? 'ADMIN_MFA.ERRORS.LOCKED' : e?.status === 400 ? 'ADMIN_MFA.ERRORS.INVALID' : 'ADMIN_MFA.ERRORS.GENERIC');
      }
    });
  }

  private fail(key: string): void { this.error = key; this.cdr.markForCheck(); }
}
