export const SYSTEM_ROLES = {
  Admin: 'Admin',
  Evaluator: 'Evaluator',
  ChiefOfEod: 'Chief of EOD',
  RegionalDirector: 'Regional Director',
  Legal: 'Legal',
  Accountant: 'Accountant',
  Cashier: 'Cashier',
  SuperAdmin: 'superadmin',
  Client: 'Client',
} as const;

export type SystemRole = typeof SYSTEM_ROLES[keyof typeof SYSTEM_ROLES];

export interface ApiResponse<T> {
  succeeded: boolean;
  message: string | null;
  data: T | null;
  errors: Record<string, string[]> | null;
}

export interface PaginatedApiResponse<T> {
  succeeded: boolean;
  message: string | null;
  data: T[] | null;
  pageNumber: number;
  pageSize: number;
  totalPages: number;
  totalCount: number;
}

export interface Region {
  id: string;
  code: string;
  name: string;
  isActive: boolean;
}

export interface Province {
  id: string;
  regionId: string;
  region?: Region;
  code: string;
  name: string;
  isActive: boolean;
}

export interface Municipality {
  id: string;
  provinceId: string;
  province?: Province;
  code: string;
  name: string;
  isActive: boolean;
}

export interface Barangay {
  id: string;
  municipalityId: string;
  municipality?: Municipality;
  code: string;
  name: string;
  isActive: boolean;
}

export interface CreateRegionCommand {
  code: string;
  name: string;
}

export interface UpdateRegionCommand {
  id: string;
  code: string;
  name: string;
  isActive: boolean;
}

export interface CreateProvinceCommand {
  regionId: string;
  code: string;
  name: string;
}

export interface UpdateProvinceCommand {
  id: string;
  regionId: string;
  code: string;
  name: string;
  isActive: boolean;
}

export interface CreateMunicipalityCommand {
  provinceId: string;
  code: string;
  name: string;
}

export interface UpdateMunicipalityCommand {
  id: string;
  provinceId: string;
  code: string;
  name: string;
  isActive: boolean;
}

export interface CreateBarangayCommand {
  municipalityId: string;
  code: string;
  name: string;
}

export interface UpdateBarangayCommand {
  id: string;
  municipalityId: string;
  code: string;
  name: string;
  isActive: boolean;
}

export interface ExamSchedule {
  id: string;
  title: string;
  examType: string;
  regionId: string;
  regionName: string;
  venue: string;
  examDate: string;
  applicationDeadline: string;
  maxSlots: number;
  maximumSlots?: number | null;
  registeredSlots: number;
  isPublished: boolean;
  description?: string | null;
  remarks?: string | null;
  createdAt?: string;
  // Connected Service Fields
  serviceId?: string | null;
  serviceName?: string | null;
  serviceCode?: string | null;
  tenantId?: string | null;
  startDate?: string | null;
  endDate?: string | null;
  startApplication?: string | null;
  endApplication?: string | null;
  startTime?: string | null;
  endTime?: string | null;
}

export interface CreateExamScheduleCommand {
  title: string;
  examType: string;
  regionId: string;
  venue: string;
  examDate: string;
  applicationDeadline: string;
  maxSlots: number;
  maximumSlots?: number | null;
  isPublished: boolean;
  description?: string | null;
  remarks?: string | null;
  // Connected Service Fields
  serviceId?: string | null;
  tenantId?: string | null;
  startDate?: string | null;
  endDate?: string | null;
  startApplication?: string | null;
  endApplication?: string | null;
}

export interface UpdateExamScheduleCommand {
  id: string;
  title: string;
  examType: string;
  regionId: string;
  venue: string;
  examDate: string;
  applicationDeadline: string;
  maxSlots: number;
  maximumSlots?: number | null;
  isPublished: boolean;
  description?: string | null;
  remarks?: string | null;
}

export interface ScheduleItemDto {
  id: string;
  serviceId: string;
  serviceName?: string | null;
  serviceCode?: string | null;
  tenantId: string;
  venue: string;
  startDate: string;
  endDate: string;
  startTime?: string | null;
  endTime?: string | null;
  startApplication?: string | null;
  endApplication?: string | null;
  isPublished: boolean;
  maximumSlots?: number | null;
  remarks?: string | null;
  createdAt: string;
}

export interface CreateSchedulePayload {
  serviceId: string;
  tenantId: string;
  venue: string;
  startDate: string;
  endDate: string;
  startTime?: string | null;
  endTime?: string | null;
  startApplication?: string | null;
  endApplication?: string | null;
  isPublished?: boolean;
  maximumSlots?: number | null;
  remarks?: string | null;
}

export interface UpdateSchedulePayload {
  venue: string;
  startDate: string;
  endDate: string;
  startTime?: string | null;
  endTime?: string | null;
  startApplication?: string | null;
  endApplication?: string | null;
  maximumSlots?: number | null;
  remarks?: string | null;
}

export interface PublishSchedulePayload {
  isPublished?: boolean | null;
}

// Tenant and Member Management Types
export interface Tenant {
  id: string;
  name: string;
  code: string;
  description?: string | null;
  isActive: boolean;
  regionId: string;
  createdAt?: string;
  createdBy?: string | null;
  lastModifiedAt?: string | null;
  lastModifiedBy?: string | null;
  tenantMembersTotal?: number;
  clientTotal?: number;
  fieldOfficesCount?: number;
  allowSystemAdminDataVisibility?: boolean;
}

export interface CreateTenantCommand {
  name: string;
  code: string;
  description?: string | null;
  regionId: string;
  isActive?: boolean;
}

export interface UpdateTenantCommand {
  id: string;
  name: string;
  code: string;
  description?: string | null;
  isActive: boolean;
  regionId: string;
}

export interface TenantMember {
  id: string;
  tenantId: string;
  tenantName: string;
  userId: string | null;
  userEmail: string;
  userFirstName: string;
  userLastName: string;
  roleId: string;
  roleKey?: string;
  roleName?: string;
  fieldOfficeId?: string | null;
  fieldOfficeName?: string | null;
  jobTitle?: string | null;
  level?: string | null;
  division: string;
  position: string;
  designation?: string | null;
  isVacant?: boolean;
  vacatedAt?: string | null;
  vacatedReason?: string | null;
  vacatedRemarks?: string | null;
  previousOccupantUserId?: string | null;
  previousOccupantName?: string | null;
  previousOccupantEmail?: string | null;
  hasTransactions?: boolean;
  isDeleted?: boolean;
  createdAt?: string;
  createdBy?: string | null;
  lastModifiedAt?: string | null;
  lastModifiedBy?: string | null;
}

export interface VacateTenantMemberPositionCommand {
  tenantId: string;
  memberId: string;
  reason: string;
  remarks?: string | null;
  clearMatchingRegionalSignatory?: boolean;
  reassignInTenant?: boolean;
  targetVacantMemberId?: string | null;
  newRoleId?: string | null;
  newFieldOfficeId?: string | null;
  newJobTitle?: string | null;
  newLevel?: string | null;
  newDivision?: string | null;
  newPosition?: string | null;
  newDesignation?: string | null;
}

export interface VacatePositionResultDto {
  vacatedPosition: TenantMember;
  reassignedPosition?: TenantMember | null;
  clearedSignatorySlots?: string[];
}

export interface FillVacantPositionCommand {
  tenantId: string;
  memberId: string;
  userId: string;
  vacatePreviousSeatIfInSameTenant?: boolean;
  previousSeatVacateReason?: string | null;
  roleId?: string | null;
  fieldOfficeId?: string | null;
  jobTitle?: string | null;
  level?: string | null;
  division?: string | null;
  position?: string | null;
  designation?: string | null;
}

export interface FillVacantPositionResultDto {
  filledPosition: TenantMember;
  vacatedPreviousPosition?: TenantMember | null;
}

