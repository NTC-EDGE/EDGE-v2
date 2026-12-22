import { ApiResponse } from "../types";

export interface RegionDto {
  id: string;
  code: string;
  name: string;
  isActive: boolean;
}

export interface RegionOption {
  label: string;
  value: string;
  code: string;
  id: string;
}

export type { ApiResponse };

export type SoaApprovalSignatoryMode =
  | 'ApprovingOfficer'
  | 'RegionalDirector'
  | 'ChiefEod';

export interface ReportSignatoriesDto {
  commissionerName: string;
  commissionerTitle: string;
  regionalDirectorName: string;
  regionalDirectorTitle: string;
  chiefEodName: string;
  chiefEodTitle: string;
  regionalAccountantName: string;
  regionalAccountantTitle: string;
  collectingOfficerName: string;
  collectingOfficerTitle: string;
  misOfficerName: string;
  misOfficerTitle: string;
  examProctorName: string;
  examProctorTitle: string;
}

export interface RegionalConfigDto {
  tenantId?: string;
  regionId?: string;
  tenantCode: string;
  tenantName: string;
  rcCodeSoa: string;
  rcCodeOp: string;
  fundCluster: string;
  mfoPapCode?: string;
  requestAndComplaintRouting: 'DirectToLegal' | 'DirectToEvaluator';
  supportEmail?: string;
  supportPhone?: string;
  allowManualSoaNumber?: boolean;
  allowManualOpNumber?: boolean;
  enableInternalEmailNotifications?: boolean;
  allowCrossFieldOfficeCashier?: boolean;
  allowCrossFieldOfficeAccountant?: boolean;
  requireFeedbackBeforeRelease?: boolean;
  allowSystemAdminDataVisibility?: boolean;
  allowCombinationApplications?: boolean;
  allowAssessmentApplications?: boolean;
  chargeDuplicateFeeOnCombinedRenewal?: boolean;
  requireIssuanceApprovalChain?: boolean;
  returnToEvaluatorAfterRdApproval?: boolean;
  endorsementOnlyEvaluationRoles?: string[];
  soaApprovalSignatoryMode?: SoaApprovalSignatoryMode;
  reportSignatories?: ReportSignatoriesDto;
}

export interface ServicePrerequisiteVisibilityDto {
  hiddenServiceIds: string[];
  hiddenVariantIds: string[];
  hiddenRequirementIds: string[];
  hiddenNoteIds: string[];
}

export interface ClientServiceVisibilitySummaryDto {
  globallyHiddenServiceIds: string[];
  tenantVisibilityMap: Record<string, ServicePrerequisiteVisibilityDto>;
  tenantCombinationApplicationsMap?: Record<string, boolean>;
  tenantAssessmentApplicationsMap?: Record<string, boolean>;
}
