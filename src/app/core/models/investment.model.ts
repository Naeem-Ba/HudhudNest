// Investment Discovery Portal — Phase 1 (backend: HudhudNestApi.Controllers.InvestmentsController /
// AdminInvestmentsController). Discovery/analysis + Expression of Interest only — nothing here
// ever represents a real investment, payment, or commitment.

export type InvestmentProjectType =
  | 'Residential'
  | 'Commercial'
  | 'Mixed'
  | 'Industrial'
  | 'Land'
  | 'Renovation'
  | 'NewConstruction';

export type InvestmentProjectStatus =
  | 'Draft'
  | 'UnderReview'
  | 'Approved'
  | 'Scheduled'
  | 'Published'
  | 'Closed'
  | 'Rejected'
  | 'Suspended';

export type InvestmentRiskLevel = 'Low' | 'Medium' | 'High' | 'VeryHigh';

export type InvestmentDocumentType =
  | 'ProjectPlan'
  | 'FinancialStatement'
  | 'Valuation'
  | 'LegalDocument'
  | 'Permit'
  | 'Prospectus'
  | 'Other'
  /** Deed or the owner's authorisation to the office. Always private: never public, opened through a short-lived signed link. */
  | 'OwnershipDocument';

export type InvestmentUpdateType =
  | 'General'
  | 'ConstructionStarted'
  | 'RenovationProgress'
  | 'Milestone'
  | 'FinancialUpdate';

export type InvestmentInterestStatus = 'Active' | 'Withdrawn' | 'Contacted';

export interface InvestmentProjectSummary {
  id: string;
  title: string;
  shortDescription: string | null;
  projectType: InvestmentProjectType;
  status: InvestmentProjectStatus;
  propertyCity: string;
  propertyCountryCode: string | null;
  propertyMainImageUrl: string | null;
  targetAmount: number;
  raisedAmount: number;
  minimumInvestment: number;
  maximumInvestment: number | null;
  currency: string;
  investmentTermMonths: number;
  expectedReturnMin: number;
  expectedReturnMax: number;
  riskLevel: InvestmentRiskLevel | null;
  publishedAt: string | null;
  remainingAmount: number;
  fundingProgressPercent: number;
}

/** The office that offers a project (audit 2026-12-01, D-02). `isVerified` is the office's own administrative verification. */
export interface InvestmentOfferingParty {
  agencyId: string;
  name: string;
  slug: string;
  isVerified: boolean;
}

export interface InvestmentProjectDetails {
  id: string;
  propertyId: string;
  title: string;
  shortDescription: string | null;
  description: string;
  projectType: InvestmentProjectType;
  status: InvestmentProjectStatus;
  propertyTitle: string;
  propertyCity: string;
  propertyCountryCode: string | null;
  propertyLatitude: number | null;
  propertyLongitude: number | null;
  propertyMainImageUrl: string | null;
  targetAmount: number;
  raisedAmount: number;
  minimumInvestment: number;
  maximumInvestment: number | null;
  currency: string;
  investmentTermMonths: number;
  expectedReturnMin: number;
  expectedReturnMax: number;
  riskLevel: InvestmentRiskLevel | null;
  startDate: string | null;
  endDate: string | null;
  publishedAt: string | null;
  remainingAmount: number;
  fundingProgressPercent: number;
  /** Absent on projects that predate the offering party. */
  offeringParty?: InvestmentOfferingParty | null;
}

export interface InvestmentFinancialSummary {
  investmentProjectId: string;
  propertyEstimatedValue: number | null;
  purchasePrice: number;
  renovationCost: number;
  constructionCost: number;
  taxes: number;
  notaryCost: number;
  brokerCost: number;
  financingCost: number;
  operatingCost: number;
  contingencyReserve: number;
  totalProjectCost: number;
  expectedRevenue: number;
  expectedProfit: number;
}

export interface InvestmentRisk {
  investmentProjectId: string;
  riskLevel: InvestmentRiskLevel;
  marketRisk: InvestmentRiskLevel;
  liquidityRisk: InvestmentRiskLevel;
  projectRisk: InvestmentRiskLevel;
  financingRisk: InvestmentRiskLevel;
  developerRisk: InvestmentRiskLevel;
  riskScore: number;
  riskSummary: string;
}

export interface InvestmentDocument {
  id: string;
  documentType: InvestmentDocumentType;
  fileName: string;
  version: number;
  publishedAt: string | null;
  url: string;
}