export interface AssignUserToTenantCommand {
  tenantId: string;
  userId: string;
  roleId: string;
  fieldOfficeId?: string | null;
  jobTitle?: string | null;
  level?: string | null;
  division: string;
  position: string;
  designation?: string | null;
}

export interface UpdateMemberDetailsCommand {
  memberId: string;
  tenantId: string;
  roleId: string;
  fieldOfficeId?: string | null;
  jobTitle?: string | null;
  level?: string | null;
  division: string;
  position: string;
  designation?: string | null;
}

export interface ReassignMemberFieldOfficeCommand {
  tenantId: string;
  memberId: string;
  targetFieldOfficeId: string;
  reason?: string | null;
  remarks?: string | null;
}

export interface ReassignFieldOfficeResultDto {
  member: TenantMember;
  previousFieldOfficeId?: string | null;
  previousFieldOfficeName?: string | null;
  newFieldOfficeId: string;
  newFieldOfficeName: string;
  wasOfficerInChargeOfPreviousOffice: boolean;
  previousOicFieldOfficeName?: string | null;
}

export interface FieldOffice {
  id: string;
  tenantId: string;
  name: string;
  code: string;
  category?: string;
  description?: string | null;
  regionId: string;
  regionName?: string | null;
  provinceId?: string | null;
  provinceName?: string | null;
  address: string;
  contactPhone: string;
  contactEmail: string;
  officerInChargeId: string;
  officerInChargeName?: string | null;
  officerInChargeEmail?: string | null;
  isActive: boolean;
  allowSpectrumInspection: boolean;
  allowPermitIssuance: boolean;
  allowComplaintReception: boolean;
  assignedMemberCount?: number;
  createdAt?: string;
}

export interface CreateFieldOfficeCommand {
  tenantId: string;
  name: string;
  code: string;
  description?: string | null;
  regionId: string;
  provinceId?: string | null;
  address: string;
  contactPhone: string;
  contactEmail: string;
  officerInChargeId: string;
  allowSpectrumInspection: boolean;
  allowPermitIssuance: boolean;
  allowComplaintReception: boolean;
}

export interface UpdateFieldOfficeCommand {
  id: string;
  tenantId: string;
  name: string;
  code: string;
  description?: string | null;
  regionId: string;
  provinceId?: string | null;
  address: string;
  contactPhone: string;
  contactEmail: string;
  officerInChargeId: string;
  isActive: boolean;
  allowSpectrumInspection: boolean;
  allowPermitIssuance: boolean;
  allowComplaintReception: boolean;
}

export interface User {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  isActive: boolean;
  createdAt?: string;
}

export type AccountStatus =
  | "active"
  | "locked"
  | "suspended"
  | "pending_verification";

export interface GlobalSupportUser {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  phoneNumber?: string | null;
  regionId: string;
  regionName: string;
  tenantId?: string | null;
  tenantName?: string | null;
  fieldOfficeName?: string | null;
  status: AccountStatus;
  isSuperAdmin?: boolean;
  isLockedOut: boolean;
  mfaEnabled: boolean;
  mfaMethod?: string | null;
  lastLoginAt?: string | null;
  failedLoginAttempts: number;
  authProvider: "Managed Identity" | "Clerk" | "Local" | "AzureAD" | "GovSSO";
  assignedRoles: string[];
  createdAt: string;
  openTicketsCount: number;
  totalTicketsCount: number;
  hasTransactions?: boolean;
}

export interface TenantClientDto {
  id: string;
  userId?: string | null;
  name: string;
  email: string;
  organization: string;
  licenseCategory: string;
  status: string;
  applicationCount: number;
  registeredDate?: string | null;
}

export interface TenantClientTransactionDto {
  id: string;
  refNo: string;
  type: string;
  amount: number;
  status: string;
  date: string;
}

export interface TenantTransactionDto {
  id: string;
  refNo: string;
  applicantName: string;
  serviceType: string;
  amount: number;
  paymentStatus: string;
  date: string;
}

export interface TenantClientAuthorizationDto {
  id: string;
  documentNumber: string;
  documentType: string;
  serviceName: string;
  status: string;
  issueDate: string;
  expiryDate?: string | null;
}

export interface TenantClientDetailsDto {
  id: string;
  userId?: string | null;
  name: string;
  email: string;
  contactNumber: string;
  address: string;
  nationality: string;
  sex?: string | null;
  birthDate?: string | null;
  organization?: string | null;
  companyRegistrationNumber?: string | null;
  companyAddress?: string | null;
  companyEmail?: string | null;
  companyContactNumber?: string | null;
  serviceType: string;
  serviceCode: string;
  applicationNumber: string;
  referenceNumber: string;
  status: string;
  applicationMode: string;
  totalApplications: number;
  registeredDate: string;
  transactions: TenantClientTransactionDto[];
  issuedAuthorizations?: TenantClientAuthorizationDto[] | null;
}

export interface UserSession {
  id: string;
  userId: string;
  device: string;
  browser: string;
  ipAddress: string;
  location: string;
  lastActive: string;
  isCurrent: boolean;
}

export interface LoginAuditLog {
  id: string;
  userId: string;
  timestamp: string;
  status: "success" | "failed";
  ipAddress: string;
  location: string;
  deviceInfo: string;
  authProvider: string;
  failureReason?: string | null;
}

export type SupportTicketCategory =
  | "Login Issue"
  | "Access Rights"
  | "MFA Problem"
  | "Region Scope"
  | "Queue & Workflow"
  | "Billing & Printing"
  | "General Troubleshooting";

export type SupportTicketStatus = "Open" | "In Progress" | "Resolved" | "Closed";
export type SupportTicketPriority = "Low" | "Medium" | "High" | "Urgent";

export interface SupportTicketSummary {
  id: string;
  ticketNumber: string;
  subject: string;
  category: SupportTicketCategory;
  status: SupportTicketStatus;
  priority: SupportTicketPriority;
  description?: string;
  affectedModule?: string | null;
  resolutionNotes?: string | null;
  createdAt: string;
  lastUpdatedAt: string;
}

export interface SupportTicketDto {
  id: string;
  ticketNumber: string;
  userId: string;
  tenantId?: string | null;
  tenantName?: string | null;
  tenantCode?: string | null;
  reporterName: string;
  reporterEmail: string;
  reporterRole?: string | null;
  category: SupportTicketCategory;
  priority: SupportTicketPriority;
  affectedModule?: string | null;
  subject: string;
  description: string;
  status: SupportTicketStatus;
  resolutionNotes?: string | null;
  resolvedByUserId?: string | null;
  resolvedAt?: string | null;
  createdAt: string;
  lastUpdatedAt: string;
}

export interface SubmitSupportTicketRequest {
  category: SupportTicketCategory;
  priority: SupportTicketPriority;
  subject: string;
  description: string;
  affectedModule?: string;
  reporterRole?: string;
  tenantId?: string;
}

export interface UpdateSupportTicketStatusRequest {
  status: SupportTicketStatus;
  resolutionNotes?: string;
}

export interface SupportDiagnosticNote {
  id: string;
  userId: string;
  authorName: string;
  authorRole: string;
  createdAt: string;
  note: string;
  actionTaken?: string | null;
}

export interface UserDiagnosticDetails {
  user: GlobalSupportUser;
  activeSessions: UserSession[];
  loginHistory: LoginAuditLog[];
  effectivePermissions: string[];
  supportTickets: SupportTicketSummary[];
  diagnosticNotes: SupportDiagnosticNote[];
}

export interface UpdateUserStatusRequest {
  userId: string;
  status: AccountStatus;
  reason: string;
}

export interface AddSupportNoteRequest {
  userId: string;
  note: string;
  actionTaken?: string | null;
}

export interface CurrentUserProfile {
  id: string;
  authUserId: string;
  email: string;
  firstName: string;
  lastName: string;
  isSuperAdmin: boolean;
  isInternalUser?: boolean;
  canSubmitApplication?: boolean;
  permissions?: string[];
}

