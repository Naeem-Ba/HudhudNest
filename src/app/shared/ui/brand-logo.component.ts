import { ChangeDetectionStrategy, Component, Input } from '@angular/core';

import { ImageFallbackDirective } from '../directives/image-fallback.directive';

/**
 * The HudhudNest logo. One component for the header and the footer so both always draw the same files with the same
 * proportions (before, the footer wrote the name as plain text and the header carried its own copy of the markup).
 *
 * Proportions: the box is sized from its WIDTH (--brand-logo-width, default 134px) and its height follows from the
 * aspect ratio, never the other way round. A narrow parent can therefore shrink the logo (max-width: 100%) without
 * stretching it. The two files differ by one pixel in height (480x151 and 480x153), so both are drawn inside the same
 * 480:152 box with object-fit: contain: switching theme does not move anything.
 */
@Component({
  selector: 'app-brand-logo',
  standalone: true,
  imports: [ImageFallbackDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <!-- WebP: 18 kB instead of 50 kB. width/height reserve the box before the file arrives. -->
    <img
      class="brand-logo brand-logo--light"
      data-testid="brand-logo"
      src="/images/horizontal-logo-480.webp"
      width="480"
      height="151"
      alt="HudhudNest"
      [attr.loading]="loading"
      appImageFallback="/images/no-image.svg"
    />
    <img
      class="brand-logo brand-logo--dark"
      src="/images/horizontal-logo-dark-480.webp"
      width="480"
      height="153"
      alt=""
      aria-hidden="true"
      loading="lazy"
      appImageFallback="/images/no-image.svg"
    />
  `,
  styles: [`
    :host { display: inline-block; min-width: 0; max-width: 100%; line-height: 0; }
    .brand-logo {
      display: block;
      width: var(--brand-logo-width, 134px);
      max-width: 100%;
      height: auto;
      aspect-ratio: 480 / 152;
      object-fit: contain;
    }
    /* Two files: dark lettering for the light theme, light lettering for the dark theme. */
    .brand-logo--dark { display: none; }
    :host-context([data-theme="dark"]) .brand-logo--light { display: none; }
    :host-context([data-theme="dark"]) .brand-logo--dark { display: block; }
  `]
})
export class BrandLogoComponent {
  /** Header: 'eager' (first thing on screen). Footer: 'lazy' (below the fold, no reason to fetch it early). */
  @Input() loading: 'eager' | 'lazy' = 'eager';
}
