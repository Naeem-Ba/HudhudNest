// =============================================================
// src/app/core/api/admin-home-cards.service.ts
//
// The marketing team's cards (Admin role on the server):
//   GET    /api/admin/home-cards?includeArchived=
//   POST   /api/admin/home-cards                      create (always a draft)
//   PUT    /api/admin/home-cards/{id}                 edit (never changes the status)
//   POST   /api/admin/home-cards/{id}/publish|pause|archive|unarchive
//   DELETE /api/admin/home-cards/{id}                 archived cards only (409 CARD_MUST_BE_ARCHIVED)
//   GET    /api/admin/home-cards/{id}/preview?language=   the card exactly as visitors receive it
//   GET    /api/admin/home-cards/{id}/stats?days=
//   POST   /api/admin/home-cards/{id}/image (multipart "file") | DELETE .../image
// =============================================================

import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';

import { BackendApiService } from './backend-api.service';
import {
  AdminHomeCard, HomeCardStats, HomeCardTransition, HomeCardUpsert, HomeSlide
} from '../models/home-cards.model';

@Injectable({ providedIn: 'root' })
export class AdminHomeCardsService {
  private readonly api = inject(BackendApiService);
  private readonly base = '/admin/home-cards';

  list(includeArchived = false): Observable<AdminHomeCard[]> {
    return this.api.get<AdminHomeCard[]>(this.base, { includeArchived });
  }

  get(id: string): Observable<AdminHomeCard> {
    return this.api.get<AdminHomeCard>(`${this.base}/${id}`);
  }

  create(body: HomeCardUpsert): Observable<AdminHomeCard> {
    return this.api.post<AdminHomeCard>(this.base, body);
  }

  update(id: string, body: HomeCardUpsert): Observable<AdminHomeCard> {
    return this.api.put<AdminHomeCard>(`${this.base}/${id}`, body);
  }

  transition(id: string, transition: HomeCardTransition): Observable<AdminHomeCard> {
    return this.api.post<AdminHomeCard>(`${this.base}/${id}/${transition}`);
  }

  delete(id: string): Observable<void> {
    return this.api.delete<void>(`${this.base}/${id}`);
  }

  preview(id: string, language: string): Observable<HomeSlide> {
    return this.api.get<HomeSlide>(`${this.base}/${id}/preview`, { language });
  }

  stats(id: string, days = 30): Observable<HomeCardStats> {
    return this.api.get<HomeCardStats>(`${this.base}/${id}/stats`, { days });
  }

  uploadImage(id: string, file: File): Observable<AdminHomeCard> {
    const form = new FormData();
    form.append('file', file);
    return this.api.upload<AdminHomeCard>(`${this.base}/${id}/image`, form);
  }

  removeImage(id: string): Observable<AdminHomeCard> {
    return this.api.delete<AdminHomeCard>(`${this.base}/${id}/image`);
  }
}