export interface Role {
  id: string;
  tenantId?: string | null;
  isSystemRole: boolean;
  name: string;
  key: string;
  description?: string | null;
}

export interface CreateRoleCommand {
  tenantId?: string | null;
  isSystemRole: boolean;
  name: string;
  key: string;
  description?: string | null;
}

export interface UpdateRoleCommand {
  id: string;
  tenantId?: string | null;
  isSystemRole: boolean;
  name: string;
  key: string;
  description?: string | null;
}

export interface DuplicateRoleCommand {
  sourceRoleId: string;
  targetTenantId: string;
  name: string;
  key: string;
  description?: string | null;
}

export interface Permission {
  id: string;
  code: string;
  name: string;
  category: string;
  description?: string | null;
}

export interface RegionFeeSchedule {
  applicationFee: number;
  inspectionFee: number;
  permitRenewalFee: number;
  lateSurchargeRatePercent: number;
  maxProcessingFeeCap: number;
  emergencyProcessingFee: number;
}

export interface RegionSettings {
  regionId: string;
  regionCode: string;
  regionName: string;
  regionalDirector: string;
  contactEmail: string;
  contactPhone: string;
  officeAddress: string;
  isActive: boolean;
  fees: RegionFeeSchedule;
}

export interface Fee {
  id: string;
  code: string;
  name: string;
  description?: string | null;
  isActive?: boolean;
  uacsAccountId?: string | null;
  uacsAccountCode?: string | null;
  uacsAccountTitle?: string | null;
}

export type UacsAccountCategory =
  | 'ServiceIncome'
  | 'BusinessIncome'
  | 'NonOperatingIncome'
  | 'TaxTrustLiability';

export type UacsNgcdsBucket = 'OtherFees' | 'Suf' | 'Dst' | 'Uplrf';

export type UacsDailyReportColumn =
  | 'Dst'
  | 'RslLf'
  | 'RocCf'
  | 'Reg'
  | 'SurFines'
  | 'PermitPp'
  | 'ConstCp'
  | 'InspIf'
  | 'AppAf'
  | 'Srf'
  | 'Suf'
  | 'MiscDup';

export interface UacsAccountDto {
  id: string;
  code: string;
  title: string;
  description?: string | null;
  legalBasis?: string | null;
  fundClusterLabel: string;
  accountCategory: string;
  ngcdsBucket: string;
  dailyReportColumn: string;
  soaDisplayCode?: string | null;
  legacyAliasCodes?: string | null;
  mappedToUacsAccountId?: string | null;
  mappedToUacsAccountCode?: string | null;
  mappedToUacsAccountTitle?: string | null;
  effectiveTargetCode: string;
  displayOrder: number;
  isTax: boolean;
  isSystemSeeded: boolean;
  isActive: boolean;
  linkedFeeCount: number;
  supersededAccountCount: number;
  createdAt?: string;
  lastModifiedAt?: string | null;
}

export interface CreateUacsAccountPayload {
  code: string;
  title: string;
  description?: string | null;
  legalBasis?: string | null;
  fundClusterLabel?: string | null;
  accountCategory?: string | null;
  ngcdsBucket?: string | null;
  dailyReportColumn?: string | null;
  soaDisplayCode?: string | null;
  legacyAliasCodes?: string | null;
  mappedToUacsAccountId?: string | null;
  displayOrder?: number;
  isTax?: boolean;
  isActive?: boolean;
}

export interface UpdateUacsAccountPayload extends CreateUacsAccountPayload {}

export interface RemapUacsAccountPayload {
  targetAccountId: string | null;
  migrateLinkedFees: boolean;
  deactivateSource: boolean;
}

export interface RemapUacsAccountResult {
  account: UacsAccountDto;
  migratedFeeCount: number;
}

export interface ServiceFee {
  id: string;
  serviceId: string;
  serviceName?: string | null;
  serviceCode?: string | null;
  feeId: string;
  feeCode?: string | null;
  feeName?: string | null;
  amount: number;
  isActive?: boolean;
  createdAt?: string;
}

export interface Element {
  id: string;
  name: string;
  code: string;
  description?: string | null;
  createdAt?: string;
}

export interface ServiceVariantDetail {
  id: string;
  serviceId: string;
  serviceName?: string | null;
  type?: string | null;
  variantName?: string | null;
  applicationType?: string | null;
}

export type FeeCalculationMode = 'StandardMultiplier' | 'CustomFormula' | 'TieredMatrix' | number;

export interface ServiceVariantFee {
  id: string;
  serviceVariantId: string;
  serviceVariant?: ServiceVariantDetail | null;
  feeId: string;
  feeCode?: string | null;
  feeName?: string | null;
  amount: number;
  calculationMode?: FeeCalculationMode;
  calculationFormula?: string | null;
  multiplyByValidityYears?: boolean;
  multiplyByUnits?: boolean;
  multiplyByChannels?: boolean;
  multiplyByPages?: boolean;
  applyLateRenewalSurcharge?: boolean;
  includeDst?: boolean;
  dstAmount?: number;
  createdAt?: string;
}

export interface ServiceVariantElementFee {
  id: string;
  serviceVariantId: string;
  serviceVariant?: ServiceVariantDetail | null;
  elementId: string;
  elementCode?: string | null;
  elementName?: string | null;
  feeId: string;
  feeCode?: string | null;
  feeName?: string | null;
  amount: number;
  calculationMode?: FeeCalculationMode;
  calculationFormula?: string | null;
  multiplyByValidityYears?: boolean;
  multiplyByUnits?: boolean;
  multiplyByChannels?: boolean;
  multiplyByPages?: boolean;
  applyLateRenewalSurcharge?: boolean;
  includeDst?: boolean;
  dstAmount?: number;
  createdAt?: string;
}

export interface ServiceFeeGroup {
  serviceId: string;
  serviceName?: string | null;
  serviceCode?: string | null;
  totalAmount: number;
  fees: ServiceFee[];
}

export interface ServiceVariantFeeGroup {
  serviceVariantId: string;
  serviceId?: string | null;
  serviceName?: string | null;
  variantType?: string | null;
  variantName?: string | null;
  applicationType?: string | null;
  totalBaseAmount: number;
  fees: ServiceVariantFee[];
  statutoryFormula?: string | null;
  applyLateRenewalSurcharge?: boolean | null;
  conditionalRuleCount?: number;
}

export interface ServiceVariantComputationRuleDto {
  id: string;
  serviceVariantId: string;
  formId?: string | null;
  ruleName: string;
  description?: string | null;
  priority: number;
  ruleMode: string;
  conditionsJson: string;
  formulaExpression: string;
  feeRatesJson: string;
  applyLateRenewalSurcharge: boolean;
  applySpectrumUserFee: boolean;
  isActive: boolean;
  isSystemSeeded: boolean;
  createdAt: string;
  lastModifiedAt?: string | null;
}

export interface ConnectedFieldOptionDto {
  id?: string | null;
  label: string;
  value: string;
}

export interface ConnectedRepeaterColumnDto {
  key: string;
  label: string;
  type: string;
  options: ConnectedFieldOptionDto[];
}

export interface ConnectedFormFieldSummaryDto {
  fieldId: string;
  fieldKey?: string | null;
  label: string;
  fieldType: string;
  sectionTitle: string;
  options: string[];
  optionItems?: ConnectedFieldOptionDto[] | null;
  repeaterColumns?: ConnectedRepeaterColumnDto[] | null;
}

export interface VariantElementOptionDto {
  id: string;
  code: string;
  name: string;
}

