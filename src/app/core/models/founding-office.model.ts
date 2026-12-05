// يقابل HudhudNestApi.Application.Agencies.Founding (الخادم مصدر الحقيقة لكل رقم هنا؛ الواجهة لا تحسب شيئًا).
import { AgencyVerificationStatus, FoundingOfficeBadgeStatus } from './agency.model';

export interface FoundingOfficeStatistics {
  currentCount: number;
  historicalCount: number;
  revocationCount: number;
  provincesWithOffices: number;
  grantedLast30Days: number;
  unclassifiedCurrentCount: number;
}

export type FoundingTargetState = 'NoTarget' | 'Below' | 'Met' | 'Exceeded';

/** محافظة؛ governorateId = null لصف «غير مصنّف» الوحيد (مكاتب بلا محافظة مسجَّلة). */
export interface FoundingOfficeProvince {
  governorateId: number | null;
  nameAr?: string | null;
  nameEn?: string | null;
  nameDe?: string | null;
  nameTr?: string | null;
  currentCount: number;
  grantedHistoricalCount: number;
  revokedCount: number;
  percentOfTotal: number;
  targetCount: number | null;
  targetState: FoundingTargetState;
  remaining: number | null;
}

export interface FoundingOfficeDistrict {
  districtId: number | null;
  nameAr?: string | null;
  nameEn?: string | null;
  nameDe?: string | null;
  nameTr?: string | null;
  currentCount: number;
}

export interface FoundingOfficeProvinceDetail {
  province: FoundingOfficeProvince;
  districts: FoundingOfficeDistrict[];
}

export interface FoundingOfficeListItem {
  agencyId: string;
  slug: string;
  name: string;
  logoUrl?: string | null;
  governorateId?: number | null;
  districtId?: number | null;
  /** النص الحر القديم للمدينة؛ للعرض فقط ولا يُستعمل للتجميع. */
  city?: string | null;
  officeIsActive: boolean;
  verificationStatus: AgencyVerificationStatus;
  badgeStatus: FoundingOfficeBadgeStatus;
  grantedAt: string;
  firstGrantedAt: string;
  grantedByUserId: string;
  grantedByName: string;
  grantedGovernorateId?: number | null;
  grantCount: number;
  revokedAt?: string | null;
  revokedByName?: string | null;
  revocationReason?: string | null;
}

export type FoundingOfficeSort = 'GrantedAtDesc' | 'GrantedAtAsc' | 'NameAsc';

export interface FoundingOfficeFilter {
  search?: string;
  governorateId?: number | null;
  unclassified?: boolean;
  districtId?: number | null;
  status?: FoundingOfficeBadgeStatus | '';
  sort?: FoundingOfficeSort;
  page?: number;
  pageSize?: number;
}

export type FoundingOfficeEventType = 'Granted' | 'Revoked';

export interface FoundingOfficeHistoryItem {
  id: string;
  type: FoundingOfficeEventType;
  agencyId: string;
  officeName: string;
  officeNameAtTime: string;
  actorUserId: string;
  actorName: string;
  governorateIdAtTime?: number | null;
  districtIdAtTime?: number | null;
  reason?: string | null;
  createdAt: string;
}

export interface FoundingOfficeHistoryFilter {
  agencyId?: string;
  type?: FoundingOfficeEventType | '';
  governorateId?: number | null;
  page?: number;
  pageSize?: number;
}

export interface FoundingOfficeEligibility {
  agencyId: string;
  name: string;
  slug: string;
  logoUrl?: string | null;
  governorateId?: number | null;
  districtId?: number | null;
  city?: string | null;
  isActive: boolean;
  verificationStatus: AgencyVerificationStatus;
  badgeStatus?: FoundingOfficeBadgeStatus | null;
  eligible: boolean;
  /** AGENCY_NOT_ACTIVE | AGENCY_NOT_VERIFIED */
  blockers: string[];
  provinceKnown: boolean;
  provinceCurrentCount: number;
  provinceTargetCount?: number | null;
  /** تنبيه إداري فقط: لا يمنع المنح. */
  wouldExceedTarget: boolean;
}

export interface FoundingOfficeChangeResult {
  agencyId: string;
  badgeStatus: FoundingOfficeBadgeStatus;
  changedAt: string;
  alreadyApplied: boolean;
  governorateId?: number | null;
  exceedsRegionalTarget: boolean;
}

export type FoundingProvinceSort = 'count' | 'name' | 'granted' | 'revoked' | 'remaining';

export const FOUNDING_REASON_MAX_LENGTH = 1000;
