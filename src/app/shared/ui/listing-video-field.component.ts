import {
  ChangeDetectionStrategy, ChangeDetectorRef, Component, EventEmitter, Input, OnDestroy, Output, inject, signal
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';
import { firstValueFrom } from 'rxjs';
import { ListingVideoApiService } from '../../core/api/listing-video-api.service';
import { ListingVideo } from '../../core/models/property.model';
import {
  LISTING_VIDEO_MAX_BYTES, LISTING_VIDEO_MAX_SECONDS, ListingVideoError, ListingVideoErrorCode, VideoUploadHandle,
  checkVideoFile, formatVideoDuration, formatVideoSizeMb, readVideoDuration, uploadVideoToStore, videoErrorCodeOf
} from '../utils/listing-video';

type Phase = 'idle' | 'uploading' | 'failed' | 'deleting';

/**
 * One video per listing, inside the listing form (2026-12-02).
 *
 * The user picks a file and sees it play before anything is sent. Nothing is uploaded until the listing is saved:
 * the form then calls {@link uploadFor}, which signs, uploads straight to the media store with progress and a cancel
 * button, and has the SERVER verify the stored file. A failed upload offers retry or "continue without video"; the
 * listing itself is already saved by then. A saved video can be replaced (the old one stays until the new one is
 * verified) or deleted; the photos are never touched. No video autoplays, and a saved video is not downloaded until
 * the user presses play.
 */
@Component({
  selector: 'app-listing-video-field',
  standalone: true,
  imports: [CommonModule, TranslateModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="lvf" data-testid="listing-video-field">
      <p class="lvf__limits">
        {{ 'LISTING_VIDEO.LIMITS' | translate: { seconds: maxSeconds, mb: maxMb } }}
      </p>

      <!-- The saved video (edit mode) -->
      <div class="lvf__card" *ngIf="existing as saved" data-testid="listing-video-existing">
        <video class="lvf__player" controls preload="none" playsinline
               [attr.poster]="saved.posterUrl || null" [src]="saved.url"
               [attr.aria-label]="'LISTING_VIDEO.PLAYER_LABEL' | translate"></video>
        <p class="lvf__meta" *ngIf="saved.durationSeconds">
          {{ 'LISTING_VIDEO.META' | translate: { duration: duration(saved.durationSeconds), mb: sizeMb(saved.sizeBytes) } }}
        </p>
        <div class="lvf__row" *ngIf="phase() !== 'uploading'">
          <button type="button" class="lvf__btn lvf__btn--danger" data-testid="listing-video-delete"
                  [disabled]="phase() === 'deleting' || !propertyId" (click)="confirmingDelete.set(true)"
                  *ngIf="!confirmingDelete()">
            {{ 'LISTING_VIDEO.DELETE' | translate }}
          </button>
          <ng-container *ngIf="confirmingDelete()">
            <span class="lvf__confirm">{{ 'LISTING_VIDEO.DELETE_CONFIRM' | translate }}</span>
            <button type="button" class="lvf__btn lvf__btn--danger" data-testid="listing-video-delete-yes"
                    [disabled]="phase() === 'deleting'" (click)="deleteSaved()">{{ 'LISTING_VIDEO.DELETE_YES' | translate }}</button>
            <button type="button" class="lvf__btn" (click)="confirmingDelete.set(false)">{{ 'LISTING_VIDEO.DELETE_NO' | translate }}</button>
          </ng-container>
        </div>
      </div>

      <!-- The chosen file, before it is uploaded -->
      <div class="lvf__card" *ngIf="file() as chosen" data-testid="listing-video-staged">
        <video class="lvf__player" controls preload="metadata" playsinline muted
               [src]="previewUrl()" [attr.aria-label]="'LISTING_VIDEO.PREVIEW_LABEL' | translate"></video>
        <p class="lvf__meta">
          {{ chosen.name }} · {{ sizeMb(chosen.size) }} MB<ng-container *ngIf="previewDuration() as d"> · {{ duration(d) }}</ng-container>
        </p>
        <p class="lvf__hint" *ngIf="previewUnreadable()">{{ 'LISTING_VIDEO.PREVIEW_UNAVAILABLE' | translate }}</p>
        <p class="lvf__hint" *ngIf="phase() === 'idle'">
          {{ (existing ? 'LISTING_VIDEO.WILL_REPLACE' : 'LISTING_VIDEO.WILL_UPLOAD') | translate }}
        </p>

        <div class="lvf__progress" *ngIf="phase() === 'uploading'">
          <div class="lvf__bar" role="progressbar" aria-valuemin="0" aria-valuemax="100"
               [attr.aria-valuenow]="percent()" [attr.aria-label]="'LISTING_VIDEO.PROGRESS_LABEL' | translate">
            <div class="lvf__bar-fill" [style.width.%]="percent()"></div>
          </div>
          <span class="lvf__percent" data-testid="listing-video-percent">{{ percent() }}%</span>
          <button type="button" class="lvf__btn" data-testid="listing-video-cancel" (click)="cancelUpload()">
            {{ 'LISTING_VIDEO.CANCEL' | translate }}
          </button>
        </div>
        <p class="lvf__status" *ngIf="status() === 'verifying'">{{ 'LISTING_VIDEO.VERIFYING' | translate }}</p>

        <div class="lvf__row" *ngIf="phase() === 'failed'">
          <button type="button" class="lvf__btn lvf__btn--primary" data-testid="listing-video-retry" *ngIf="canRetry()"
                  (click)="decide('retry')">
            {{ 'LISTING_VIDEO.RETRY' | translate }}
          </button>
          <button type="button" class="lvf__btn" data-testid="listing-video-skip" (click)="decide('skip')">
            {{ 'LISTING_VIDEO.CONTINUE_WITHOUT' | translate }}
          </button>
        </div>
        <button type="button" class="lvf__btn" data-testid="listing-video-unstage" *ngIf="phase() === 'idle'" (click)="unstage()">
          {{ 'LISTING_VIDEO.REMOVE_CHOSEN' | translate }}
        </button>
      </div>

      <p class="lvf__error" role="alert" data-testid="listing-video-error" *ngIf="errorCode() as code">
        {{ 'LISTING_VIDEO.ERRORS.' + code | translate: { seconds: maxSeconds, mb: maxMb } }}
        <ng-container *ngIf="phase() === 'failed'"> {{ 'LISTING_VIDEO.LISTING_SAVED' | translate }}</ng-container>
      </p>

      <label class="lvf__pick" *ngIf="phase() === 'idle'">
        <input type="file" accept="video/mp4,.mp4" class="lvf__input" data-testid="listing-video-input"
               [attr.aria-label]="'LISTING_VIDEO.CHOOSE' | translate" (change)="onPick($event)" />
        <span class="lvf__btn lvf__btn--pick">
          {{ (existing || file() ? 'LISTING_VIDEO.REPLACE' : 'LISTING_VIDEO.CHOOSE') | translate }}
        </span>
      </label>
    </div>
  `,
  styles: [`
    .lvf { display: flex; flex-direction: column; gap: .75rem; }
    .lvf__limits, .lvf__meta, .lvf__hint, .lvf__status { margin: 0; font-size: .8125rem; color: var(--gray-500, #6b7280); }
    .lvf__card { display: flex; flex-direction: column; gap: .5rem; padding: .75rem; border: 1px solid var(--border, #e2e8f0);
      border-radius: var(--r-md, 10px); background: var(--surface, #fff); }
    .lvf__player { width: 100%; max-height: 22rem; border-radius: var(--r-sm, 8px); background: #000; }
    .lvf__row { display: flex; flex-wrap: wrap; align-items: center; gap: .5rem; }
    .lvf__confirm { font-size: .875rem; }
    .lvf__progress { display: flex; align-items: center; gap: .75rem; }
    .lvf__bar { flex: 1; height: .5rem; border-radius: 999px; background: var(--gray-200, #e5e7eb); overflow: hidden; }
    .lvf__bar-fill { height: 100%; background: var(--primary, #c9a227); transition: width .15s linear; }
    .lvf__percent { min-width: 3ch; font-size: .8125rem; font-variant-numeric: tabular-nums; }
    .lvf__error { margin: 0; padding: .5rem .75rem; border-radius: var(--r-sm, 8px); background: var(--danger-soft, #fef2f2);
      color: var(--danger, #b91c1c); font-size: .875rem; }
    .lvf__input { position: absolute; inline-size: 1px; block-size: 1px; opacity: 0; overflow: hidden; }
    .lvf__pick { position: relative; align-self: flex-start; }
    .lvf__btn { min-height: 2.5rem; padding: .5rem 1rem; border: 1px solid var(--border, #cbd5e1); border-radius: var(--r-md, 10px);
      background: var(--surface, #fff); color: var(--text-strong, #0f172a); font: inherit; font-size: .875rem; cursor: pointer; }
    .lvf__btn--primary { background: var(--primary, #c9a227); border-color: var(--primary, #c9a227); }
    .lvf__btn--danger { color: var(--danger, #b91c1c); border-color: var(--danger, #b91c1c); }
    .lvf__btn--pick { display: inline-flex; align-items: center; }
    .lvf__input:focus-visible + .lvf__btn--pick, .lvf__btn:focus-visible { outline: 2px solid var(--border-focus, #c9a227); outline-offset: 2px; }
    .lvf__btn:disabled { opacity: .55; cursor: not-allowed; }
  `]
})
export class ListingVideoFieldComponent implements OnDestroy {
  private readonly api = inject(ListingVideoApiService);
  private readonly cdr = inject(ChangeDetectorRef);

  /** The listing the video belongs to once it is saved; null while the listing is being created. */
  @Input() propertyId: string | null = null;
  /** The saved video (edit mode). */
  @Input() existing: ListingVideo | null = null;
  @Output() existingChange = new EventEmitter<ListingVideo | null>();

  /** The browser-side steps, replaceable in tests (no real network or media decoding there). */
  uploader: typeof uploadVideoToStore = uploadVideoToStore;
  durationReader: typeof readVideoDuration = readVideoDuration;

  readonly maxSeconds = LISTING_VIDEO_MAX_SECONDS;
  readonly maxMb = LISTING_VIDEO_MAX_BYTES / 1_000_000;

  readonly file = signal<File | null>(null);
  readonly previewUrl = signal<string | null>(null);
  readonly previewDuration = signal<number | null>(null);
  readonly previewUnreadable = signal(false);
  readonly phase = signal<Phase>('idle');
  readonly percent = signal(0);
  readonly status = signal<'' | 'verifying'>('');
  readonly errorCode = signal<ListingVideoErrorCode | null>(null);
  readonly confirmingDelete = signal(false);

  private handle: VideoUploadHandle | null = null;
  private cancelled = false;
  private decision: ((d: 'retry' | 'skip') => void) | null = null;

  /** True when a video was chosen and still has to be uploaded (the form checks this when it saves). */
  hasStagedFile(): boolean {
    return this.file() !== null;
  }

  /** Retrying helps only when the trouble was the connection or the store; a file the rules refuse is refused again. */
  canRetry(): boolean {
    const code = this.errorCode();
    return code === null || code === 'VIDEO_NETWORK' || code === 'VIDEO_UPLOAD_FAILED' || code === 'VIDEO_NOT_UPLOADED';
  }

  duration = formatVideoDuration;
  sizeMb = (bytes?: number | null): string => formatVideoSizeMb(bytes ?? 0);

  async onPick(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const chosen = input.files?.[0] ?? null;
    input.value = '';
    if (!chosen) return;

    this.errorCode.set(null);
    const problem = checkVideoFile(chosen);
    if (problem) {
      this.unstage();
      this.errorCode.set(problem);
      return;
    }

    this.unstage();
    const url = URL.createObjectURL(chosen);
    this.file.set(chosen);
    this.previewUrl.set(url);

    const seconds = await this.durationReader(url);
    if (this.file() !== chosen) return; // another file was picked meanwhile
    this.previewDuration.set(seconds);
    this.previewUnreadable.set(seconds === null);
    if (seconds !== null && seconds > LISTING_VIDEO_MAX_SECONDS) {
      this.unstage();
      this.errorCode.set('VIDEO_TOO_LONG');
    }
    this.cdr.markForCheck();
  }

  unstage(): void {
    const url = this.previewUrl();
    if (url) URL.revokeObjectURL(url);
    this.file.set(null);
    this.previewUrl.set(null);
    this.previewDuration.set(null);
    this.previewUnreadable.set(false);
    this.errorCode.set(null);
    this.percent.set(0);
    this.phase.set('idle');
    this.status.set('');
  }

  /**
   * Uploads the chosen video to the saved listing. Resolves true when the video is stored and verified (or nothing was
   * chosen), false when the user chose to continue without it. Never rejects: failures are shown with retry/skip.
   */
  async uploadFor(propertyId: string): Promise<boolean> {
    const chosen = this.file();
    if (!chosen) return true;

    for (;;) {
      this.errorCode.set(null);
      this.cancelled = false;
      this.phase.set('uploading');
      this.percent.set(0);
      this.status.set('');
      try {
        const session = await firstValueFrom(this.api.createUploadSession(propertyId));
        if (chosen.size > session.maxBytes) throw new ListingVideoError('VIDEO_TOO_LARGE');

        this.handle = this.uploader(session, chosen, fraction => {
          this.percent.set(Math.round(fraction * 100));
          this.cdr.markForCheck();
        });
        await this.handle.promise;
        this.handle = null;

        this.status.set('verifying');
        const video = await firstValueFrom(this.api.confirm(propertyId, session.sessionId));
        this.existing = video;
        this.existingChange.emit(video);
        this.unstage();
        this.cdr.markForCheck();
        return true;
      } catch (error) {
        this.handle = null;
        this.status.set('');
        const aborted = this.cancelled || (error instanceof ListingVideoError && error.code === 'ABORTED');
        this.errorCode.set(aborted ? null : videoErrorCodeOf(error));
        this.phase.set('failed');
        this.cdr.markForCheck();
        // A file the server refused will be refused again: keep "retry" for network/provider trouble only.
        const decision = await new Promise<'retry' | 'skip'>(resolve => (this.decision = resolve));
        this.decision = null;
        if (decision === 'skip') {
          this.unstage();
          this.cdr.markForCheck();
          return false;
        }
      }
    }
  }

  cancelUpload(): void {
    this.cancelled = true;
    this.handle?.abort();
  }

  decide(choice: 'retry' | 'skip'): void {
    this.decision?.(choice);
  }

  async deleteSaved(): Promise<void> {
    if (!this.propertyId) return;
    this.phase.set('deleting');
    this.errorCode.set(null);
    try {
      await firstValueFrom(this.api.delete(this.propertyId));
      this.existing = null;
      this.existingChange.emit(null);
    } catch (error) {
      this.errorCode.set(videoErrorCodeOf(error));
    } finally {
      this.confirmingDelete.set(false);
      this.phase.set('idle');
      this.cdr.markForCheck();
    }
  }

  ngOnDestroy(): void {
    this.handle?.abort();
    const url = this.previewUrl();
    if (url) URL.revokeObjectURL(url);
  }
}