export interface FormRuleSyncIssueDto {
  severity: 'Error' | 'Warning' | 'Info' | string;
  code: 'MissingField' | 'MissingOption' | 'OutdatedFormVersion' | 'UnmappedOption' | string;
  ruleId?: string | null;
  ruleName?: string | null;
  fieldId?: string | null;
  fieldKey?: string | null;
  fieldLabel?: string | null;
  columnKey?: string | null;
  referencedValue?: string | null;
  message: string;
}

export interface FormRuleSyncStatusDto {
  status: 'InSync' | 'AutoSynced' | 'Warning' | 'Error' | string;
  connectedFormId?: string | null;
  connectedFormName?: string | null;
  connectedFormVersion?: string | null;
  formUpdatedAt?: string | null;
  relinkedRulesCount: number;
  cascadedOptionRenamesCount: number;
  issues: FormRuleSyncIssueDto[];
}

export interface VariantComputationRulesResponseDto {
  serviceVariantId: string;
  serviceId?: string | null;
  serviceName?: string | null;
  variantName?: string | null;
  applicationType?: string | null;
  connectedFormId?: string | null;
  connectedFormName?: string | null;
  connectedFormVersion?: string | null;
  connectedFormFields: ConnectedFormFieldSummaryDto[];
  rules: ServiceVariantComputationRuleDto[];
  connectedFormSchema?: FormDto | null;
  variantElements?: VariantElementOptionDto[] | null;
  syncStatus?: FormRuleSyncStatusDto | null;
  rulesTotalCount?: number;
  rulesPageNumber?: number;
  rulesPageSize?: number;
  rulesTotalPages?: number;
}

export interface FormFieldFeeRuleLinkDto {
  fieldId?: string | null;
  fieldKey?: string | null;
  signalKey?: string | null;
  ruleId: string;
  ruleName: string;
  serviceVariantId: string;
  variantName?: string | null;
  referencedValues: string[];
  columnKey?: string | null;
}

export interface ComputationRuleVariantGroupDto {
  serviceVariantId: string;
  serviceId?: string | null;
  serviceName?: string | null;
  serviceCode?: string | null;
  variantName: string;
  applicationType: string;
  activeRuleCount: number;
  primaryFormula?: string | null;
  hasLateRenewalSurcharge: boolean;
  hasSpectrumUserFee: boolean;
}

export interface UpsertComputationRulePayload {
  formId?: string | null;
  ruleName: string;
  description?: string | null;
  priority: number;
  ruleMode: 'Primary' | 'Addon';
  conditionsJson: string;
  formulaExpression: string;
  feeRatesJson: string;
  applyLateRenewalSurcharge: boolean;
  applySpectrumUserFee: boolean;
  isActive: boolean;
}

export interface SimulateVariantComputationPayload {
  element?: string | null;
  stationClassCode?: string | null;
  powerWatts?: number | null;
  powerTier?: string | null;
  operationMode?: string | null;
  transmissionMode?: string | null;
  amateurClass?: string | null;
  modificationScope?: string | null;
  validityYears?: number | null;
  noOfUnits?: number | null;
  noOfChannels?: number | null;
  noOfCopies?: number | null;
  bandwidthKHz?: number | null;
  spectrumAreaTier?: string | null;
  frequencyBand?: string | null;
  overrideAnnualSufRate?: number | null;
  expirationDate?: string | null;
  includeAmateurRocCoCollection?: boolean;
  fieldValuesById?: Record<string, string>;
  fieldValuesByKey?: Record<string, string>;
  applicantType?: 'individual' | 'company' | null;
  includeModification?: boolean;
  includeDuplicate?: boolean;
}

export interface SimulatedFeeLineItemDto {
  particular: string;
  itemCode: string;
  description?: string | null;
  validityYears: number;
  noOfUnits: number;
  feeRate: number;
  amount: number;
  isSurcharge?: boolean;
  isTax?: boolean;
  calculationNote?: string | null;
  particularColumnIndex?: number;
  particularGroupHeader?: string | null;
}

export interface SimulatedFeeCalculationResultDto {
  activity: string;
  applicationType: string;
  element?: string | null;
  formulaApplied: string;
  subTotal: number;
  surchargeAmount: number;
  taxAmount: number;
  totalAmount: number;
  lineItems: SimulatedFeeLineItemDto[];
  extractedParameters?: Record<string, string> | null;
  advisories?: string[] | null;
  combinationSummary?: string | null;
  matchedRuleName?: string | null;
  matchedRuleId?: string | null;
  ignoredHiddenFieldLabels?: string[] | null;
  multiParticularCount?: number;
  totalSoaSheets?: number;
}

export interface ServiceVariantElementFeeGroup {
  serviceVariantId: string;
  serviceId?: string | null;
  serviceName?: string | null;
  variantType?: string | null;
  variantName?: string | null;
  applicationType?: string | null;
  totalBaseAmount: number;
  elementFees: ServiceVariantElementFee[];
  statutoryFormula?: string | null;
  applyLateRenewalSurcharge?: boolean | null;
}

export interface ServiceVariantFormula {
  id: string;
  serviceVariantId: string;
  formulaExpression: string;
  description?: string | null;
  applyLateRenewalSurcharge: boolean;
  isActive: boolean;
}

export interface ServiceVariantElementFormula {
  id: string;
  serviceVariantId: string;
  elementId: string;
  elementCode?: string | null;
  elementName?: string | null;
  formulaExpression: string;
  description?: string | null;
  applyLateRenewalSurcharge: boolean;
  isActive: boolean;
}

export interface ServiceNote {
  id: string;
  title?: string | null;
  notes: string;
  isDefault?: boolean;
  tenantId?: string | null;
  tenantName?: string | null;
  serviceId: string;
  serviceVariantId?: string | null;
  serviceName?: string | null;
  serviceVariantName?: string | null;
  createdAt?: string;
  createdBy?: string | null;
  lastModifiedAt?: string | null;
  lastModifiedBy?: string | null;
}

export type Note = ServiceNote;

export interface SoaNote {
  id: string;
  tenantId?: string | null;
  tenantName?: string | null;
  serviceId?: string | null;
  serviceName?: string | null;
  code?: string | null;
  title?: string | null;
  notes: string;
  createdAt?: string;
  createdBy?: string | null;
  lastModifiedAt?: string | null;
  lastModifiedBy?: string | null;
}

export interface Requirement {
  id: string;
  name: string;
  description?: string | null;
}

export interface ServiceVariant {
  id: string;
  serviceId: string;
  serviceName?: string | null;
  type: string;
  description?: string | null;
}

export interface ServiceVariantRequirement {
  id: string;
  requirementId: string;
  requirement?: Requirement;
  serviceVariantId: string;
  serviceVariantType?: string;
  serviceName?: string;
  serviceCode?: string;
  isRequired: boolean;
}

export interface ApplicationRequirementDto {
  id: string;
  applicantId: string;
  applicationServiceId?: string | null;
  requirementId: string;
  requirementName?: string | null;
  serviceVariantRequirementId?: string | null;
  storedFileId?: string | null;
  fileName?: string | null;
  contentType?: string | null;
  fileSizeBytes?: number | null;
  url: string;
  isApproved: boolean;
}

export interface ApplicantRequirementAttachmentDto {
  submittedRequirementId: string;
  storedFileId?: string | null;
  fileName?: string | null;
  contentType?: string | null;
  fileSizeBytes?: number | null;
  url?: string | null;
  isApproved: boolean;
  uploadedAt?: string | null;
}

export interface ApplicantRequirementItemDto {
  requirementId: string;
  serviceVariantRequirementId?: string | null;
  requirementName: string;
  description?: string | null;
  isRequired: boolean;
  submittedRequirementId?: string | null;
  storedFileId?: string | null;
  fileName?: string | null;
  contentType?: string | null;
  fileSizeBytes?: number | null;
  url?: string | null;
  isApproved: boolean;
  uploadedAt?: string | null;
  attachments?: ApplicantRequirementAttachmentDto[];
}

