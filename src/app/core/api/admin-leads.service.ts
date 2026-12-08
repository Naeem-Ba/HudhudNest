import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';

import { ApiPagedResult, normalizePagedResult, PagedResult } from '../models/api.model';
import {
  AdminLeadDetail, AdminLeadFilter, AdminLeadListItem, AdminLeadStats, AdminOfficeLeadPerformance, RedistributeLeadResult
} from '../models/public-lead.model';
import { BackendApiService, QueryValue } from './backend-api.service';

/** Administrator view of every public request (AdminLeadsController, role Admin on every action). */
@Injectable({ providedIn: 'root' })
export class AdminLeadsService {
  private readonly api = inject(BackendApiService);
  private readonly endpoint = '/admin/leads';

  list(filter: AdminLeadFilter = {}): Observable<PagedResult<AdminLeadListItem>> {
    const page = filter.page ?? 1;
    const pageSize = filter.pageSize ?? 20;
    const query: Record<string, QueryValue> = {
      reference: filter.reference?.trim() || undefined,
      kind: filter.kind || undefined,
      status: filter.status || undefined,
      governorateId: filter.governorateId || undefined,
      accountOnly: filter.accountOnly ?? undefined,
      unhandled: filter.unhandled ? true : undefined,
      page,
      pageSize
    };
    return this.api.get<AdminLeadListItem[] | ApiPagedResult<AdminLeadListItem>>(this.endpoint, query)
      .pipe(map(response => normalizePagedResult(response, item => item, page, pageSize)));
  }

  stats(days = 30): Observable<AdminLeadStats> { return this.api.get<AdminLeadStats>(`${this.endpoint}/stats`, { days }); }

  detail(leadId: string): Observable<AdminLeadDetail> { return this.api.get<AdminLeadDetail>(`${this.endpoint}/${leadId}`); }

  offices(search?: string, blockedOnly = false, page = 1, pageSize = 20): Observable<PagedResult<AdminOfficeLeadPerformance>> {
    const query: Record<string, QueryValue> = { search: search?.trim() || undefined, blockedOnly: blockedOnly || undefined, page, pageSize };
    return this.api.get<AdminOfficeLeadPerformance[] | ApiPagedResult<AdminOfficeLeadPerformance>>(`${this.endpoint}/offices`, query)
      .pipe(map(response => normalizePagedResult(response, item => item, page, pageSize)));
  }

  redistribute(leadId: string, body: { agencyIds?: string[]; extraCount?: number }): Observable<RedistributeLeadResult> {
    return this.api.post<RedistributeLeadResult>(`${this.endpoint}/${leadId}/redistribute`, body);
  }

  /** The request itself is untouched; only the optional marketing consent is withdrawn. */
  withdrawMarketing(leadId: string): Observable<void> { return this.api.post<void>(`${this.endpoint}/${leadId}/withdraw-marketing`, {}); }

  blockOffice(agencyId: string, reason: string): Observable<void> { return this.api.post<void>(`${this.endpoint}/offices/${agencyId}/block`, { reason }); }

  unblockOffice(agencyId: string): Observable<void> { return this.api.post<void>(`${this.endpoint}/offices/${agencyId}/unblock`, {}); }
}
