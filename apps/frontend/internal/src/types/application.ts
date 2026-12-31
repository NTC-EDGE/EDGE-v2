import type {
  IssuanceApprovalStage,
  IssuedDocumentDetailDto,
  OfficerHandoffRemarkDto,
  PriorLicenseSummaryDto,
} from '@edge/api';

export type ApplicationStatus =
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

export type QueueTab = 'activity' | 'pending' | 'issuance' | 'history' | 'archived';
export type ApplicantType = 'Individual' | 'Company';
export type ApplicationCategory =
  | 'Exams'
  | 'Permits'
  | 'Licenses'
  | 'Accreditations'
  | 'Certificates'
  | 'Complaints and Request';

export interface RequirementDocument {
  id?: string;
  applicantId?: string;
  requirementId?: string;
  serviceVariantRequirementId?: string;
  storedFileId?: string;
  label: string;
  note?: string;
  filename: string;
  contentType?: string;
  fileSizeBytes?: number;
  isApproved?: boolean;
  uploadedAt?: string;
  thumbnailUri?: string;
  url?: string;
}

export interface ApplicationFormAttachment {
  name: string;
  section: 'ACCOUNTABLE FORM' | 'DOWNLOAD FORM';
  canView: boolean;
  canPrint: boolean;
  canDownload: boolean;
  canRefresh: boolean;
}

export interface SoaItem {
  particular: string;
  validityYears: number;
  percentage: number;
  noOfUnits: number;
  fees: number;
  amount: number;
  code: string;
  particularColumnIndex?: number;
  particularGroupHeader?: string;
  periodOfCoverageStart?: string;
  periodOfCoverageEnd?: string;
}

export interface PaymentDetails {
  orderOfPaymentId?: string;
  opNumber?: string;
  amountReceived: number;
  method: 'cash' | 'check';
  paymentMethod?: string;
  orNumber: string;
  orNumbers?: string[];
  checkNumber: string;
  checkName: string;
  checkBank?: string;
  checkDate?: string;
  payorName?: string;
  remarks?: string;
  paidAt?: string;
}

export interface AuditTrailEntry {
  id: string;
  action: string;
  staff: string;
  performedByUserId?: string;
  role?: string;
  remarks?: string;
  fromStatus?: string;
  status?: string;
  isInternalOnly?: boolean;
  targetStage?: string;
  timestamp: string;
}

export interface FilingUserData {
  id: string;
  name: string;
  email: string;
  accountType: 'Individual' | 'Company';
  company?: {
    name: string;
    registrationNumber: string;
    address: string;
    contactNumber: string;
    email: string;
  };
}

export interface ApplicantItem {
  id: string;
  name: string;
  applicantType: ApplicantType;
  status?: 'Complete' | 'Incomplete' | 'ForEndorsement';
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
  applicationType?: string;
  submissionId?: string;
  contactNumber: string;
  email: string;
  address: string;
  streetAddress?: string;
  barangay: string;
  city: string;
  province: string;
  region?: string;
  zipCode: string;
  dob?: string;
  sex?: string;
  civilStatus?: string;
  nationality?: string;
  schoolAttended?: string;
  courseTaken?: string;
  yearGraduated?: string;
  eSignature?: string;
  basicInfo?: {
    lastName: string;
    firstName: string;
    middleName: string;
    extensionName: string;
    dob: string;
    placeOfBirth: string;
    sex: string;
    weight: number;
    height: number;
    nationality: string;
    civilStatus?: string;
    employmentStatus: string;
    occupation: string;
  };
  company?: {
    name: string;
    registrationNumber?: string;
    address?: string;
    contactNumber?: string;
    email?: string;
  };
  companyDetails?: {
    name: string;
    registrationNumber?: string;
    address?: string;
    contactNumber?: string;
    email?: string;
  };
  requirements?: RequirementDocument[];
  history?: AuditTrailEntry[];
  formFieldValues?: Array<{ fieldId: string; fieldLabel: string; value: string }>;
}

export interface FormSubmissionSummaryItem {
  id: string;
  formId: string;
  applicantId: string;
  applicationServiceId?: string;
  createdAt?: string;
}

export interface ApplicationServiceItem {
  id: string;
  applicantId?: string;
  serviceId?: string;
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
  element?: string;
  elements?: string;
  applicationType?: string;
  submissionId?: string;
}