export interface StoredFileDto {
  id: string;
  fileName: string;
  contentType: string;
  fileSizeBytes: number;
  category: string;
  tenantId: string;
  uploadedByUserId: string;
  createdAt: string;
}

export type FeedbackContextType = 'General' | 'PreRelease';

export type NtcCsmClientType = 'Citizen' | 'Business' | 'Government';
export type NtcCsmSex = 'Male' | 'Female' | 'PreferNotToSay' | '';
export type NtcCsmLikertValue = 1 | 2 | 3 | 4 | 5 | 'NA';

export interface NtcCsmSurveyRatings {
  clientType: NtcCsmClientType;
  sex?: NtcCsmSex;
  age?: string;
  regionOfResidence?: string;
  cc1: 1 | 2 | 3 | 4;
  cc2: 1 | 2 | 3 | 4 | 5;
  cc3: 1 | 2 | 3 | 4;
  sqd0: 1 | 2 | 3 | 4 | 5;
  sqd1: NtcCsmLikertValue;
  sqd2: NtcCsmLikertValue;
  sqd3: NtcCsmLikertValue;
  sqd4: NtcCsmLikertValue;
  sqd5: NtcCsmLikertValue;
  sqd6: NtcCsmLikertValue;
  sqd7: NtcCsmLikertValue;
  sqd8: NtcCsmLikertValue;
  channel?: 'Online' | 'WalkIn';
}

export interface FeedbackDto {
  id: string;
  tenantId?: string | null;
  tenantName?: string | null;
  tenantCode?: string | null;
  applicationId?: string | null;
  feedbackContext?: string;
  referenceNumber?: string | null;
  serviceName?: string | null;
  senderName: string;
  senderEmail: string;
  subject: string;
  message: string;
  rating: number;
  surveyRatingsJson?: string | null;
  status: string;
  isAnonymous?: boolean;
  createdAt: string;
}

export interface SubmitFeedbackPayload {
  tenantId?: string | null;
  applicationId?: string | null;
  feedbackContext?: FeedbackContextType;
  referenceNumber?: string | null;
  serviceName?: string | null;
  senderName: string;
  senderEmail: string;
  subject: string;
  message: string;
  rating: number;
  surveyRatingsJson?: string | null;
  isAnonymous: boolean;
}

export interface ApplicationFeedbackStatusDto {
  applicationId: string;
  tenantId?: string | null;
  referenceNumber?: string | null;
  serviceName?: string | null;
  requireFeedbackBeforeRelease: boolean;
  hasSubmittedFeedback: boolean;
  feedbackId?: string | null;
  rating?: number | null;
  submittedAt?: string | null;
}

export interface PublicFieldOfficeDto {
  id: string;
  name: string;
  code: string;
  category: string;
  address: string;
  contactPhone: string;
  contactEmail: string;
  officeHead: string;
  allowPermitIssuance: boolean;
  allowComplaintReception: boolean;
  allowSpectrumInspection: boolean;
}

export interface PublicRegionalOfficeDto {
  id: string;
  name: string;
  code: string;
  description?: string | null;
  regionId: string;
  regionName: string;
  regionCode: string;
  primaryAddress: string;
  primaryPhone: string;
  primaryEmail: string;
  fieldOffices: PublicFieldOfficeDto[];
}

export type AnnouncementScope = 'SystemWide' | 'Regional';
export type AnnouncementAudience = 'All' | 'Staff' | 'Clients';
export type AnnouncementType = 'Info' | 'Reminder' | 'Warning' | 'Maintenance' | 'Emergency';

export interface SystemAnnouncementDto {
  id: string;
  title: string;
  message: string;
  type: AnnouncementType | string;
  isActive: boolean;
  startDate?: string | null;
  endDate?: string | null;
  targetAudience: AnnouncementAudience | string;
  scope: AnnouncementScope | string;
  tenantId?: string | null;
  tenantName?: string | null;
  tenantCode?: string | null;
  createdBy?: string | null;
  createdBySystemAdmin?: boolean;
  canManage?: boolean;
  createdAt: string;
}

export interface AuditLogDto {
  id: string;
  event: string;
  action: string;
  entityName: string;
  entityId: string;
  actor: string;
  userId?: string;
  resource: string;
  ipAddress: string;
  status: 'Success' | 'Warning' | 'Error';
  type: 'Workflow' | 'Auth' | 'Data' | 'System' | 'Security' | 'User';
  changes: string;
  keyValues?: string | null;
  oldValues?: string | null;
  newValues?: string | null;
  timestamp: string;
}

export interface ActivityLogDto {
  id: string;
  activityType: string;
  description: string;
  userId: string;
  ipAddress: string;
  timestamp: string;
}

// ─── Application Domain DTOs ───────────────────────────────────────────────

export type ApplicationStatusDto =
  | 'Draft'
  | 'Submitted'
  | 'Evaluating'
  | 'Returned'
  | 'ReturnedForEvaluation'
  | 'ReturnedForOp'
  | 'Approved'
  | 'Completed'
  | 'ForAccountant'
  | 'PendingPayment'
  | 'ForIssuance';

export type SoaStatusDto = 'Pending' | 'ForOrderOfPayment' | 'Approved' | 'Returned';
export type OpStatusDto = 'Billed' | 'Processing' | 'Returned' | 'Paid';
export type IssuedToTypeDto = 'Individual' | 'Company' | 'AccountOwner';
export type PaymentMethodDto = 'Cash' | 'Check' | 'Online';

export interface SoaLineItemDto {
  id: string;
  particular: string;
  itemCode: string;
  description?: string;
  periodOfCoverageStart?: string;
  periodOfCoverageEnd?: string;
  validityYears: number;
  noOfUnits: number;
  feeRate: number;
  amount: number;
  particularColumnIndex?: number;
  particularGroupHeader?: string;
  percentage?: number;
}

export interface SoaHistoryDto {
  id: string;
  action: string;
  fromStatus?: SoaStatusDto;
  toStatus: SoaStatusDto;
  staffName: string;
  staffRole: string;
  remarks?: string;
  soaNoteId?: string;
  timestamp: string;
}

export interface StatementOfAccountDto {
  id: string;
  applicationId: string;
  applicantId?: string;
  soaNumber: string;
  status: SoaStatusDto;
  issuedToType: IssuedToTypeDto;
  issuedToName: string;
  issuedToAddress?: string;
  totalAmount: number;
  dueDate: string;
  createdAt?: string;
  preparedByUserId?: string;
  approvedByUserId?: string;
  approvedAt?: string;
  remarks?: string;
  soaNoteId?: string;
  soaNoteText?: string;
  orNumbers?: string[];
  preparedByName?: string;
  preparedByTitle?: string;
  approvedByName?: string;
  approvedByTitle?: string;
  lineItems: SoaLineItemDto[];
  histories: SoaHistoryDto[];
}

export interface OpHistoryDto {
  id: string;
  action: string;
  fromStatus?: OpStatusDto;
  toStatus: OpStatusDto;
  staffName: string;
  staffRole: string;
  officialReceiptNumber?: string;
  remarks?: string;
  timestamp: string;
}

export interface OrderOfPaymentDto {
  id: string;
  applicationId: string;
  statementOfAccountId: string;
  opNumber: string;
  status: OpStatusDto;
  amountDue: number;
  amountReceived: number;
  paymentMethod?: PaymentMethodDto;
  officialReceiptNumber?: string;
  orNumbers?: string[];
  checkNumber?: string;
  checkName?: string;
  checkBank?: string;
  checkDate?: string;
  verifiedByCashierId?: string;
  paidAt?: string;
  remarks?: string;
  histories: OpHistoryDto[];
}

export interface ApplicationHistoryDto {
  id: string;
  action: string;
  fromStatus?: ApplicationStatusDto;
  toStatus: ApplicationStatusDto;
  performedByUserId?: string | null;
  staffName: string;
  staffRole: string;
  remarks?: string;
  isInternalOnly?: boolean;
  targetStage?: string | null;
  timestamp: string;
}

