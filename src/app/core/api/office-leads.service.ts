import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';

import { ApiPagedResult, normalizePagedResult, PagedResult } from '../models/api.model';
import {
  CoverageArea, LeadAssignmentStatus, LeadNotifyMode, LeadContactOutcome, OfficeLeadDetail, OfficeLeadFilter, OfficeLeadListItem, OfficeLeadSettings,
  OfficeLeadStats
} from '../models/public-lead.model';
import { BackendApiService, QueryValue } from './backend-api.service';

/** The assigned office's inbox (OfficeLeadsController). Every call is scoped to the caller's own office on the server. */
@Injectable({ providedIn: 'root' })
export class OfficeLeadsService {
  private readonly api = inject(BackendApiService);
  private readonly endpoint = '/office-leads';

  list(filter: OfficeLeadFilter = {}): Observable<PagedResult<OfficeLeadListItem>> {
    const page = filter.page ?? 1;
    const pageSize = filter.pageSize ?? 20;
    const query: Record<string, QueryValue> = {
      status: filter.status || undefined,
      kind: filter.kind || undefined,
      governorateId: filter.governorateId || undefined,
      search: filter.search?.trim() || undefined,
      page,
      pageSize
    };
    return this.api.get<OfficeLeadListItem[] | ApiPagedResult<OfficeLeadListItem>>(this.endpoint, query)
      .pipe(map(response => normalizePagedResult(response, item => item, page, pageSize)));
  }

  stats(): Observable<OfficeLeadStats> { return this.api.get<OfficeLeadStats>(`${this.endpoint}/stats`); }

  /** Opening a lead for the first time marks it as viewed (server side). */
  open(assignmentId: string): Observable<OfficeLeadDetail> { return this.api.get<OfficeLeadDetail>(`${this.endpoint}/${assignmentId}`); }

  changeStatus(assignmentId: string, status: LeadAssignmentStatus, outcome: LeadContactOutcome = 'None'): Observable<OfficeLeadDetail> {
    return this.api.post<OfficeLeadDetail>(`${this.endpoint}/${assignmentId}/status`, { status, outcome });
  }

  addNote(assignmentId: string, text: string, outcome: LeadContactOutcome = 'None'): Observable<OfficeLeadDetail> {
    return this.api.post<OfficeLeadDetail>(`${this.endpoint}/${assignmentId}/notes`, { text, outcome });
  }

  settings(): Observable<OfficeLeadSettings> { return this.api.get<OfficeLeadSettings>(`${this.endpoint}/settings`); }

  /** `notifyMode` left out keeps the stored choice (the server treats a missing value as "unchanged"). */
  updatePreferences(acceptsBuy: boolean, acceptsRent: boolean, notifyMode?: LeadNotifyMode): Observable<OfficeLeadSettings> {
    return this.api.put<OfficeLeadSettings>(`${this.endpoint}/settings`, notifyMode ? { acceptsBuy, acceptsRent, notifyMode } : { acceptsBuy, acceptsRent });
  }

  addCoverage(governorateId: number, districtId: number | null): Observable<CoverageArea> {
    return this.api.post<CoverageArea>(`${this.endpoint}/coverage`, { governorateId, districtId });
  }

  removeCoverage(areaId: string): Observable<void> { return this.api.delete<void>(`${this.endpoint}/coverage/${areaId}`); }
}
