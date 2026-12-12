// src/app/core/models/service.model.ts
//
// HudhudNest Services Marketplace — models matching HudhudNestApi.Application.Services.DTOs.
// This vertical slice ships one working category (Verification / "HudhudNest Verify"); the
// other 12 ServiceCategory values already exist on the backend enum and are included here so
// this file does not need another breaking change when they go live. The /services catalog
// lists all of them; a category with no active offering shows an empty state.

export type ServiceCategory =
  | 'Verification'
  | 'Valuation'
  | 'Inspection'
  | 'Photography'
  | 'PropertyManagement'
  | 'Legal'
  | 'Engineering'
  | 'Maintenance'
  | 'Cleaning'
  | 'Moving'
  | 'Financing'
  | 'Insurance'
  | 'Investment';

/** Display order for the public catalog (/services) — Verification first, as the one live product. */
export const SERVICE_CATEGORIES: readonly ServiceCategory[] = [
  'Verification', 'Valuation', 'Inspection', 'Photography', 'PropertyManagement', 'Legal',
  'Engineering', 'Maintenance', 'Cleaning', 'Moving', 'Financing', 'Insurance', 'Investment'
];

export type ServiceRequestStatus =
  | 'Submitted'
  | 'UnderReview'
  | 'Accepted'
  | 'Scheduled'
  | 'InProgress'
  | 'Completed'
  | 'Reviewed'
  | 'Rejected'
  | 'Cancelled'
  | 'NotCompleted'
  /** A conversation the customer has not confirmed yet: counted as an inquiry, not as a request. */
  | 'Inquiry'
  /** Closed by the system after a month without contact. Kept, never deleted. */
  | 'Expired';

/** Which button opened the conversation: "ask more" or "request this service". */
export type ServiceRequestIntent = 'Inquire' | 'Request';

export type ServiceParty = 'Requester' | 'Provider';

/** Why the provider says a service did not happen (or why they rejected it). Mirrors ServiceOutcomeReason. */
export type ServiceOutcomeReason =
  | 'CustomerUnreachable'
  | 'CustomerNotAvailable'
  | 'CustomerCancelled'
  | 'PriceNotAgreed'
  | 'PropertyNotAccessible'
  | 'OutsideCoverage'
  | 'ProviderUnavailable'
  | 'ScopeNotSuitable'
  | 'Other';

export const SERVICE_OUTCOME_REASONS: readonly ServiceOutcomeReason[] = [
  'CustomerUnreachable', 'CustomerNotAvailable', 'CustomerCancelled', 'PriceNotAgreed',
  'PropertyNotAccessible', 'OutsideCoverage', 'ProviderUnavailable', 'ScopeNotSuitable', 'Other'
];

/** The customer's own reasons (cancelling, a service that did not happen, or a disputed outcome). */
export type ServiceRequesterReason =
  | 'ProviderDidNotContact'
  | 'ProviderNoShow'
  | 'PriceTooHigh'
  | 'ChangedMind'
  | 'FoundOtherProvider'
  | 'NoLongerNeeded'
  | 'TimingNotSuitable'
  | 'ServiceNotAsDescribed'
  | 'QualityIssue'
  | 'Other';

export const SERVICE_REQUESTER_REASONS: readonly ServiceRequesterReason[] = [
  'ProviderDidNotContact', 'ProviderNoShow', 'PriceTooHigh', 'ChangedMind', 'FoundOtherProvider',
  'NoLongerNeeded', 'TimingNotSuitable', 'ServiceNotAsDescribed', 'QualityIssue', 'Other'
];

export type ServiceRequesterAnswer = 'Confirmed' | 'Disputed';

export type ServiceProviderVerificationLevel =
  | 'None'
  | 'AccountVerified'
  | 'IdentityVerified'
  | 'BusinessVerified'
  | 'ServiceVerified';