export interface OfficerHandoffRemarkDto {
  historyId: string;
  action: string;
  fromStatus?: string | null;
  toStatus: string;
  staffName: string;
  staffRole: string;
  remarks: string;
  targetStage?: string | null;
  timestamp: string;
  isReturn: boolean;
}

export interface CorrectionAuditTrailDto {
  id: string;
  category: string;
  fieldName: string;
  oldValue: string;
  newValue: string;
  correctedByStaff: string;
  correctedAt: string;
}

export interface FormSubmissionSummaryDto {
  id: string;
  formId: string;
  applicantId: string;
  applicationServiceId?: string;
  createdAt?: string;
}

export interface CombinationRequirementItemDto {
  id: string;
  requirementId: string;
  serviceVariantRequirementId?: string | null;
  serviceVariantId?: string | null;
  serviceVariantType?: string | null;
  sourceAction: string;
  isRequired: boolean;
  substitutedByAffidavitOfLoss: boolean;
  substitutionNote?: string | null;
  requirement: Requirement;
}

export interface CombinationRequirementsResultDto {
  serviceId: string;
  primaryVariantId: string;
  secondaryVariantId?: string | null;
  includeModification: boolean;
  includeDuplicate: boolean;
  combinationLabel?: string | null;
  artaProcessingTier: string;
  requirements: CombinationRequirementItemDto[];
}

export interface ApplicationServiceDto {
  id: string;
  applicantId?: string;
  serviceId: string;
  serviceName?: string;
  serviceCategory?: string;
  serviceVariantId?: string;
  serviceVariantName?: string;
  secondaryServiceVariantId?: string | null;
  secondaryServiceVariantName?: string | null;
  includeModification?: boolean;
  includeDuplicate?: boolean;
  combinationLabel?: string | null;
  artaProcessingTier?: string | null;
  applicationType?: string;
  element?: string;
  elements?: string;
  submissionId?: string;
}

export interface FormFieldValueDto {
  fieldId: string;
  fieldLabel: string;
  value?: string;
}

export interface CompanyDetailDto {
  id: string;
  barangayId?: string;
  barangayName?: string;
  cityMunicipalityName?: string;
  provinceName?: string;
  regionName?: string;
  address: string;
  name: string;
  registrationNumber: string;
  contactNumber: string;
  email?: string;
  entityType?: string;
}

export interface ApplicantDetailDto {
  id: string;
  barangayId?: string;
  barangay?: string;
  barangayName?: string;
  city?: string;
  cityMunicipalityName?: string;
  province?: string;
  provinceName?: string;
  region?: string;
  regionName?: string;
  address: string;
  firstName: string;
  middleName?: string;
  lastName: string;
  suffix?: string;
  nationality: string;
  sex: string;
  civilStatus?: string;
  height?: number;
  weight?: number;
  birthDate?: string;
  contactNumber: string;
  email?: string;
  emailAddress?: string;
  zipCode?: string;
  schoolAttended?: string;
  courseTaken?: string;
  yearGraduated?: string;
  eSignature?: string;
  company?: CompanyDetailDto;
}

export interface ApplicantDto {
  id: string;
  tenantId: string;
  userId?: string;
  isGuest: boolean;
  applicantType: string;
  applicationType?: string;
  status?: string;
  evaluationRemarks?: string;
  serviceId?: string;
  serviceVariantId?: string;
  serviceVariantName?: string;
  secondaryServiceVariantId?: string | null;
  secondaryServiceVariantName?: string | null;
  includeModification?: boolean;
  includeDuplicate?: boolean;
  combinationLabel?: string | null;
  artaProcessingTier?: string | null;
  element?: string;
  elements?: string;
  submissionId?: string;
  details?: ApplicantDetailDto;
  company?: CompanyDetailDto;
  formFieldValues?: FormFieldValueDto[];
  documents?: unknown[];
}

export interface FilingUserDto {
  id: string;
  name: string;
  email: string;
  accountType: string;
  company?: CompanyDetailDto;
}

export interface ApplicationDto {
  id: string;
  tenantId: string;
  scheduleId?: string;
  scheduleVenue?: string;
  scheduleStartDate?: string;
  scheduleEndDate?: string;
  scheduleStartTime?: string;
  scheduleEndTime?: string;
  regionId?: string;
  userId?: string;
  office?: string;
  applicationNumber?: string;
  referenceNumber?: string;
  remarks?: string;
  serviceNoteId?: string | null;
  serviceNotes?: string | null;
  defaultServiceNotes?: string | null;
  isServiceNotesLocked?: boolean;
  latestOfficerHandoff?: OfficerHandoffRemarkDto | null;
  status: ApplicationStatusDto;
  queueTab?: string;
  submissionMode: string;
  dataEntryMethod?: string;
  isGuest: boolean;
  isPinned?: boolean;
  isArchived?: boolean;
  intent?: 'Regular' | 'AssessmentOnly' | number | string;
  assessedAt?: string;
  convertedToRegularAt?: string;
  assessmentVersion?: number;
  assessmentRemarks?: string;
  createdAt: string;
  lastModifiedAt?: string;
  updatedAt?: string;
  serviceId?: string;
  serviceName?: string;
  serviceCategory?: string;
  serviceCategoryName?: string;
  serviceCategoryCode?: string;
  serviceVariantId?: string;
  serviceVariantName?: string;
  serviceVariantType?: string;
  secondaryServiceVariantId?: string | null;
  secondaryServiceVariantName?: string | null;
  includeModification?: boolean;
  includeDuplicate?: boolean;
  combinationLabel?: string | null;
  artaProcessingTier?: string | null;
  element?: string;
  elements?: string;
  officialReceiptNumber?: string;
  orNumbers?: string[];
  soaNumber?: string;
  opNumber?: string;
  amountPaid?: number;
  paidAt?: string;
  filingUser?: FilingUserDto;
  services?: ApplicationServiceDto[];
  applicants: ApplicantDto[];
  requirements?: ApplicationRequirementDto[];
  formSubmissions?: FormSubmissionSummaryDto[];
  statementsOfAccount: StatementOfAccountDto[];
  ordersOfPayment: OrderOfPaymentDto[];
  histories: ApplicationHistoryDto[];
  correctionAuditTrails: CorrectionAuditTrailDto[];
  issuanceApprovalStage?: IssuanceApprovalStage;
  issuanceEndorsedToUserId?: string;
  issuanceEndorsedToName?: string;
  issuanceEndorsedToRole?: string;
  issuancePreparedByName?: string;
  issuanceChiefApprovedByName?: string;
  issuanceChiefApprovedAt?: string;
  issuanceRdApprovedByName?: string;
  issuanceRdApprovedAt?: string;
  issuanceReturnRemarks?: string;
  issuedDocumentDetails?: IssuedDocumentDetailDto[];
  evaluatingOfficer?: string;
  evaluatingOfficerId?: string;
  issuingOfficer?: string;
  issuingOfficerId?: string;
  accountingOfficer?: string;
  accountingOfficerId?: string;
  cashierOfficer?: string;
  cashierOfficerId?: string;
  assignedOfficerName?: string;
  assignedOfficerRole?: string;
  renewedFromApplicationId?: string;
  priorLicenseSummary?: PriorLicenseSummaryDto;
  hasActiveRenewal?: boolean;
  activeRenewalApplicationId?: string;
  activeRenewalReferenceNumber?: string;
  modificationVariantId?: string | null;
  canApplyForModification?: boolean;
}

export type IssuanceApprovalStage =
  | 'Draft'
  | 'PendingChiefApproval'
  | 'PendingRdApproval'
  | 'ApprovedForRelease'
  | 'Released';

