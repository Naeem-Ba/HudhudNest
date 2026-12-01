// The office's own investment workbench (audit 2026-12-01, D-02) — wraps
// HudhudNestApi.Controllers.AgencyInvestmentsController. Plain [Authorize] on the server: every call
// resolves the caller's office from the database, so the screens only decide what to SHOW; the API is the boundary.
//
//   GET    /api/agency/investments                                ← the office's projects
//   GET    /api/agency/investments/{id}                           ← one project (no risk, no interested investors)
//   POST   /api/agency/investments                                ← create a Draft on one of the office's listings
//   PUT    /api/agency/investments/{id}                           ← edit (Draft or returned only)
//   PUT    /api/agency/investments/{id}/financials                ← financials
//   POST   /api/agency/investments/{id}/documents   (multipart)   ← upload, incl. the ownership document (always private)
//   DELETE /api/agency/investments/{id}/documents/{docId}         ← remove
//   POST   /api/agency/investments/{id}/submit                    ← office owner sends it to the administrators

import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { BackendApiService } from './backend-api.service';
import {
  AgencyInvestmentDetails,
  AgencyInvestmentListItem,
  CreateAgencyInvestmentRequest,
  InvestmentDocumentType,
  SetInvestmentFinancialsRequest,
  UpdateAgencyInvestmentRequest
} from '../models/investment.model';

@Injectable({ providedIn: 'root' })
export class AgencyInvestmentApiService {
  private readonly endpoint = '/agency/investments';

  constructor(private readonly api: BackendApiService) {}

  list(): Observable<AgencyInvestmentListItem[]> {
    return this.api.get<AgencyInvestmentListItem[]>(this.endpoint);
  }

  get(id: string): Observable<AgencyInvestmentDetails> {
    return this.api.get<AgencyInvestmentDetails>(`${this.endpoint}/${id}`);
  }

  create(request: CreateAgencyInvestmentRequest): Observable<{ id: string }> {
    return this.api.post<{ id: string }>(this.endpoint, request);
  }

  update(id: string, request: UpdateAgencyInvestmentRequest): Observable<void> {
    return this.api.put<void>(`${this.endpoint}/${id}`, request);
  }

  setFinancials(id: string, request: SetInvestmentFinancialsRequest): Observable<void> {
    return this.api.put<void>(`${this.endpoint}/${id}/financials`, request);
  }

  /** An ownership document is never public; the server refuses it otherwise, so there is no isPublic flag here. */
  uploadDocument(id: string, file: File, documentType: InvestmentDocumentType): Observable<{ id: string }> {
    const formData = new FormData();
    formData.append('file', file, file.name);
    formData.append('documentType', documentType);
    return this.api.upload<{ id: string }>(`${this.endpoint}/${id}/documents`, formData);
  }

  removeDocument(id: string, documentId: string): Observable<void> {
    return this.api.delete<void>(`${this.endpoint}/${id}/documents/${documentId}`);
  }

  submit(id: string): Observable<void> {
    return this.api.post<void>(`${this.endpoint}/${id}/submit`);
  }
}
