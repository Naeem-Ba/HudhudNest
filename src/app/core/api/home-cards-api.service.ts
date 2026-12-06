// =============================================================
// src/app/core/api/home-cards-api.service.ts
//
//   GET  /api/home-cards?language=&device=&governorateId=&propertyTypeId=&listingType=&maxPrice=
//        &lastGovernorateId=&latitude=&longitude=          the smart carousel (public)
//   POST /api/home-cards/{id}/impression | /click          the two counters (public, silent on failure)
//
// A failed read must never get in the way of the home page: the caller shows its own fallback card. Counting is
// best-effort for the same reason (SKIP_ERROR_TOAST), and carries the anonymous visitor id so the server counts one
// viewer once per card per day.
// =============================================================

import { Injectable, inject } from '@angular/core';
import { HttpContext } from '@angular/common/http';
import { Observable } from 'rxjs';

import { BackendApiService } from './backend-api.service';
import { SKIP_ERROR_TOAST } from '../interceptors/api-error.interceptor';
import { VisitorIdService } from '../listing-views/visitor-id.service';
import { HomeCardEventKind, HomeCardsQuery, HomeCardsResponse } from '../models/home-cards.model';

@Injectable({ providedIn: 'root' })
export class HomeCardsApiService {
  private readonly api = inject(BackendApiService);
  private readonly visitorId = inject(VisitorIdService);

  get(query: HomeCardsQuery): Observable<HomeCardsResponse> {
    return this.api.get<HomeCardsResponse>(
      '/home-cards',
      {
        language: query.language,
        device: query.device,
        governorateId: query.governorateId ?? undefined,
        propertyTypeId: query.propertyTypeId ?? undefined,
        listingType: query.listingType ?? undefined,
        maxPrice: query.maxPrice ?? undefined,
        lastGovernorateId: query.lastGovernorateId ?? undefined,
        latitude: query.latitude ?? undefined,
        longitude: query.longitude ?? undefined
      },
      { context: new HttpContext().set(SKIP_ERROR_TOAST, true) }
    );
  }

  track(kind: HomeCardEventKind, cardId: string, context: { language: string; device: string; governorateId?: number | null }): Observable<{ counted: boolean }> {
    return this.api.post<{ counted: boolean }>(
      `/home-cards/${encodeURIComponent(cardId)}/${kind}`,
      { language: context.language, device: context.device, governorateId: context.governorateId ?? null },
      { context: new HttpContext().set(SKIP_ERROR_TOAST, true), headers: { 'X-Visitor-Id': this.visitorId.get() } }
    );
  }
}