export type IssuanceTransitionAction =
  | 'EndorseToChief'
  | 'EndorseToRd'
  | 'ApproveForRelease'
  | 'ReturnForRevision';

export interface PriorLicenseSummaryDto {
  applicationId: string;
  referenceNumber?: string;
  issuingRegionName?: string;
  licenseNumber?: string;
  documentType?: string;
  serviceName?: string;
  callSign?: string;
  issueDate?: string;
  expiryDate?: string;
  status?: string;
}

export interface IssuedDocumentDetailDto {
  id: string;
  applicationId: string;
  applicantId?: string;
  documentType: string;
  formNumber: string;
  licenseNumber?: string;
  callSign?: string;
  stationClass?: string;
  frequencyBand?: string;
  issueDate: string;
  expiryDate?: string;
  originalEvaluatorUserId?: string;
  originalEvaluatorName?: string;
  issuedByUserId?: string;
  issuedByStaffName: string;
  isAlternateIssuer: boolean;
  officialReceiptNumber?: string;
  qrVerificationCode?: string;
  documentFileUrl?: string;
  serviceNoteId?: string | null;
  serviceNotes?: string | null;
  isServiceNotesLocked?: boolean;
  remarks?: string;
  approvalStage?: IssuanceApprovalStage;
  preparedByUserId?: string;
  preparedByStaffName?: string;
  preparedAt?: string;
  endorsedToUserId?: string;
  endorsedToName?: string;
  endorsedToRole?: string;
  chiefApprovedByUserId?: string;
  chiefApprovedByName?: string;
  chiefApprovedAt?: string;
  rdApprovedByUserId?: string;
  rdApprovedByName?: string;
  rdApprovedAt?: string;
  issuanceReturnRemarks?: string;
}

export interface IssueApplicationRequest {
  applicantId?: string;
  documentType?: string;
  formNumber: string;
  licenseNumber?: string;
  callSign?: string;
  stationClass?: string;
  frequencyBand?: string;
  issueDate: string;
  expiryDate?: string;
  serviceNoteId?: string | null;
  serviceNotes?: string | null;
  handoffRemarks?: string;
  remarks?: string;
}

export interface UpdateApplicationServiceNotesRequest {
  serviceNotes: string;
  serviceNoteId?: string | null;
  issuedDocumentDetailId?: string | null;
  isAmendment?: boolean;
  amendmentReason?: string;
  staffName?: string;
  staffRole?: string;
}

export interface UpdateApplicationServiceNotesResult {
  applicationId: string;
  serviceNoteId?: string | null;
  serviceNotes: string;
  isServiceNotesLocked: boolean;
  wasAmended: boolean;
}

export interface SaveIssuanceDraftRequest extends IssueApplicationRequest {
  endorseToChief?: boolean;
  targetUserId?: string;
  targetOfficerName?: string;
  endorsementRemarks?: string;
}

export interface TransitionIssuanceApprovalRequest {
  action: IssuanceTransitionAction;
  targetUserId?: string;
  targetOfficerName?: string;
  returnTarget?: 'Evaluator' | 'Chief';
  remarks?: string;
}

export interface GeneratedDocumentNumbersDto {
  recommendedFormNumber: string;
  recommendedLicenseNumber?: string;
  serviceCategory?: string;
  officePrefix?: string;
  sequenceNumber: number;
  officialReceiptNumber?: string;
  originalEvaluatorName?: string;
  isPaid: boolean;
  isRenewal?: boolean;
  previousExpiryDate?: string;
  recommendedExpiryDate?: string;
  previousLicenseNumber?: string;
  canonicalDocumentType?: string;
  primaryNumberLabel?: string;
  requiresSecondaryNumber?: boolean;
  secondaryNumberLabel?: string;
  requiresExpiryDate?: boolean;
  supportsCallSign?: boolean;
  supportsStationClass?: boolean;
  supportsFrequencyBand?: boolean;
  isExamAdmission?: boolean;
}

export interface ApplicantSummaryDto {
  id: string;
  applicantType: string;
  applicationType?: string;
  status?: string;
  evaluationRemarks?: string;
  serviceId?: string;
  serviceVariantId?: string;
  serviceVariantName?: string;
  secondaryServiceVariantId?: string | null;
  secondaryServiceVariantName?: string | null;
  includeModification?: boolean;
  includeDuplicate?: boolean;
  combinationLabel?: string | null;
  element?: string;
  elements?: string;
  submissionId?: string;
  name: string;
  company?: CompanyDetailDto;
  details?: ApplicantDetailDto;
  formFieldValues?: FormFieldValueDto[];
  documents?: unknown[];
}

export interface ApplicationSummaryDto {
  id: string;
  tenantId?: string;
  office?: string;
  applicationNumber?: string;
  referenceNumber?: string;
  status: ApplicationStatusDto;
  queueTab?: string;
  submissionMode: string;
  remarks?: string;
  isGuest?: boolean;
  isPinned?: boolean;
  isArchived?: boolean;
  intent?: 'Regular' | 'AssessmentOnly' | number | string;
  assessedAt?: string;
  convertedToRegularAt?: string;
  assessmentVersion?: number;
  assessmentRemarks?: string;
  createdAt: string;
  lastModifiedAt?: string;
  updatedAt?: string;
  serviceId?: string;
  serviceName?: string;
  serviceCategory?: string;
  serviceVariantId?: string;
  serviceVariantName?: string;
  serviceVariantType?: string;
  secondaryServiceVariantId?: string | null;
  secondaryServiceVariantName?: string | null;
  includeModification?: boolean;
  includeDuplicate?: boolean;
  combinationLabel?: string | null;
  artaProcessingTier?: string | null;
  element?: string;
  elements?: string;
  officialReceiptNumber?: string;
  orNumbers?: string[];
  soaNumber?: string;
  opNumber?: string;
  opStatus?: string;
  orderOfPaymentId?: string;
  payorName?: string;
  amountPaid?: number;
  paidAt?: string;
  totalAmountDue?: number;
  filingUser?: FilingUserDto;
  services: ApplicationServiceDto[];
  applicants: ApplicantSummaryDto[];
  statementsOfAccount?: StatementOfAccountDto[];
  ordersOfPayment?: OrderOfPaymentDto[];
  histories?: ApplicationHistoryDto[];
  correctionAuditTrails?: CorrectionAuditTrailDto[];
  issuanceApprovalStage?: IssuanceApprovalStage;
  issuanceEndorsedToUserId?: string;
  issuanceEndorsedToName?: string;
  issuanceEndorsedToRole?: string;
  issuedDocumentDetails?: IssuedDocumentDetailDto[];
  evaluatingOfficer?: string;
  evaluatingOfficerId?: string;
  issuingOfficer?: string;
  issuingOfficerId?: string;
  accountingOfficer?: string;
  accountingOfficerId?: string;
  cashierOfficer?: string;
  cashierOfficerId?: string;
  assignedOfficerName?: string;
  assignedOfficerRole?: string;
  renewedFromApplicationId?: string;
  priorLicenseSummary?: PriorLicenseSummaryDto;
  hasActiveRenewal?: boolean;
  activeRenewalApplicationId?: string;
  activeRenewalReferenceNumber?: string;
  modificationVariantId?: string | null;
  canApplyForModification?: boolean;
}

// ─── Paged Applications & Statistics ────────────────────

export interface ApplicationStatisticsDto {
  totalCount: number;
  singleCount: number;
  bulkCount: number;
  evaluatingCount: number;
  approvedCount: number;
  paymentRequiredCount: number;
  completedCount: number;
  returnedCount: number;
  readyDocumentsCount: number;
}

export interface PagedApplicationListDto {
  items: ApplicationSummaryDto[];
  pageNumber: number;
  pageSize: number;
  totalCount: number;
  totalPages: number;
  hasPreviousPage: boolean;
  hasNextPage: boolean;
  statistics?: ApplicationStatisticsDto;
}

