import { Injectable, inject } from '@angular/core';
import { Observable, catchError, map, of, shareReplay } from 'rxjs';

import { AdminSocialLink, PublicSocialLink, SiteSocialPlatform } from '../models/public-lead.model';
import { BackendApiService } from './backend-api.service';

/** Footer social links. Only links an administrator entered and enabled reach the public list; the code ships none. */
@Injectable({ providedIn: 'root' })
export class SiteSocialLinksService {
  private readonly api = inject(BackendApiService);
  private publicLinks$?: Observable<PublicSocialLink[]>;

  /** One request per page load; a failure shows no links instead of an error (the footer is not worth a toast). */
  getPublic(): Observable<PublicSocialLink[]> {
    this.publicLinks$ ??= this.api.get<PublicSocialLink[]>('/site/social-links').pipe(
      map(links => (Array.isArray(links) ? links.filter(l => !!l?.url) : [])),
      catchError(() => of([] as PublicSocialLink[])),
      shareReplay({ bufferSize: 1, refCount: false })
    );
    return this.publicLinks$;
  }

  getAdmin(): Observable<AdminSocialLink[]> {
    return this.api.get<AdminSocialLink[]>('/admin/site/social-links');
  }

  save(platform: SiteSocialPlatform, body: { url: string | null; isActive: boolean; sortOrder: number }): Observable<AdminSocialLink> {
    this.publicLinks$ = undefined;
    return this.api.put<AdminSocialLink>(`/admin/site/social-links/${platform}`, body);
  }
}
