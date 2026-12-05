// Endpoints (HudhudNestApi.Controllers.AdminFoundingOfficesController, Role Admin on every action):
//   GET  /api/admin/founding-offices/statistics
//   GET  /api/admin/founding-offices/provinces?search=&sortBy=&descending=
//   GET  /api/admin/founding-offices/provinces/{id}                 ← المحافظة + توزيع المناطق
//   GET  /api/admin/founding-offices?search=&governorateId=&unclassified=&districtId=&status=&sort=&page=&pageSize=
//   GET  /api/admin/founding-offices/history?agencyId=&type=&governorateId=&page=&pageSize=
//   GET  /api/admin/founding-offices/agencies/{id}/eligibility       ← معاينة قبل التأكيد
//   POST /api/admin/founding-offices/agencies/{id}/grant
//   POST /api/admin/founding-offices/agencies/{id}/revoke { reason }
//   GET  /api/admin/founding-offices/targets
//   PUT  /api/admin/founding-offices/provinces/{id}/target { targetCount }
//   DELETE /api/admin/founding-offices/provinces/{id}/target

import { Injectable } from '@angular/core';
import { Observable, map } from 'rxjs';
import { BackendApiService, QueryValue } from './backend-api.service';
import { ApiPagedResult, normalizePagedResult, PagedResult } from '../models/api.model';
import {
  FoundingOfficeChangeResult,
  FoundingOfficeEligibility,
  FoundingOfficeFilter,
  FoundingOfficeHistoryFilter,
  FoundingOfficeHistoryItem,
  FoundingOfficeListItem,
  FoundingOfficeProvince,
  FoundingOfficeProvinceDetail,
  FoundingOfficeStatistics,
  FoundingProvinceSort
} from '../models/founding-office.model';

@Injectable({ providedIn: 'root' })
export class AdminFoundingOfficesService {
  private readonly endpoint = '/admin/founding-offices';

  constructor(private readonly api: BackendApiService) {}

  statistics(): Observable<FoundingOfficeStatistics> {
    return this.api.get<FoundingOfficeStatistics>(`${this.endpoint}/statistics`);
  }

  provinces(search = '', sortBy: FoundingProvinceSort = 'count', descending = true): Observable<FoundingOfficeProvince[]> {
    return this.api.get<FoundingOfficeProvince[]>(`${this.endpoint}/provinces`, {
      search: search.trim() || undefined,
      sortBy,
      descending
    });
  }

  /** كل المحافظات مع هدفها الاسترشادي؛ onlyWithTarget يُخفي التي بلا هدف. */
  targets(onlyWithTarget = false): Observable<FoundingOfficeProvince[]> {
    return this.api.get<FoundingOfficeProvince[]>(`${this.endpoint}/targets`, { onlyWithTarget });
  }

  provinceDetail(governorateId: number): Observable<FoundingOfficeProvinceDetail> {
    return this.api.get<FoundingOfficeProvinceDetail>(`${this.endpoint}/provinces/${governorateId}`);
  }

  list(filter: FoundingOfficeFilter = {}): Observable<PagedResult<FoundingOfficeListItem>> {
    const page = filter.page ?? 1;
    const pageSize = filter.pageSize ?? 20;
    const query: Record<string, QueryValue> = {
      search: filter.search?.trim() || undefined,
      governorateId: filter.unclassified ? undefined : (filter.governorateId ?? undefined),
      unclassified: filter.unclassified ? true : undefined,
      districtId: filter.districtId ?? undefined,
      status: filter.status || undefined,
      sort: filter.sort ?? 'GrantedAtDesc',
      page,
      pageSize
    };
    return this.api
      .get<FoundingOfficeListItem[] | ApiPagedResult<FoundingOfficeListItem>>(this.endpoint, query)
      .pipe(map(response => normalizePagedResult(response, item => item, page, pageSize)));
  }

  history(filter: FoundingOfficeHistoryFilter = {}): Observable<PagedResult<FoundingOfficeHistoryItem>> {
    const page = filter.page ?? 1;
    const pageSize = filter.pageSize ?? 20;
    const query: Record<string, QueryValue> = {
      agencyId: filter.agencyId || undefined,
      type: filter.type || undefined,
      governorateId: filter.governorateId ?? undefined,
      page,
      pageSize
    };
    return this.api
      .get<FoundingOfficeHistoryItem[] | ApiPagedResult<FoundingOfficeHistoryItem>>(`${this.endpoint}/history`, query)
      .pipe(map(response => normalizePagedResult(response, item => item, page, pageSize)));
  }

  eligibility(agencyId: string): Observable<FoundingOfficeEligibility> {
    return this.api.get<FoundingOfficeEligibility>(`${this.endpoint}/agencies/${agencyId}/eligibility`);
  }

  grant(agencyId: string): Observable<FoundingOfficeChangeResult> {
    return this.api.post<FoundingOfficeChangeResult>(`${this.endpoint}/agencies/${agencyId}/grant`);
  }

  revoke(agencyId: string, reason: string): Observable<FoundingOfficeChangeResult> {
    return this.api.post<FoundingOfficeChangeResult>(`${this.endpoint}/agencies/${agencyId}/revoke`, { reason: reason.trim() });
  }

  setTarget(governorateId: number, targetCount: number): Observable<FoundingOfficeProvince> {
    return this.api.put<FoundingOfficeProvince>(`${this.endpoint}/provinces/${governorateId}/target`, { targetCount });
  }

  cancelTarget(governorateId: number): Observable<FoundingOfficeProvince> {
    return this.api.delete<FoundingOfficeProvince>(`${this.endpoint}/provinces/${governorateId}/target`);
  }
}
