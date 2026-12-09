// Contracts of the public buy/rent request system (API: PublicLeadsController, OfficeLeadsController,
// AdminLeadsController, SiteSocialLinksController). Enums travel as strings (JsonStringEnumConverter).

export type LeadKind = 'Buy' | 'Rent';
export type LeadPreferredContact = 'Phone' | 'WhatsApp';
export type LeadContactTime = 'Anytime' | 'Morning' | 'Afternoon' | 'Evening';
export type LeadStatus = 'Received' | 'Distributed' | 'NoEligibleOffice';
/** `LeadClosed`: the whole request was closed (by the customer, the grace period or an administrator); the office can no longer change it. */
export type LeadAssignmentStatus = 'New' | 'Viewed' | 'Contacted' | 'InProgress' | 'Completed' | 'ClosedNoResult' | 'LeadClosed';
/** Derived on the server from what the offices and the customer reported; nobody sets it by hand. */
export type LeadLifecycleState =
  | 'NotViewed' | 'ViewedNoContact' | 'OfficeReportedContact' | 'CustomerConfirmedContact' | 'CompletedByOffice'
  | 'CompletedConfirmedByCustomer' | 'ClosedByCustomer' | 'CompletedUnconfirmed' | 'ClosedByAdmin';
export type LeadClosedReason = 'Customer' | 'GraceExpired' | 'Admin';
export type LeadCustomerOutcome = 'AgreedWithOffice' | 'NoLongerNeeded' | 'StillSearching' | 'NotSatisfiedWithContact';
export type LeadLifecycleEventType =
  | 'CompletionReported' | 'CompletionWithdrawn' | 'CustomerClosed' | 'CustomerDisputedCompletion' | 'CustomerFeedback'
  | 'GraceExpiredClosed' | 'AdminClosed' | 'AdminReopened';
export type LeadEventSource = 'Customer' | 'Office' | 'Admin' | 'System';
export type LeadContactOutcome = 'None' | 'Reached' | 'NoAnswer' | 'CallBackLater' | 'NotInterested' | 'WrongNumber' | 'ViewingArranged';
export type LeadMatchLevel = 'ListingOffice' | 'Neighborhood' | 'District' | 'Governorate' | 'NeighboringGovernorate' | 'Manual';
export type SiteSocialPlatform = 'Facebook' | 'Instagram' | 'TikTok' | 'YouTube' | 'X';

export const LEAD_CONTACT_TIMES: readonly LeadContactTime[] = ['Anytime', 'Morning', 'Afternoon', 'Evening'];
export const LEAD_ASSIGNMENT_STATUSES: readonly LeadAssignmentStatus[] = ['New', 'Viewed', 'Contacted', 'InProgress', 'Completed', 'ClosedNoResult'];
/** What an office may set by hand: New is only the starting state and Viewed is set by opening the lead. */
export const LEAD_SETTABLE_STATUSES: readonly LeadAssignmentStatus[] = ['Contacted', 'InProgress', 'Completed', 'ClosedNoResult'];
export const LEAD_OUTCOMES: readonly LeadContactOutcome[] = ['None', 'Reached', 'NoAnswer', 'CallBackLater', 'NotInterested', 'WrongNumber', 'ViewingArranged'];
export const SOCIAL_PLATFORMS: readonly SiteSocialPlatform[] = ['Facebook', 'Instagram', 'TikTok', 'YouTube', 'X'];

export interface SubmitPublicLeadBody {
  idempotencyKey: string;
  kind: LeadKind;
  fullName: string;
  phoneCountryCode: string;
  phone: string;
  preferredContact: LeadPreferredContact;
  email?: string;
  contactTime: LeadContactTime;
  governorateId?: number;
  districtId?: number;
  neighborhoodId?: number;
  propertyId?: string;
  propertyTypeId?: number;
  budgetMin?: number;
  budgetMax?: number;
  currencyCode?: string;
  details?: string;
  personsCount?: number;
  rentMonths?: number;
  language?: string;
  privacyConsent: boolean;
  marketingConsent: boolean;
  /** The privacy-policy version shown to the visitor; the API keeps it as consent evidence. */
  policyVersion?: string;
  /** Hidden trap field; always empty for a person. */
  website?: string;
  fillMilliseconds?: number;
  challengeToken?: string;
  /** Also e-mail the tracking code to `email` (the server only does it when a mail service is configured). */
  emailTrackingCode?: boolean;
}

export interface PublicLeadResult {
  referenceCode: string;
  duplicate: boolean;
  /** The secret for following the request without an account. Shown once, kept only in memory, never put in a URL. Null for a repeat or when the server has tracking off. */
  trackingCode?: string | null;
}