export interface ApplicationActivityDto {
  id: string;
  referenceNumber: string;
  applicationNumber?: string;
  applicantName: string;
  applicantType: string;
  submissionMode: string;
  applicantCount?: number;
  serviceName: string;
  serviceCategory?: string;
  serviceVariantName?: string;
  secondaryServiceVariantId?: string | null;
  secondaryServiceVariantName?: string | null;
  includeModification?: boolean;
  includeDuplicate?: boolean;
  combinationLabel?: string | null;
  artaProcessingTier?: string | null;
  element?: string;
  status: string;
  queueTab?: string;
  fieldOffice?: string;
  officerInCharge?: string;
  assignedTo?: string;
  evaluatingOfficer?: string;
  evaluatingOfficerId?: string;
  accountingOfficer?: string;
  accountingOfficerId?: string;
  cashierOfficer?: string;
  cashierOfficerId?: string;
  issuingOfficer?: string;
  issuingOfficerId?: string;
  endorsedTo?: string;
  submittedAt: string;
  createdAt?: string;
  updatedAt?: string;
  isPinned: boolean;
  isArchived: boolean;
  officialReceiptNumber?: string;
  issuanceApprovalStage?: IssuanceApprovalStage;
  issuanceEndorsedToName?: string;
  issuanceEndorsedToRole?: string;
}

export interface PagedApplicationActivitiesDto {
  items: ApplicationActivityDto[];
  pageNumber: number;
  pageSize: number;
  totalCount: number;
  totalPages: number;
  hasPreviousPage: boolean;
  hasNextPage: boolean;
}

export interface UpdateApplicationStatusRequest {
  status: string;
  remarks?: string;
  action?: string;
  staffName?: string;
  staffRole?: string;
}

export interface CreateSoaLineItemRequest {
  particular: string;
  itemCode: string;
  description?: string;
  periodOfCoverageStart?: string;
  periodOfCoverageEnd?: string;
  validityYears: number;
  noOfUnits: number;
  feeRate: number;
  amount: number;
  particularColumnIndex?: number;
  particularGroupHeader?: string;
  percentage?: number;
}

export interface CalculatedFeeLineItemDto {
  particular: string;
  itemCode: string;
  description?: string | null;
  validityYears: number;
  noOfUnits: number;
  feeRate: number;
  amount: number;
  isSurcharge?: boolean;
  isTax?: boolean;
  calculationNote?: string | null;
  particularColumnIndex?: number;
  particularGroupHeader?: string | null;
  percentage?: number | null;
}

export interface FeeCalculationResultDto {
  activity: string;
  applicationType: string;
  element?: string | null;
  formulaApplied: string;
  subTotal: number;
  surchargeAmount: number;
  taxAmount: number;
  totalAmount: number;
  lineItems: CalculatedFeeLineItemDto[];
  category?: string | null;
  serviceId?: string | null;
  serviceCode?: string | null;
  serviceName?: string | null;
  serviceVariantId?: string | null;
  serviceVariantName?: string | null;
  statutoryBasis?: string | null;
  extractedParameters?: Record<string, string> | null;
  advisories?: string[] | null;
  combinationSummary?: string | null;
}

export interface CreateSoaRequest {
  applicantId?: string | null;
  issuedToType?: IssuedToTypeDto | null;
  issuedToName?: string | null;
  issuedToAddress?: string | null;
  dueDate?: string | null;
  lineItems?: CreateSoaLineItemRequest[] | null;
  validityYears?: number | null;
  noOfUnits?: number | null;
  expirationDate?: string | null;
  additionalServicesCount?: number | null;
  noOfCopies?: number | null;
  remarks?: string | null;
  soaNoteId?: string | null;
  soaNumber?: string | null;
  noOfChannels?: number | null;
  bandwidthKHz?: number | null;
  spectrumAreaTier?: string | null;
  frequencyBand?: string | null;
  overrideAnnualSufRate?: number | null;
  includeAmateurRocCoCollection?: boolean | null;
  paymentStage?: string | null;
  chargeDstPerDocument?: boolean | null;
}

export interface VerifyPaymentRequest {
  officialReceiptNumber: string;
  amountReceived: number;
  remarks?: string;
}

export interface SubmitPaymentRequest {
  orderOfPaymentId?: string | null;
  paymentMethod: PaymentMethodDto;
  referenceNumber?: string | null;
  payorName?: string | null;
  amountPaid?: number | null;
  remarks?: string | null;
  proofOfPaymentFileId?: string | null;
  checkNumber?: string | null;
  checkBank?: string | null;
  checkDate?: string | null;
}

export type ReturnTargetDto = 'Accountant' | 'Evaluator' | 'Supervisor';

export interface ReturnOpRequest {
  remarks: string;
  returnTo: ReturnTargetDto;
}

// ─── Form Builder Schema Types ──────────────────────────

export interface FormFieldDto {
  fieldId: string;
  fieldKey?: string;
  label: string;
  type: string;
  isRequired: boolean;
  orderIndex: number;
  validationRules?: string | null;
  visibilityCondition?: string | null;
  options?: ConnectedFieldOptionDto[] | null;
}

export interface FormSectionDto {
  key: string;
  title: string;
  required: boolean;
  orderIndex: number;
  visibilityCondition?: string | null;
  metadataJson?: string | null;
  fields: FormFieldDto[];
}

export interface FormDto {
  formId: string;
  key?: string | null;
  name?: string | null;
  serviceId: string;
  serviceVariantId?: string | null;
  version: string;
  sections: FormSectionDto[];
}

// ─── Application Form Submission Layout Types ──────────────────────────

export interface ApplicationFormFieldValueDto {
  fieldId: string;
  fieldKey?: string;
  label: string;
  type: string;
  isRequired: boolean;
  orderIndex: number;
  validationRules?: string | null;
  visibilityCondition?: string | null;
  value?: string | null;
}

export interface ApplicationFormSectionDto {
  key: string;
  title: string;
  required: boolean;
  orderIndex: number;
  visibilityCondition?: string | null;
  metadataJson?: string | null;
  fields: ApplicationFormFieldValueDto[];
}

export interface ApplicationFormSubmissionDto {
  submissionId?: string | null;
  formId: string;
  serviceId: string;
  applicationId: string;
  applicantId?: string | null;
  version: string;
  sections: ApplicationFormSectionDto[];
}

// ─── User Notifications & Real-Time Alerts ──────────────────────────

export type NotificationSoundEvent =
  | 'incoming_application'
  | 'endorsed_application'
  | 'returned_application'
  | 'chat_message'
  | 'general'
  | 'none';

export type NotificationTypeName =
  | 'ChatMessage'
  | 'GroupMention'
  | 'MeetingInvite'
  | 'MeetingStarted'
  | 'SystemAnnouncement'
  | 'ApplicationRenewalReminder'
  | 'ApplicationStatusUpdate'
  | 'ApplicationIncoming'
  | 'ApplicationEndorsed'
  | 'ApplicationReturned'
  | 'SupportTicketUpdate'
  | 'ClientFeedbackReceived'
  | string;

export interface UserNotificationDto {
  id: string;
  userId: string;
  tenantId?: string | null;
  type: number;
  typeName: NotificationTypeName;
  soundEvent: NotificationSoundEvent | string;
  title: string;
  body: string;
  actionUrl?: string | null;
  isRead: boolean;
  readAt?: string | null;
  referenceId?: string | null;
  createdAt: string;
}

export interface RealtimeNotificationPayload {
  id: string;
  type: number;
  typeName: NotificationTypeName;
  title: string;
  body: string;
  actionUrl?: string | null;
  referenceId?: string | null;
  tenantId?: string | null;
  targetRole?: string | null;
  soundEvent: NotificationSoundEvent | string;
  isRead: boolean;
  createdAt: string;
}