export interface ServiceOfferingDto {
  id: string;
  serviceProviderId: string;
  serviceProviderDisplayName: string;
  serviceProviderVerificationLevel: ServiceProviderVerificationLevel;
  category: ServiceCategory;
  title: string;
  description?: string | null;
  basePrice?: number | null;
  currencyId?: number | null;
  estimatedDurationDays?: number | null;
  isActive: boolean;
  /** Governorates the provider covers; empty = not restricted (legacy providers). */
  providerCoverageGovernorateIds?: number[] | null;
  createdAt: string;
  /** Average of the visible reviews of this service; null until it has one. */
  averageRating?: number | null;
  reviewCount?: number;
}

export interface ServiceRequestDto {
  id: string;
  requestNumber: string;
  propertyId: string;
  propertyTitle: string;
  propertyMainImageUrl?: string | null;
  requesterId: string;
  requesterName: string;
  serviceProviderId: string;
  serviceProviderDisplayName: string;
  serviceOfferingId: string;
  serviceOfferingTitle: string;
  category: ServiceCategory;
  status: ServiceRequestStatus;
  requesterNote?: string | null;
  providerNote?: string | null;
  scheduledAt?: string | null;
  quotedPrice?: number | null;
  quotedPriceCurrencyId?: number | null;
  finalPrice?: number | null;
  finalPriceCurrencyId?: number | null;
  rejectionReason?: string | null;
  cancellationReason?: string | null;
  completedAt?: string | null;
  createdAt: string;
  updatedAt?: string | null;
  /** Only the requester (and an admin) receive it, and only while the request is alive or delivered. */
  providerContact?: ServiceProviderContact | null;
  outcomeReason?: ServiceOutcomeReason | null;
  outcomeNote?: string | null;
  notCompletedAt?: string | null;
  /** The customer's own answer. Never sent to the provider. */
  requesterAnswer?: ServiceRequesterAnswer | null;
  requesterReason?: ServiceRequesterReason | null;
  requesterFeedbackNote?: string | null;
  requesterFeedbackAt?: string | null;
  intent?: ServiceRequestIntent | null;
  /** Null while it is only an inquiry. */
  confirmedAt?: string | null;
  lastActivityAt?: string | null;
  expiredAt?: string | null;
  /** Who stayed silent when the request expired. */
  expiredWaitingOn?: ServiceParty | null;
  messageCount?: number;
  /** Messages from the other side that the viewer has not opened. */
  unreadMessageCount?: number;
  lastMessageAt?: string | null;
}

/** One message of the conversation between the customer and the provider. */
export interface ServiceRequestMessageDto {
  id: string;
  serviceRequestId: string;
  senderParty: ServiceParty;
  senderName: string;
  body: string;
  createdAt: string;
  readAt?: string | null;
  isMine: boolean;
}

export const SERVICE_MESSAGE_MAX_LENGTH = 1000;

export interface ServiceProviderContact {
  phone?: string | null;
  email?: string | null;
}

export interface NotCompletedServiceRequestPayload {
  reason: ServiceOutcomeReason;
  note?: string | null;
}

export interface ServiceRequestFeedbackPayload {
  answer: ServiceRequesterAnswer;
  reason?: ServiceRequesterReason | null;
  note?: string | null;
}

export interface ServiceRequestStatusHistoryDto {
  id: string;
  fromStatus?: ServiceRequestStatus | null;
  toStatus: ServiceRequestStatus;
  changedByUserId?: string | null;
  note?: string | null;
  createdAt: string;
}

export interface ServiceReviewDto {
  id: string;
  serviceRequestId: string;
  serviceProviderId: string;
  reviewerId: string;
  reviewerName: string;
  rating: number;
  comment?: string | null;
  createdAt: string;
  /** Optional per-criterion answers (1..5); null when the customer skipped them or the review predates them. */
  qualityRating?: number | null;
  punctualityRating?: number | null;
  professionalismRating?: number | null;
  valueRating?: number | null;
  responsivenessRating?: number | null;
}

export const SERVICE_RATING_CRITERIA = ['quality', 'punctuality', 'professionalism', 'value', 'responsiveness'] as const;
export type ServiceRatingCriterion = typeof SERVICE_RATING_CRITERIA[number];

