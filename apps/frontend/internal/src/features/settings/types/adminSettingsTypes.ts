import { Icon as Lucide } from '@edge/ui';

export interface RegionalConfigCard {
  id: string;
  tenantId?: string;
  tenantCode?: string;
  description?: string;
  isActive?: boolean;
  regionId?: string;
  regionName?: string;
  category: string;
  subtitle: string;
  name: string;
  subLabel?: string;
  rcCode?: string;
  officeCode?: string;
  rcCodeSoa?: string;
  rcCodeOp?: string;
  fundCluster?: string;
  mfoPapCode?: string;
  requestAndComplaintRouting?: 'DirectToLegal' | 'DirectToEvaluator';
  allowManualSoaNumber?: boolean;
  allowManualOpNumber?: boolean;
  commissionerName?: string;
  supportEmail?: string;
  supportPhone?: string;
  badge?: {
    text: string;
    type: 'primary' | 'active' | 'commissioner';
  };
  icon: keyof typeof Lucide.glyphMap;
  iconBg: string;
  iconColor: string;
}

export interface FeedbackItem {
  id: string;
  applicantName: string;
  applicantEmail: string;
  rating: number;
  category: string;
  comment: string;
  createdAt: string;
  isAnonymous?: boolean;
}

export interface ApplicationRequirementItem {
  id: string;
  title: string;
  statusText: string;
  mappedCount: number;
  requiredCount: number;
  optionalCount: number;
  mappedDocuments: {
    id: string;
    name: string;
    isRequired: boolean;
  }[];
}

export interface FeePaymentItem {
  id: string;
  title: string;
  statusText: string;
  configuredCount: number;
  totalAmount: number;
  feeBreakdown: {
    id: string;
    name: string;
    amount: number;
    calculationMode?: 'StandardMultiplier' | 'CustomFormula' | 'TieredMatrix';
    formula?: string;
    multiplyByValidityYears?: boolean;
    multiplyByUnits?: boolean;
    multiplyByChannels?: boolean;
    multiplyByPages?: boolean;
    applyLateRenewalSurcharge?: boolean;
    includeDst?: boolean;
    dstAmount?: number;
  }[];
}

export interface NoteItem {
  id: string;
  title: string;
  statusText: string;
  typeText: string;
  targetView: string;
  instructions: string;
}

export interface BranchOfficeStats {
  total: number;
  mainOffice: number;
  fieldOffice: number;
}

export interface BranchOffice {
  id: string;
  tenantId?: string;
  name: string;
  code: string;
  category: 'Main' | 'Extension';
  type: 'Main Office' | 'Field Office';
  description?: string;
  regionId?: string;
  regionName?: string;
  provinceId?: string | null;
  provinceName?: string | null;
  address: string;
  contactNumber: string;
  contactEmail?: string;
  officerInChargeId?: string;
  officerInChargeName?: string;
  officerInChargeEmail?: string;
  isActive: boolean;
  allowSpectrumInspection: boolean;
  allowPermitIssuance: boolean;
  allowComplaintReception: boolean;
}

export interface FormBuilderItem {
  id: string;
  title: string;
  code: string;
  version: string;
  status: 'Published' | 'Draft';
  fieldsCount: number;
  lastUpdated?: string;
  serviceType?: string;
}
