import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';

import { BrandLogoComponent } from './brand-logo.component';
import { FooterSocialLinksComponent } from './footer-social-links.component';

/**
 * Site footer of the main app layout. The legal links (privacy policy, terms, imprint) are public pages and must be
 * reachable from every page without signing in (store review, Syrian/EU transparency rules); the layout had no footer
 * before, so they only existed in /settings, the sign-up forms and the /landing footer.
 */
@Component({
  selector: 'app-site-footer',
  standalone: true,
  imports: [RouterLink, TranslateModule, FooterSocialLinksComponent, BrandLogoComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <footer class="site-footer" data-testid="site-footer">
      <div class="site-footer__inner">
        <div class="site-footer__brand">
          <a routerLink="/home" class="site-footer__logo" aria-label="HudhudNest" data-testid="footer-logo"><app-brand-logo loading="lazy"></app-brand-logo></a>
          <p>{{ 'FOOTER.TAGLINE' | translate }}</p>

          <!-- Loaded after the page is idle: the footer is below the fold and the icons are not needed to read anything. -->
          @defer (on idle) {
            <app-footer-social-links />
          }
        </div>

        <nav class="site-footer__group" [attr.aria-label]="'FOOTER.EXPLORE' | translate">
          <h2>{{ 'FOOTER.EXPLORE' | translate }}</h2>
          <ul>
            <li><a routerLink="/properties">{{ 'NAVBAR.PROPERTIES' | translate }}</a></li>
            <li><a routerLink="/short-stay">{{ 'NAVBAR.SHORT_STAY' | translate }}</a></li>
            <li><a routerLink="/investments">{{ 'NAVBAR.INVESTMENTS' | translate }}</a></li>
            <li><a routerLink="/services">{{ 'NAVBAR.SERVICES' | translate }}</a></li>
            <li><a routerLink="/offices">{{ 'NAVBAR.OFFICES' | translate }}</a></li>
          </ul>
        </nav>

        <nav class="site-footer__group" [attr.aria-label]="'FOOTER.SUPPORT' | translate">
          <h2>{{ 'FOOTER.SUPPORT' | translate }}</h2>
          <ul>
            <li><a routerLink="/request" data-testid="footer-request">{{ 'FOOTER.REQUEST' | translate }}</a></li>
            <li><a routerLink="/kontakt">{{ 'NAVBAR.CONTACT' | translate }}</a></li>
            <li><a routerLink="/pricing">{{ 'NAVBAR.PRICING' | translate }}</a></li>
          </ul>
        </nav>

        <nav class="site-footer__group site-footer__legal" [attr.aria-label]="'FOOTER.LEGAL' | translate" data-testid="footer-legal">
          <h2>{{ 'FOOTER.LEGAL' | translate }}</h2>
          <ul>
            <li><a routerLink="/privacy-policy" data-testid="footer-privacy">{{ 'LEGAL_LINKS.PRIVACY' | translate }}</a></li>
            <li><a routerLink="/terms-of-service" data-testid="footer-terms">{{ 'LEGAL_LINKS.TERMS' | translate }}</a></li>
            <li><a routerLink="/impressum" data-testid="footer-impressum">{{ 'LEGAL_LINKS.IMPRINT' | translate }}</a></li>
            <li><a routerLink="/account-deletion">{{ 'LEGAL_LINKS.DELETION' | translate }}</a></li>
          </ul>
        </nav>
      </div>
      <p class="site-footer__rights">© {{ year }} HudhudNest · {{ 'FOOTER.RIGHTS' | translate }}</p>
    </footer>
  `,
  styles: [`
    .site-footer { margin-top: 2.5rem; border-top: 1px solid var(--border); background: var(--surface); color: var(--gray-600); }
    .site-footer__inner {
      max-width: 1200px; margin-inline: auto; padding: 2rem 1.25rem 1rem;
      display: grid; gap: 1.5rem 2rem; grid-template-columns: 1.4fr repeat(3, 1fr);
    }
    .site-footer__logo { display: inline-block; line-height: 0; --brand-logo-width: 150px; }
    .site-footer__brand p { margin: .4rem 0 0; font-size: .88rem; line-height: 1.6; max-width: 28ch; }
    .site-footer h2 { margin: 0 0 .6rem; font-size: .8rem; font-weight: 700; letter-spacing: .04em; text-transform: uppercase; color: var(--gray-500); }
    .site-footer ul { list-style: none; margin: 0; padding: 0; display: grid; gap: .15rem; }
    .site-footer ul a { display: inline-flex; align-items: center; min-height: 36px; font-size: .9rem; color: var(--gray-600); text-decoration: none; }
    .site-footer ul a:hover { color: var(--text-strong); text-decoration: underline; }
    .site-footer a:focus-visible { outline: 2px solid var(--gold); outline-offset: 2px; border-radius: 4px; }
    .site-footer__rights { max-width: 1200px; margin: 0 auto; padding: .75rem 1.25rem 1.5rem; font-size: .8rem; color: var(--gray-500); border-top: 1px solid var(--border); }
    @media (max-width: 980px) { .site-footer__inner { grid-template-columns: 1fr 1fr; } .site-footer__brand { grid-column: 1 / -1; } }
    @media (max-width: 480px) { .site-footer__inner { grid-template-columns: 1fr; } .site-footer ul a { min-height: 44px; } }
    /* Room for the floating assistant button so it never covers the last row. */
    /* The floating assistant button (see HudhudAiLauncherComponent) sits in the bottom corner of the screen. Only while it is
       on the page (body.has-ai-fab) does the copyright line keep clear of it, SIDEWAYS: no extra page height, and nothing
       changes on pages without the button (admin, sign-in, forms) or while the assistant is switched off. The room is the
       button's width (round 52px on a phone, a pill of about 130px from 481px up) + its margin + the notch's safe area. */
    @media (max-width: 640px) {
      :host-context(body.has-ai-fab) .site-footer__rights { padding-inline-end: calc(8.75rem + env(safe-area-inset-right, 0px)); }
    }
    @media (max-width: 480px) {
      :host-context(body.has-ai-fab) .site-footer__rights { padding-inline-end: calc(5rem + env(safe-area-inset-right, 0px)); }
    }
  `]
})
export class SiteFooterComponent {
  readonly year = new Date().getFullYear();
}
