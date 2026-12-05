import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { TranslateModule, TranslateService } from '@ngx-translate/core';

import { apiErrorText } from '../../core/api/api-error-text';
import { SiteSocialLinksService } from '../../core/api/site-social-links.service';
import { AdminSocialLink, SOCIAL_PLATFORMS, SiteSocialPlatform } from '../../core/models/public-lead.model';
import { ToastService } from '../../shared/services/toast.service';
import { LoadingSpinnerComponent } from '../../shared/ui/loading-spinner.component';

interface Row { platform: SiteSocialPlatform; url: string; isActive: boolean; sortOrder: number; saving: boolean; }

/**
 * Footer social links. Nothing is pre-filled: a platform appears in the footer only after an administrator enters
 * its official address and enables it. The server accepts only https addresses on that platform's own domain.
 */
@Component({
  selector: 'app-admin-social-links-page',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, TranslateModule, LoadingSpinnerComponent],
  styleUrl: '../../features/leads/leads-shared.scss',
  template: `
    <section class="page" data-testid="admin-social-links-page">
      <header class="page-header">
        <h1>{{ 'SOCIAL_ADMIN.TITLE' | translate }}</h1>
        <p>{{ 'SOCIAL_ADMIN.SUBTITLE' | translate }}</p>
      </header>
      @if (loading()) { <app-loading-spinner [label]="'COMMON.LOADING' | translate" /> }
      @if (failed()) { <p class="error" role="alert">{{ 'LEADS.LOAD_ERROR' | translate }} <button type="button" class="link-btn" (click)="load()">{{ 'COMMON.RETRY' | translate }}</button></p> }

      @for (r of rows(); track r.platform) {
        <div class="card" [attr.data-testid]="'social-row-' + r.platform.toLowerCase()">
          <h2>{{ r.platform }}</h2>
          <div class="filters">
            <div class="field" style="flex:3 1 280px">
              <label [for]="'url-' + r.platform">{{ 'SOCIAL_ADMIN.URL' | translate }}</label>
              <input [id]="'url-' + r.platform" type="url" dir="ltr" [(ngModel)]="r.url" placeholder="https://" />
            </div>
            <div class="field" style="flex:0 1 100px">
              <label [for]="'order-' + r.platform">{{ 'SOCIAL_ADMIN.ORDER' | translate }}</label>
              <input [id]="'order-' + r.platform" type="number" min="0" max="99" [(ngModel)]="r.sortOrder" />
            </div>
            <label><input type="checkbox" [(ngModel)]="r.isActive" [attr.data-testid]="'social-active-' + r.platform.toLowerCase()" /> {{ 'SOCIAL_ADMIN.ACTIVE' | translate }}</label>
            <button type="button" class="btn btn--primary" [disabled]="r.saving" (click)="save(r)" [attr.data-testid]="'social-save-' + r.platform.toLowerCase()">{{ 'COMMON.SAVE' | translate }}</button>
          </div>
          <p class="meta">{{ 'SOCIAL_ADMIN.HINT' | translate }}</p>
        </div>
      }
    </section>
  `
})
export class AdminSocialLinksPage implements OnInit {
  private readonly api = inject(SiteSocialLinksService);
  private readonly toast = inject(ToastService);
  private readonly translate = inject(TranslateService);
  private readonly destroyRef = inject(DestroyRef);

  readonly rows = signal<Row[]>([]);
  readonly loading = signal(false);
  readonly failed = signal(false);

  ngOnInit(): void { this.load(); }

  load(): void {
    this.loading.set(true);
    this.failed.set(false);
    this.api.getAdmin().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: links => { this.rows.set(SOCIAL_PLATFORMS.map((p, i) => this.toRow(p, links.find(l => l.platform === p), i))); this.loading.set(false); },
      error: () => { this.loading.set(false); this.failed.set(true); }
    });
  }

  private toRow(platform: SiteSocialPlatform, link: AdminSocialLink | undefined, index: number): Row {
    return { platform, url: link?.url ?? '', isActive: link?.isActive ?? false, sortOrder: link?.sortOrder ?? index, saving: false };
  }

  save(row: Row): void {
    row.saving = true;
    this.api.save(row.platform, { url: row.url.trim() || null, isActive: row.isActive, sortOrder: Number(row.sortOrder) || 0 }).subscribe({
      next: saved => { row.saving = false; row.url = saved.url ?? ''; row.isActive = saved.isActive; this.rows.update(r => [...r]); this.toast.success(this.translate.instant('SOCIAL_ADMIN.SAVED')); },
      error: err => { row.saving = false; this.rows.update(r => [...r]); this.toast.error(apiErrorText(err) ?? this.translate.instant('SOCIAL_ADMIN.INVALID')); }
    });
  }
}
