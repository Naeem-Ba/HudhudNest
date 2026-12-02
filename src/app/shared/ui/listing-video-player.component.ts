import { ChangeDetectionStrategy, ChangeDetectorRef, Component, ElementRef, Input, ViewChild, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';
import { ListingVideo } from '../../core/models/property.model';
import { formatVideoDuration } from '../utils/listing-video';

/**
 * The listing's video on its detail page. Nothing of the video is requested until the visitor presses the poster:
 * before that there is only the still frame (a small image) and a button, so the page loads as fast as without a
 * video and search lists never touch it. Playing starts from that tap, never by itself, and it keeps the browser's
 * own controls (sound, fullscreen, seek). A video that cannot play says so instead of showing a black box.
 */
@Component({
  selector: 'app-listing-video-player',
  standalone: true,
  imports: [CommonModule, TranslateModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="lvp" *ngIf="video as v" data-testid="listing-video-player" [attr.aria-label]="'LISTING_VIDEO.SECTION' | translate">
      <button type="button" class="lvp__poster" *ngIf="!started()" data-testid="listing-video-play" (click)="start()"
              [attr.aria-label]="'LISTING_VIDEO.WATCH' | translate">
        <img *ngIf="v.posterUrl" class="lvp__img" [src]="v.posterUrl" alt="" loading="lazy" decoding="async" />
        <span class="lvp__play" aria-hidden="true">▶</span>
        <span class="lvp__label">
          {{ 'LISTING_VIDEO.WATCH' | translate }}<ng-container *ngIf="v.durationSeconds"> · {{ duration(v.durationSeconds) }}</ng-container>
        </span>
      </button>
      <video #player class="lvp__video" *ngIf="started()" controls playsinline preload="auto"
             [attr.poster]="v.posterUrl || null" [src]="v.url" (error)="failed.set(true)"
             [attr.aria-label]="'LISTING_VIDEO.PLAYER_LABEL' | translate"></video>
      <p class="lvp__error" role="alert" *ngIf="failed()">{{ 'LISTING_VIDEO.PLAY_FAILED' | translate }}</p>
    </section>
  `,
  styles: [`
    :host { display: block; }
    .lvp { position: relative; border-radius: var(--r-lg); overflow: hidden; background: var(--inverse-bg); }
    .lvp__poster { position: relative; display: grid; place-items: center; inline-size: 100%; aspect-ratio: 16 / 9; padding: 0;
      border: 0; background: var(--inverse-bg); color: var(--inverse-text); cursor: pointer; font: inherit; }
    .lvp__img { position: absolute; inset: 0; inline-size: 100%; block-size: 100%; object-fit: cover; opacity: .85; }
    .lvp__play { position: relative; display: grid; place-items: center; inline-size: 4rem; block-size: 4rem; border-radius: 50%;
      background: color-mix(in srgb, var(--inverse-bg) 60%, transparent); font-size: 1.5rem; }
    .lvp__label { position: absolute; inset-inline-start: .75rem; inset-block-end: .75rem; padding: .25rem .6rem; border-radius: 999px;
      background: color-mix(in srgb, var(--inverse-bg) 60%, transparent); font-size: .8125rem; }
    .lvp__poster:focus-visible { outline: 3px solid var(--border-focus); outline-offset: -3px; }
    .lvp__video { display: block; inline-size: 100%; max-block-size: 70vh; background: var(--inverse-bg); }
    .lvp__error { margin: 0; padding: .75rem; background: var(--danger-soft); color: var(--danger); font-size: .875rem; }
  `]
})
export class ListingVideoPlayerComponent {
  private readonly cdr = inject(ChangeDetectorRef);

  @Input() video: ListingVideo | null | undefined = null;
  @ViewChild('player') private player?: ElementRef<HTMLVideoElement>;

  readonly started = signal(false);
  readonly failed = signal(false);
  duration = formatVideoDuration;

  /** The visitor pressed the poster: only now does the browser start fetching the file. */
  start(): void {
    this.started.set(true);
    this.failed.set(false);
    this.cdr.detectChanges();
    // A tap is a user gesture, so playing with sound is allowed; if the browser still refuses, the controls remain.
    void this.player?.nativeElement.play().catch(() => undefined);
  }
}