export interface SoaRecordSummary {
  id: string;
  applicantId?: string;
  soaNumber: string;
  status: string;
  issuedToType: ApplicantType;
  issuedToName: string;
  issuedToAddress?: string;
  totalAmount: number;
  dueDate: string;
  createdAt?: string;
  preparedByName?: string;
  preparedByTitle?: string;
  approvedByName?: string;
  approvedByTitle?: string;
  remarks?: string;
  soaNoteId?: string;
  soaNoteText?: string;
  items: SoaItem[];
}

export interface OpRecordSummary {
  id: string;
  statementOfAccountId: string;
  applicantId?: string;
  opNumber: string;
  status: string;
  amountDue: number;
  amountReceived: number;
  paymentMethod?: string;
  officialReceiptNumber?: string;
  orNumbers?: string[];
  checkNumber?: string;
  checkName?: string;
  checkBank?: string;
  checkDate?: string;
  paidAt?: string;
  remarks?: string;
}

export interface ApplicationData {
  id: string;
  tenantId?: string;
  scheduleId?: string;
  scheduleVenue?: string;
  scheduleStartDate?: string;
  scheduleEndDate?: string;
  scheduleStartTime?: string;
  scheduleEndTime?: string;
  region?: string;
  referenceNumber: string;
  applicationNumber: string;
  applicant: string;
  applicantType: ApplicantType;
  permitTitle: string;
  category: ApplicationCategory;
  status: ApplicationStatus;
  queueTab: QueueTab;
  createdAt: string;
  updatedAt?: string;
  lastModifiedAt?: string;
  dateLabel: string;
  assignedTo: string;
  evaluatingOfficer?: string;
  evaluatingOfficerId?: string;
  accountingOfficer?: string;
  accountingOfficerId?: string;
  cashierOfficer?: string;
  cashierOfficerId?: string;
  issuingOfficer?: string;
  issuingOfficerId?: string;
  soaId?: string;
  statementOfAccountId?: string;
  soaNumber?: string;
  officialReceiptNumber?: string;
  soaStatus?: string;
  soaIssuedToName?: string;
  soaIssuedToAddress?: string;
  soaIssuedToType?: ApplicantType;
  soaDueDate?: string;
  soaCreatedAt?: string;
  soaPreparedByName?: string;
  soaPreparedByTitle?: string;
  soaApprovedByName?: string;
  soaApprovedByTitle?: string;
  soaNoteId?: string;
  soaBillingMode?: 'BULK' | 'INDIVIDUAL';
  soasList?: SoaRecordSummary[];
  opsList?: OpRecordSummary[];
  endorsedTo?: string;
  endorsedBy?: string;
  applicationType: 'SINGLE' | 'BULK';
  applicantCount?: number;
  applicantsList?: ApplicantItem[];
  services?: ApplicationServiceItem[];
  isBeingViewed: boolean;
  isUrgent: boolean;
  isPinned: boolean;
  isArchived?: boolean;
  intent?: 'Regular' | 'AssessmentOnly';
  isAssessmentOnly?: boolean;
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
  office?: string;
  mode?: string;
  filingUser?: FilingUserData;
  address: {
    streetAddress?: string;
    address?: string;
    barangay: string;
    province: string;
    city: string;
    region?: string;
    zipCode: string;
  };
  contactDetails: {
    contactNumber: string;
    email: string;
  };
  basicInfo: {
    lastName: string;
    firstName: string;
    middleName: string;
    extensionName: string;
    dob: string;
    placeOfBirth: string;
    sex: string;
    weight: number;
    height: number;
    nationality: string;
    civilStatus?: string;
    employmentStatus: string;
    occupation: string;
  };
  applicationDetails: {
    noOfYears: number;
    permitCategory: string;
    formType: string;
    submittedAt: string;
  };
  requirements: RequirementDocument[];
  forms: ApplicationFormAttachment[];
  soaItems: SoaItem[];
  totalAmountDue: number;
  dueDate: string;
  payment: PaymentDetails;
  orNumbers?: string[];
  correctionAuditTrail: AuditTrailEntry[];
  history: AuditTrailEntry[];
  companyDetails?: {
    name: string;
    registrationNumber: string;
    address: string;
    contactNumber: string;
    email: string;
  };
  formFieldValues?: Array<{ fieldId: string; fieldLabel: string; value: string }>;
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
  renewedFromApplicationId?: string;
  priorLicenseSummary?: PriorLicenseSummaryDto;
  note: string;
  remarks?: string;
  soaRemarks?: string;
  soaNoteText?: string;
  serviceNoteId?: string | null;
  serviceNotes?: string | null;
  defaultServiceNotes?: string | null;
  isServiceNotesLocked?: boolean;
  latestOfficerHandoff?: OfficerHandoffRemarkDto | null;
}