/** Average, count, star distribution and criteria averages of a provider's visible reviews. */
export interface ServiceReviewSummaryDto {
  serviceProviderId: string;
  average: number | null;
  count: number;
  /** Five entries: the number of reviews with 1, 2, 3, 4 and 5 stars. */
  distribution: number[];
  qualityAverage: number | null;
  punctualityAverage: number | null;
  professionalismAverage: number | null;
  valueAverage: number | null;
  responsivenessAverage: number | null;
  /** Reviews grouped by service category; a category without reviews is absent. */
  categories?: ServiceCategoryRatingDto[];
}

/** One provider's reviews inside one service category. `average` is null until the category has enough reviews. */
export interface ServiceCategoryRatingDto {
  category: string;
  count: number;
  average: number | null;
}

/** Fewer reviews than this in a category: show the count, not an average (mirrors the API's threshold). */
export const MIN_REVIEWS_FOR_CATEGORY_AVERAGE = 3;

export const SERVICE_REVIEW_REPORT_REASONS = ['Abusive', 'FalseOrNotACustomer', 'Spam', 'PersonalInformation', 'Other'] as const;
export type ServiceReviewReportReason = typeof SERVICE_REVIEW_REPORT_REASONS[number];

export type ServiceReviewSort = 'Newest' | 'Highest' | 'Lowest';

export interface CreateServiceRequestPayload {
  propertyId: string;
  serviceOfferingId: string;
  /** The first message of the conversation. Required whenever an intent is sent. */
  requesterNote?: string | null;
  intent?: ServiceRequestIntent | null;
}

export interface AddServiceReviewPayload {
  rating: number;
  comment?: string | null;
  qualityRating?: number | null;
  punctualityRating?: number | null;
  professionalismRating?: number | null;
  valueRating?: number | null;
  responsivenessRating?: number | null;
}

/** Client-side mirror of CreateServiceRequestCommandValidator — a fast, friendly check
 * before the round trip; the backend remains the actual authority. */
export function validateCreateServiceRequest(payload: CreateServiceRequestPayload): string | null {
  if (!payload.propertyId) return 'SERVICE_REQUEST.PROPERTY_REQUIRED';
  if (!payload.serviceOfferingId) return 'SERVICE_REQUEST.OFFERING_REQUIRED';
  if (payload.requesterNote && payload.requesterNote.length > SERVICE_MESSAGE_MAX_LENGTH) return 'SERVICE_REQUEST.NOTE_TOO_LONG';
  if (payload.intent && !payload.requesterNote?.trim()) return 'SERVICE_REQUEST.MESSAGE_REQUIRED';
  return null;
}

/** The statuses a requester can still cancel from — mirrors ServiceRequest.Cancel's guard. */
export const CANCELLABLE_STATUSES: ServiceRequestStatus[] = [
  'Inquiry', 'Submitted', 'UnderReview', 'Accepted', 'Scheduled', 'InProgress'
];

/** The two sides talk until the request is delivered or closed (mirrors ServiceRequest.CanExchangeMessages). */
export function canExchangeMessages(status: ServiceRequestStatus): boolean {
  return status === 'Inquiry' || status === 'UnderReview' || status === 'Accepted'
    || status === 'Scheduled' || status === 'InProgress';
}

/** The customer turns an inquiry into a request once they have written to the provider. */
export function canConfirmRequest(request: ServiceRequestDto, currentUserId: string | null): boolean {
  return !!currentUserId
    && request.requesterId === currentUserId
    && request.status === 'Inquiry'
    && (request.messageCount ?? 0) > 0;
}

/** Once Completed, the requester may leave exactly one review. */
export function canReview(request: ServiceRequestDto, currentUserId: string | null): boolean {
  return !!currentUserId && request.requesterId === currentUserId && request.status === 'Completed';
}