export interface InvestmentUpdateItem {
  id: string;
  title: string;
  content: string;
  updateType: InvestmentUpdateType;
  publishedAt: string;
}

export interface InvestmentInterest {
  id: string;
  investmentProjectId: string;
  projectTitle: string;
  status: InvestmentInterestStatus;
  createdAt: string;
}

export interface InvestmentWatchlistItem {
  investmentProjectId: string;
  createdAt: string;
  project: InvestmentProjectSummary;
}

export interface InvestmentProjectFilter {
  search?: string;
  projectType?: InvestmentProjectType;
  riskLevel?: InvestmentRiskLevel;
  minTermMonths?: number;
  maxTermMonths?: number;
  minTargetAmount?: number;
  maxTargetAmount?: number;
  minExpectedReturn?: number;
  city?: string;
  /** Only the projects this office offers (the office page's investment list). */
  agencyId?: string;
  page?: number;
  pageSize?: number;
}

export interface InvestmentCalculatorScenario {
  initialAmount: number;
  estimatedReturnAmount: number;
  estimatedTotal: number;
  annualizedReturnPercent: number;
}

export interface InvestmentCalculatorResult {
  investmentProjectId: string;
  amount: number;
  termMonths: number;
  currency: string;
  conservative: InvestmentCalculatorScenario;
  base: InvestmentCalculatorScenario;
  optimistic: InvestmentCalculatorScenario;
  disclaimer: string;
}

// ── Admin (Phase 2) — backend: HudhudNestApi.Controllers.AdminInvestmentsController,
// [Authorize(Roles = "Admin")] on every action. ─────────────────────────────────

/** Every state a project can be in — the public list/detail only ever return Published. */
export interface AdminInvestmentProjectListItem {
  id: string;
  title: string;
  status: InvestmentProjectStatus;
  projectType: InvestmentProjectType;
  ownerUserId: string;
  targetAmount: number;
  raisedAmount: number;
  createdAt: string;
  publishedAt: string | null;
  /** People whose expression of interest is currently Active (P10-D01). */
  activeInterestCount: number;
  /** The offering office (D-02); null on projects that predate it. */
  offeringAgencyId?: string | null;
  offeringAgencyName?: string | null;
  isOwnershipVerified?: boolean;
}

/** One person who expressed interest in a project (staff view). Not an investment: no amount, no commitment. */
export interface AdminInvestmentInterest {
  id: string;
  userId: string;
  userName: string;
  email: string | null;
  phoneNumber: string | null;
  status: InvestmentInterestStatus;
  createdAt: string;
  updatedAt: string;
}

export interface AdminInvestmentProjectFilter {
  search?: string;
  status?: InvestmentProjectStatus;
  projectType?: InvestmentProjectType;
  page?: number;
  pageSize?: number;
}

/** Same shape as the public InvestmentProjectDetails — admin's GetProjectReview returns it
 * regardless of Status (the public endpoint 404s on anything but Published). */
export type AdminInvestmentProjectDetails = InvestmentProjectDetails;

export interface InvestmentProjectPublishReadiness {
  hasTitleAndDescription: boolean;
  hasFinancials: boolean;
  hasRiskAssessment: boolean;
  hasRequiredDocuments: boolean;
  isReady: boolean;
}

/** What the administrator needs to check an offering: the office with its own verification state, this project's
 * ownership verification, and who created the project (the creator can neither verify nor approve it: D-03). */
export interface InvestmentOfferingReview {
  agencyId: string;
  name: string;
  slug: string;
  verificationStatus: 'Unverified' | 'Pending' | 'Verified' | 'Rejected' | 'Revoked';
  licenseNumber: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  city: string | null;
  officeIsActive: boolean;
  ownershipVerified: boolean;
  ownershipVerifiedAt: string | null;
  ownershipVerifiedByUserId: string | null;
  ownershipVerificationNote: string | null;
  creatorUserId: string;
}

export interface InvestmentProjectReview {
  project: AdminInvestmentProjectDetails;
  rejectionReason: string | null;
  financials: InvestmentFinancialSummary | null;
  risk: InvestmentRisk | null;
  publicDocumentCount: number;
  readiness: InvestmentProjectPublishReadiness;
  /** Null on a project that predates the offering party (it must be given an office before approval). */
  offering?: InvestmentOfferingReview | null;
}