/** One request as its owner sees it. No office is named anywhere. */
export interface PublicLeadTracking {
  referenceCode: string; kind: LeadKind; createdAt: string; state: LeadLifecycleState;
  graceEndsAt: string | null; closedAt: string | null; allowedActions: LeadCustomerOutcome[]; stillFollowing: boolean;
}

export interface MyPublicLead extends PublicLeadTracking { leadId: string; }

export interface PublicSocialLink { platform: SiteSocialPlatform; url: string; }
export interface AdminSocialLink { platform: SiteSocialPlatform; url: string | null; isActive: boolean; sortOrder: number; isConfigured: boolean; }

export interface OfficeLeadFilter {
  status?: LeadAssignmentStatus | '';
  kind?: LeadKind | '';
  governorateId?: number | null;
  search?: string;
  page?: number;
  pageSize?: number;
}

export interface OfficeLeadListItem {
  assignmentId: string; referenceCode: string; kind: LeadKind; customerName: string; preferredContact: LeadPreferredContact;
  governorateId: number | null; districtId: number | null; neighborhoodId: number | null;
  budgetMin: number | null; budgetMax: number | null; currencyCode: string | null;
  status: LeadAssignmentStatus; receivedAt: string; propertyId: string | null;
  /** Older servers do not send these two. */
  propertyTypeId?: number | null; detailsPreview?: string | null;
}

export interface OfficeLeadStats { total: number; new: number; viewed: number; contacted: number; inProgress: number; completed: number; closedNoResult: number; }

export interface LeadPropertyRef { id: string; title: string; }
export interface OfficeLeadNote { id: string; text: string; outcome: LeadContactOutcome; createdAt: string; isMine: boolean; }
export interface OfficeLeadHistory { from: LeadAssignmentStatus; to: LeadAssignmentStatus; outcome: LeadContactOutcome; at: string; }

export interface OfficeLeadDetail {
  assignmentId: string; referenceCode: string; kind: LeadKind; customerName: string; phone: string;
  preferredContact: LeadPreferredContact; email: string | null; contactTime: LeadContactTime;
  governorateId: number | null; districtId: number | null; neighborhoodId: number | null; propertyTypeId: number | null;
  budgetMin: number | null; budgetMax: number | null; currencyCode: string | null; details: string | null;
  personsCount: number | null; rentMonths: number | null;
  status: LeadAssignmentStatus; lastOutcome: LeadContactOutcome; receivedAt: string; viewedAt: string | null; firstContactedAt: string | null;
  property: LeadPropertyRef | null; otherOfficesCount: number; isAccountRequest: boolean;
  notes: OfficeLeadNote[]; history: OfficeLeadHistory[];
  /** True once the retention job removed the personal data: nobody can be contacted any more. */
  personalDataErased?: boolean;
  /** Older servers do not send these three. Another office is never named. */
  leadClosed?: boolean; maybeCompletedElsewhere?: boolean; awaitingCustomerConfirmation?: boolean;
}

export interface CoverageArea { id: string; governorateId: number; districtId: number | null; }
export type LeadNotifyMode = 'OwnerOnly' | 'AllAuthorizedMembers';
export interface OfficeLeadSettings {
  acceptsBuy: boolean; acceptsRent: boolean; blocked: boolean; coverage: CoverageArea[];
  /** Who is told about a new request; older servers do not send these three. */
  notifyMode?: LeadNotifyMode; notifyRecipientCount?: number; notifyRecipientsCapped?: boolean;
}

export interface AdminLeadFilter {
  reference?: string; kind?: LeadKind | ''; status?: LeadStatus | ''; governorateId?: number | null;
  accountOnly?: boolean | null; unhandled?: boolean; page?: number; pageSize?: number;
}

export type LeadEscalationOutcome = 'AddedOffices' | 'NoOfficeAvailable' | 'LimitReached';

export interface AdminLeadListItem {
  leadId: string; referenceCode: string; kind: LeadKind; customerName: string; phone: string;
  governorateId: number | null; districtId: number | null; neighborhoodId: number | null;
  status: LeadStatus; isAccountRequest: boolean; createdAt: string;
  officesCount: number; viewedCount: number; contactedCount: number; rounds: number; isUnhandled: boolean;
  /** Response target passed with no contact reported (the request is still open). Older servers do not send these. */
  responseOverdue?: boolean; responseTargetAt?: string | null; escalationRounds?: number; lastEscalationOutcome?: LeadEscalationOutcome | null;
  lifecycleState?: LeadLifecycleState;
}

export interface AdminLeadEvent {
  type: LeadLifecycleEventType; source: LeadEventSource; actorUserId: string | null; agencyId: string | null;
  fromState: LeadLifecycleState; toState: LeadLifecycleState; reason: string | null; at: string;
}

