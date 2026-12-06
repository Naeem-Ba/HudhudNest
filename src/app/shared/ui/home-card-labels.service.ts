// =============================================================
// src/app/shared/ui/home-card-labels.service.ts
//
// The fixed words of the home carousel (badges, "per month", the arrows' names ...) in ONE chosen language, independent of
// the language the app is in. The visitor's carousel uses the app language; the marketing dashboard's preview shows the
// very same component in the language of the card being edited, so the preview is what a German or Turkish visitor sees.
// Reads the HOME.cards section of that language's file through the app's TranslateLoader (no language switch, no
// effect on the rest of the page) and keeps one request per language.
// =============================================================

import { Injectable, inject } from '@angular/core';
import { TranslateLoader } from '@ngx-translate/core';
import { Observable, catchError, map, of, shareReplay } from 'rxjs';

export type HomeCardLabelMap = Readonly<Record<string, string>>;

/** Turns a nested label object into one flat map keyed by the dotted path (only string leaves are kept). */
export function flattenLabels(node: unknown, prefix = ''): Record<string, string> {
  const out: Record<string, string> = {};
  if (!node || typeof node !== 'object') return out;
  for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
    if (typeof value === 'string') out[prefix + key] = value;
    else Object.assign(out, flattenLabels(value, `${prefix}${key}.`));
  }
  return out;
}

/** "{{n}} rooms" + {n: 3} -> "3 rooms". An unknown key gives an empty string (never a raw key on screen). */
export function formatLabel(labels: HomeCardLabelMap, key: string, params?: Record<string, string | number>): string {
  const template = labels[key];
  if (!template) return '';
  return template.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, name: string) => String(params?.[name] ?? ''));
}

@Injectable({ providedIn: 'root' })
export class HomeCardLabelsService {
  private readonly loader = inject(TranslateLoader);
  private readonly cache = new Map<string, Observable<HomeCardLabelMap>>();

  labels(language: string): Observable<HomeCardLabelMap> {
    const lang = (language || 'ar').slice(0, 2).toLowerCase();
    let labels$ = this.cache.get(lang);
    if (!labels$) {
      labels$ = this.loader.getTranslation(lang).pipe(
        map(all => flattenLabels((all as { HOME?: { cards?: unknown } } | null)?.HOME?.cards)),
        catchError(() => of({} as Record<string, string>)),
        shareReplay(1)
      );
      this.cache.set(lang, labels$);
    }
    return labels$;
  }
}