export interface AdminInvestmentDocument extends InvestmentDocument {
  isPublic: boolean;
}

/** Why an administrator cannot approve a project yet; empty means nothing blocks it (the server checks all of this too). */
export type InvestmentApprovalBlocker =
  | 'NO_OFFICE'
  | 'OFFICE_INACTIVE'
  | 'OFFICE_NOT_VERIFIED'
  | 'OWNERSHIP_NOT_VERIFIED'
  | 'IS_CREATOR';

/** Explicit workflow actions on InvestmentProject — never a raw status assignment. Matches the
 * backend's own state machine one-for-one (HudhudNestApi.Domain.Investments.Entities.InvestmentProject). */
export type InvestmentWorkflowAction =
  | 'submit-review'
  | 'approve'
  | 'reject'
  | 'schedule'
  | 'publish'
  | 'suspend'
  | 'resume'
  | 'close';

export interface CreateInvestmentProjectRequest {
  propertyId: string;
  title: string;
  description: string;
  projectType: InvestmentProjectType;
  currency: string;
  /** Required for every new project (D-02): the office that offers it. */
  offeringAgencyId: string;
}

export interface UpdateInvestmentProjectRequest {
  title: string;
  shortDescription: string | null;
  description: string;
  projectType: InvestmentProjectType;
  targetAmount: number;
  minimumInvestment: number;
  maximumInvestment: number | null;
  currency: string;
  investmentTermMonths: number;
  expectedReturnMin: number;
  expectedReturnMax: number;
  startDate: string | null;
  endDate: string | null;
  raisedAmount: number;
}

export interface SetInvestmentFinancialsRequest {
  purchasePrice: number;
  renovationCost: number;
  constructionCost: number;
  taxes: number;
  notaryCost: number;
  brokerCost: number;
  financingCost: number;
  operatingCost: number;
  contingencyReserve: number;
  expectedRevenue: number;
  expectedProfit: number;
}

export interface SetInvestmentRiskRequest {
  riskLevel: InvestmentRiskLevel;
  marketRisk: InvestmentRiskLevel;
  liquidityRisk: InvestmentRiskLevel;
  projectRisk: InvestmentRiskLevel;
  financingRisk: InvestmentRiskLevel;
  developerRisk: InvestmentRiskLevel;
  riskScore: number;
  riskSummary: string;
}

export interface AddInvestmentUpdateRequest {
  title: string;
  content: string;
  updateType: InvestmentUpdateType;
}

// ── Office workbench (audit 2026-12-01, D-02): GET/POST/PUT /api/agency/investments ──────

export interface AgencyInvestmentListItem {
  id: string;
  propertyId: string;
  propertyTitle: string;
  title: string;
  status: InvestmentProjectStatus;
  projectType: InvestmentProjectType;
  targetAmount: number;
  currency: string;
  createdAt: string;
  publishedAt: string | null;
  /** Why the administrators sent it back; set while the project is Rejected. */
  rejectionReason: string | null;
  isOwnershipVerified: boolean;
  /** True while the project is still the office's to edit (Draft or returned). */
  canEdit: boolean;
}

export interface AgencyInvestmentReadiness {
  hasTitleAndDescription: boolean;
  hasFinancials: boolean;
  hasOwnershipDocument: boolean;
  officeIsVerified: boolean;
  /** Only the office owner may send the project to the administrators. */
  isOwner: boolean;
  canSubmit: boolean;
}

export interface AgencyInvestmentDocument extends InvestmentDocument {
  isPublic?: boolean;
}

/** The office's view: no risk assessment and no list of interested investors, on purpose. */
export interface AgencyInvestmentDetails {
  project: InvestmentProjectDetails;
  rejectionReason: string | null;
  isOwnershipVerified: boolean;
  canEdit: boolean;
  financials: InvestmentFinancialSummary | null;
  documents: AgencyInvestmentDocument[];
  readiness: AgencyInvestmentReadiness;
}

export interface CreateAgencyInvestmentRequest {
  propertyId: string;
  title: string;
  description: string;
  projectType: InvestmentProjectType;
  currency: string;
}

/** Same fields as the administrator's edit, minus the raised amount (which only an administrator corrects). */
export type UpdateAgencyInvestmentRequest = Omit<UpdateInvestmentProjectRequest, 'raisedAmount'>;