export interface AdminLeadOffice {
  assignmentId: string; agencyId: string; agencyName: string; status: LeadAssignmentStatus; matchLevel: LeadMatchLevel;
  rank: number; round: number; assignedAt: string; viewedAt: string | null; firstContactedAt: string | null;
  notifiedAt: string | null; notifyAttempts: number; notifyLastError: string | null;
}

export interface AdminLeadDetail {
  leadId: string; referenceCode: string; kind: LeadKind; customerName: string; phone: string;
  preferredContact: LeadPreferredContact; email: string | null; contactTime: LeadContactTime;
  governorateId: number | null; districtId: number | null; neighborhoodId: number | null; propertyTypeId: number | null;
  budgetMin: number | null; budgetMax: number | null; currencyCode: string | null; details: string | null;
  personsCount: number | null; rentMonths: number | null;
  status: LeadStatus; isAccountRequest: boolean; marketingConsent: boolean; createdAt: string; distributedAt: string | null; rounds: number;
  property: LeadPropertyRef | null; offices: AdminLeadOffice[];
  /** True once the retention job removed the personal data; name and phone are then placeholders. */
  personalDataErased?: boolean; privacyPolicyVersion?: string | null; marketingConsentWithdrawnAt?: string | null;
  /** Follow-up state kept by the escalation job. */
  unhandledSince?: string | null; responseTargetAt?: string | null; responseTargetBreachedAt?: string | null;
  escalationRounds?: number; lastEscalatedAt?: string | null; lastEscalationOutcome?: LeadEscalationOutcome | null; customerFollowUpNoticeAt?: string | null;
  /** Closure and lifecycle (older servers do not send these). */
  lifecycleState?: LeadLifecycleState; closedAt?: string | null; closedReason?: LeadClosedReason | null; customerOutcome?: LeadCustomerOutcome | null;
  graceEndsAt?: string | null; completionReportedAt?: string | null; customerConfirmedContactAt?: string | null;
  customerConfirmedCompletionAt?: string | null; completionDisputedAt?: string | null; reopenCount?: number; events?: AdminLeadEvent[];
}

export interface AdminLeadStats {
  days: number; totalLeads: number; buyLeads: number; rentLeads: number; accountLeads: number; anonymousLeads: number;
  noEligibleOffice: number; unhandled: number; assignments: number; viewed: number; contacted: number; completed: number;
  viewRate: number; contactRate: number; avgFirstContactMinutes: number | null;
  byGovernorate: { governorateId: number | null; count: number }[];
}

export interface AdminOfficeLeadPerformance {
  agencyId: string; agencyName: string; governorateId: number | null; assigned: number; viewed: number; contacted: number; completed: number;
  contactRate: number; avgFirstContactMinutes: number | null; blocked: boolean; blockedReason: string | null; blockedAt: string | null;
  acceptsBuy: boolean; acceptsRent: boolean;
}

export interface AdminLeadStateResult { leadId: string; state: LeadLifecycleState; }

export interface RedistributeLeadResult { leadId: string; added: number; status: LeadStatus; }

/** One row of the administrator's lifecycle metrics. "Confirmed" is the customer's word; "completedByOffice" is only what an office reported. */
export interface AdminLeadMetricsRow {
  key: string; governorateId: number | null; agencyId: string | null; label: string | null; leads: number; contacted: number;
  overTarget: number; unhandled: number; escalated: number; completedByOffice: number; confirmedByCustomer: number;
  completedUnconfirmed: number; noLongerNeeded: number; closedByAdmin: number; disputed: number; reopened: number; stillOpen: number;
  avgFirstViewMinutes: number | null; avgFirstContactMinutes: number | null;
}

export interface AdminLeadMetrics {
  days: number; generatedAt: string; overall: AdminLeadMetricsRow; byKind: AdminLeadMetricsRow[]; byGovernorate: AdminLeadMetricsRow[];
  byOffice: AdminLeadMetricsRow[]; noOfficeDemand: { governorateId: number | null; leads: number }[];
  responseTargetWorkingDays: number; unhandledAfterWorkingDays: number;
}

/** Booleans and counts only; the server never sends a key, address or token here. */
export interface AdminLeadChannelStatus {
  pushConfigured: boolean; emailProvider: string; customerEmailEnabled: boolean; frontendUrlIsHttps: boolean; trackingKeyConfigured: boolean;
  escalationJobEnabled: boolean; officesTotal: number; officesOwnerOnly: number; officesAllMembers: number; officesWithPushDevice: number;
  registeredDevices: number; unnotifiedAssignments: number; stuckAssignments: number; oldestUnnotifiedMinutes: number | null;
  customerNoticesFailed30Days: number; maxNotifyAttempts: number; warnings: string[]; generatedAt: string;
}
