import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';

import { ApiPagedResult, normalizePagedResult, PagedResult } from '../models/api.model';
import {
  AdminLeadChannelStatus, AdminLeadDetail, AdminLeadFilter, AdminLeadListItem, AdminLeadMetrics, AdminLeadStateResult, AdminLeadStats, AdminOfficeLeadPerformance, RedistributeLeadResult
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

  /** Lifecycle metrics by kind, governorate and office for the last `days` days (the server clamps it to 1..365). */
  metrics(days = 30): Observable<AdminLeadMetrics> { return this.api.get<AdminLeadMetrics>(`${this.endpoint}/metrics`, { days }); }

  /** Read-only check of the notice channels: yes/no and counts. */
  channels(): Observable<AdminLeadChannelStatus> { return this.api.get<AdminLeadChannelStatus>(`${this.endpoint}/channels`); }

  detail(leadId: string): Observable<AdminLeadDetail> { return this.api.get<AdminLeadDetail>(`${this.endpoint}/${leadId}`); }

  offices(search?: string, blockedOnly = false, page = 1, pageSize = 20): Observable<PagedResult<AdminOfficeLeadPerformance>> {
    const query: Record<string, QueryValue> = { search: search?.trim() || undefined, blockedOnly: blockedOnly || undefined, page, pageSize };
    return this.api.get<AdminOfficeLeadPerformance[] | ApiPagedResult<AdminOfficeLeadPerformance>>(`${this.endpoint}/offices`, query)
      .pipe(map(response => normalizePagedResult(response, item => item, page, pageSize)));
  }

  redistribute(leadId: string, body: { agencyIds?: string[]; extraCount?: number }): Observable<RedistributeLeadResult> {
    return this.api.post<RedistributeLeadResult>(`${this.endpoint}/${leadId}/redistribute`, body);
  }

  /** Both need a written reason of 10 to 500 characters; the server keeps it in the request's history and the audit log. */
  close(leadId: string, reason: string): Observable<AdminLeadStateResult> { return this.api.post<AdminLeadStateResult>(`${this.endpoint}/${leadId}/close`, { reason }); }

  reopen(leadId: string, reason: string): Observable<AdminLeadStateResult> { return this.api.post<AdminLeadStateResult>(`${this.endpoint}/${leadId}/reopen`, { reason }); }

  /** The request itself is untouched; only the optional marketing consent is withdrawn. */
  withdrawMarketing(leadId: string): Observable<void> { return this.api.post<void>(`${this.endpoint}/${leadId}/withdraw-marketing`, {}); }

  blockOffice(agencyId: string, reason: string): Observable<void> { return this.api.post<void>(`${this.endpoint}/offices/${agencyId}/block`, { reason }); }

  unblockOffice(agencyId: string): Observable<void> { return this.api.post<void>(`${this.endpoint}/offices/${agencyId}/unblock`, {}); }
}
