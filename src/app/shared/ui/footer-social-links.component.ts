import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { TranslateModule } from '@ngx-translate/core';

import { SiteSocialLinksService } from '../../core/api/site-social-links.service';
import { PublicSocialLink } from '../../core/models/public-lead.model';

/**
 * Footer social icons. Only links an administrator entered and enabled reach this list (the code ships none), and
 * nothing is rendered, not even a heading, when there are none. Icons are simple inline glyphs drawn with
 * currentColor (not official brand artwork) on a disc in the platform's brand colour (--brand-* tokens, light and dark),
 * so no extra request is needed.
 */
@Component({
  selector: 'app-footer-social-links',
  standalone: true,
  imports: [TranslateModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
          @if (socialLinks().length > 0) {
            <ul class="site-footer__social" [attr.aria-label]="'FOOTER.SOCIAL' | translate" data-testid="footer-social">
              @for (link of socialLinks(); track link.platform) {
                <li>
                  <a
                    class="site-footer__social-link"
                    [class]="'site-footer__social-link site-footer__social-link--' + link.platform.toLowerCase()"
                    [href]="link.url"
                    target="_blank"
                    rel="noopener noreferrer"
                    [attr.aria-label]="'FOOTER.SOCIAL_FOLLOW' | translate: { platform: link.platform }"
                    [attr.title]="link.platform"
                    [attr.data-testid]="'footer-social-' + link.platform.toLowerCase()"
                  >
                    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false">
                      @switch (link.platform) {
                        @case ('Facebook') {
                          <path fill="currentColor" d="M14 8h2.2V5h-2.6A3.6 3.6 0 0 0 10 8.6V11H8v3h2v6h3v-6h2.3l.5-3H13V8.8c0-.5.3-.8 1-.8z" />
                        }
                        @case ('Instagram') {
                          <rect x="4" y="4" width="16" height="16" rx="4.5" fill="none" stroke="currentColor" stroke-width="1.8" />
                          <circle cx="12" cy="12" r="3.6" fill="none" stroke="currentColor" stroke-width="1.8" />
                          <circle cx="16.7" cy="7.3" r="1.1" fill="currentColor" />
                        }
                        @case ('TikTok') {
                          <path fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" d="M14 4v10.2a3.4 3.4 0 1 1-3.4-3.4M14 4c.3 2.3 1.8 3.9 4.2 4.2" />
                        }
                        @case ('X') {
                          <path fill="currentColor" d="M17.8 4h2.9l-6.3 7.2L21.8 20h-5.8l-4.5-5.9L6.3 20H3.4l6.7-7.7L2.7 4h5.9l4.1 5.4zm-1 14.3h1.6L7.7 5.6H6z" />
                        }
                        @case ('YouTube') {
                          <rect x="3" y="6" width="18" height="12" rx="3.6" fill="none" stroke="currentColor" stroke-width="1.8" />
                          <path fill="currentColor" d="M10.2 9.4v5.2l4.6-2.6z" />
                        }
                      }
                    </svg>
                  </a>
                </li>
              }
            </ul>
          }
  `,
  styles: [`
    :host { display: block; }
    ul.site-footer__social { list-style: none; display: flex; flex-wrap: wrap; gap: .5rem; margin: .9rem 0 0; padding: 0; }
    /* White glyph on a brand-coloured disc so each platform is recognisable at a glance. Colours come from the
       --brand-* tokens (both themes); X and TikTok are black marks, so their disc is white in dark mode. */
    .site-footer__social-link {
      display: inline-flex; align-items: center; justify-content: center; width: 40px; height: 40px;
      border: 0; border-radius: 50%; background: var(--gray-600); color: var(--brand-glyph);
      text-decoration: none; transition: transform .18s ease, box-shadow .18s ease, filter .18s ease;
    }
    .site-footer__social-link--facebook { background: var(--brand-facebook); }
    .site-footer__social-link--youtube { background: var(--brand-youtube); }
    .site-footer__social-link--instagram {
      background: linear-gradient(45deg, var(--brand-instagram-1), var(--brand-instagram-2) 55%, var(--brand-instagram-3));
    }
    .site-footer__social-link--x, .site-footer__social-link--tiktok { background: var(--brand-mono-bg); color: var(--brand-mono-fg); }
    a.site-footer__social-link:focus-visible { outline: 2px solid var(--gold-text); outline-offset: 3px; }
    .site-footer__social-link:hover, .site-footer__social-link:focus-visible {
      transform: translateY(-2px); filter: brightness(1.1); box-shadow: var(--shadow-md); text-decoration: none;
    }
    @media (prefers-reduced-motion: reduce) { .site-footer__social-link { transition: none; } .site-footer__social-link:hover { transform: none; } }
    @media (max-width: 480px) { a.site-footer__social-link { min-height: 44px; width: 44px; height: 44px; } }
  `]
})
export class FooterSocialLinksComponent {
  readonly socialLinks = toSignal(inject(SiteSocialLinksService).getPublic(), { initialValue: [] as PublicSocialLink[] });
}