/** After the provider closed the request (done or not done) the customer is asked once whether that is right. */
export function needsRequesterFeedback(request: ServiceRequestDto, currentUserId: string | null): boolean {
  return !!currentUserId
    && request.requesterId === currentUserId
    && !request.requesterAnswer
    && (request.status === 'Completed' || request.status === 'NotCompleted');
}

/** Where the provider may close a request as done or not done (mirrors ServiceRequest.EnsureCanClose). */
export function canCloseRequest(status: ServiceRequestStatus): boolean {
  return status === 'Accepted' || status === 'Scheduled' || status === 'InProgress';
}

// ---------------------------------------------------------------------------
// Provider side — matches ServiceProvidersController / ServiceRequestsController's
// provider-inbox + accept/reject/schedule/start/complete lifecycle. See
// provider-inbox.page.ts / provider-request-detail.page.ts, the frontend entry
// points that consume these.
// ---------------------------------------------------------------------------

export interface ServiceProviderDto {
  id: string;
  userId: string;
  agencyId?: string | null;
  displayName: string;
  bio?: string | null;
  logoUrl?: string | null;
  contactEmail?: string | null;
  contactPhone?: string | null;
  verificationLevel: ServiceProviderVerificationLevel;
  isActive: boolean;
  /** Provider status, kept apart from the application status. */
  status?: ServiceProviderStatus;
  statusReason?: string | null;
  approvedCategories?: ServiceCategory[];
  coverageGovernorateIds?: number[];
  averageRating?: number | null;
  reviewCount: number;
  createdAt: string;
}

export type ServiceProviderStatus = 'Active' | 'Suspended' | 'Revoked';

export interface UpdateServiceProviderProfilePayload {
  displayName: string;
  bio?: string | null;
  contactEmail?: string | null;
  contactPhone?: string | null;
}

export interface ServiceRequestDocumentDto {
  id: string;
  serviceRequestId: string;
  fileUrl: string;
  fileType: string;
  fileName: string;
  uploadedByUserId: string;
  createdAt: string;
}

export interface AcceptServiceRequestPayload {
  quotedPrice?: number | null;
  quotedPriceCurrencyId?: number | null;
  providerNote?: string | null;
}

export interface CompleteServiceRequestPayload {
  finalPrice?: number | null;
  finalPriceCurrencyId?: number | null;
}

/** Mirrors ServiceRequest's state machine — which single provider action (if any) applies
 * to a request's current status. 'None' covers terminal/non-actionable states (Completed,
 * Reviewed, Rejected, Cancelled).
 *
 * ✅ تصحيح (وُجد بتدقيق حيّ): 'Submitted' كانت هنا خطأً بدل 'UnderReview'. الباك اند
 * (ServiceRequestStatus.cs) يوثّق صراحة أن كل طلب يُنشأ مباشرة بحالة UnderReview —
 * "Submitted" لحظية فقط داخل ServiceRequest.Create ولا تُخزَّن أبداً كحالة فعلية
 * يراها مزوّد الخدمة. AcceptServiceRequestCommandHandler/RejectServiceRequestCommandHandler
 * يتطلبان EnsureStatus(UnderReview) تحديداً — القبول/الرفض من 'Submitted' يفشل بـ409
 * دائماً في الواقع، لأن أي طلب حقيقي لا يصل بهذه الحالة إطلاقاً. */
export type ProviderAction = 'Reply' | 'AcceptOrReject' | 'Schedule' | 'Start' | 'Complete' | 'None';

export function nextProviderAction(status: ServiceRequestStatus): ProviderAction {
  switch (status) {
    case 'Inquiry': return 'Reply'; // not a request yet: answer the customer, or decline
    case 'Submitted': // نظرياً غير قابل للحدوث فعلياً (انظر التعليق أعلاه) — يُعامَل بنفس UnderReview احتياطاً.
    case 'UnderReview': return 'AcceptOrReject';
    case 'Accepted': return 'Schedule';
    case 'Scheduled': return 'Start';
    case 'InProgress': return 'Complete';
    default: return 'None'; // Completed, Reviewed, Rejected, Cancelled, NotCompleted, Expired
  }
}
