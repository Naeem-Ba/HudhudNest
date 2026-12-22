// ─────────────────────────────────────────────────────────
// seo-snapshot-handoff.service.ts
// Removes the edge SEO snapshot (netlify/edge-functions/lib/listing-snapshot.mjs, only present when the edge function
// ran with SEO_SNAPSHOT=on) once the app has drawn the same page, so the visitor sees one continuous page.
//
// The snapshot is a fixed, full-viewport layer that sits BEFORE <app-root> instead of inside it. Angular empties
// <app-root> the moment it boots, which used to give: unstyled snapshot text, then a white frame while the page's
// chunk and data loaded, then the app, with a layout shift of ~0.25 on a slow phone (Preview of PR #411, 2026-12-22).
// With the layer, the app renders underneath it and the layer is lifted only when the routed page has its own <h1>.
//
// Nothing is hidden: the layer is visible from the first paint, it is in the HTML for every client, and it is not
// chosen by user agent. It never outlives the page it describes: any navigation away, a different path than the one
// the snapshot is for, the content wait below, or the hard cap removes it.
// ─────────────────────────────────────────────────────────
import { DOCUMENT } from '@angular/common';
import { Injectable, NgZone, inject } from '@angular/core';
import { NavigationEnd, NavigationStart, Router } from '@angular/router';

export const SEO_SNAPSHOT_ID = 'seo-snapshot';
/** After the first navigation has ended, how long the routed page may take to show its own <h1> before the snapshot goes anyway. */
export const SNAPSHOT_CONTENT_WAIT_MS = 6000;
/** Upper bound from start-up, whatever happens (no navigation event, a page without an <h1>, ...). */
export const SNAPSHOT_MAX_WAIT_MS = 12000;

function normalisePath(value: string): string {
  let path = value.split(/[?#]/)[0] ?? '';
  try {
    path = decodeURIComponent(path);
  } catch {
    // keep the raw path
  }
  return path.replace(/\/+$/, '').toLowerCase() || '/';
}

@Injectable({ providedIn: 'root' })
export class SeoSnapshotHandoffService {
  private readonly router = inject(Router);
  private readonly document = inject(DOCUMENT);
  private readonly zone = inject(NgZone);

  private started = false;

  start(): void {
    if (this.started) {
      return;
    }
    this.started = true;

    const layer = this.document.getElementById(SEO_SNAPSHOT_ID);
    if (!layer) {
      return;
    }

    const expectedPath = normalisePath(layer.getAttribute('data-path') ?? '');
    let firstNavigationDone = false;
    let finished = false;
    let observer: MutationObserver | null = null;
    const timers: ReturnType<typeof setTimeout>[] = [];

    const finish = (): void => {
      if (finished) {
        return;
      }
      finished = true;
      observer?.disconnect();
      timers.forEach(clearTimeout);
      subscription.unsubscribe();
      layer.remove();
    };

    // Two frames: the first lets the browser lay out what Angular just rendered underneath, the second paints it.
    const finishAfterPaint = (): void => {
      if (finished) {
        return;
      }
      const raf = this.document.defaultView?.requestAnimationFrame?.bind(this.document.defaultView);
      if (!raf) {
        finish();
        return;
      }
      raf(() => raf(finish));
    };

    const routedPageHasHeading = (): boolean => {
      const outlet = this.document.querySelector('app-root router-outlet');
      return !!outlet?.nextElementSibling?.querySelector('h1');
    };

    const check = (): void => {
      if (!finished && firstNavigationDone && routedPageHasHeading()) {
        finishAfterPaint();
      }
    };

    // Timers and the observer run outside Angular's zone: they must not keep the app "unstable" or trigger change detection.
    const subscription = this.router.events.subscribe(event => {
      if (event instanceof NavigationStart && firstNavigationDone) {
        finish(); // the visitor (or the app) moved on: the snapshot describes the previous page
      } else if (event instanceof NavigationEnd && !firstNavigationDone) {
        firstNavigationDone = true;
        const landed = normalisePath(event.urlAfterRedirects);
        if (expectedPath && landed !== expectedPath) {
          finish(); // redirected to another page than the one the snapshot is for
          return;
        }
        this.zone.runOutsideAngular(() => timers.push(setTimeout(finish, SNAPSHOT_CONTENT_WAIT_MS)));
        check();
      }
    });

    this.zone.runOutsideAngular(() => {
      timers.push(setTimeout(finish, SNAPSHOT_MAX_WAIT_MS));
      const root = this.document.querySelector('app-root');
      const Observer = this.document.defaultView?.MutationObserver;
      if (root && Observer) {
        observer = new Observer(check);
        observer.observe(root, { childList: true, subtree: true });
      }
    });
  }
}
