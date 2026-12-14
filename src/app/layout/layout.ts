import { Component, DestroyRef, inject, signal } from '@angular/core';
import { ActivatedRoute, NavigationEnd, Router, RouterOutlet } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { filter } from 'rxjs';
import { NavbarComponent } from '../navbar/navbar.component';
import { SiteFooterComponent } from '../shared/ui/site-footer.component';
import { PendingDeletionBannerComponent } from '../shared/ui/pending-deletion-banner.component';

/**
 * Route data `layoutWidth: 'full'`: the page draws its own full-width bands and manages its own horizontal padding
 * (inside a .container), so the shell must not inset it. Every other page keeps the shell's gutter exactly as before.
 */
export const LAYOUT_WIDTH_FULL = 'full';

/** The data of the deepest child route below `route`. */
export function deepestRouteData(route: ActivatedRoute): Record<string, unknown> {
  let snapshot = route.snapshot;
  while (snapshot.firstChild) snapshot = snapshot.firstChild;
  return snapshot.data;
}

@Component({
  selector: 'app-layout',
  standalone: true,
  imports: [RouterOutlet, NavbarComponent, PendingDeletionBannerComponent, SiteFooterComponent],
  template: `
    <app-navbar></app-navbar>
    @defer (on idle) { <app-pending-deletion-banner></app-pending-deletion-banner> }
    <main class="page-container" [class.page-container--full]="fullWidth()" data-testid="page-container">
      <router-outlet></router-outlet>
    </main>
    <app-site-footer></app-site-footer>
  `,
  styles: [`
    /* A real block that spans the whole page: the sticky header inside needs a containing block as tall as the page. */
    :host {
      display: block;
    }

    .page-container {
      padding: 20px;
    }

    /* The page brings its own container; its section backgrounds run edge to edge. */
    .page-container--full {
      padding: 0;
    }
  `]
})
export class LayoutComponent {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  readonly fullWidth = signal(this.isFullWidth());

  constructor() {
    this.router.events
      .pipe(filter((event): event is NavigationEnd => event instanceof NavigationEnd), takeUntilDestroyed(inject(DestroyRef)))
      .subscribe(() => this.fullWidth.set(this.isFullWidth()));
  }

  private isFullWidth(): boolean {
    return deepestRouteData(this.route)['layoutWidth'] === LAYOUT_WIDTH_FULL;
  }
}
