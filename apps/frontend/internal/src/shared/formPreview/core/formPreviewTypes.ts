import { Icon } from '@edge/ui';
import { FormDisplayOption } from '@edge/api';

// ─── Field Value ─────────────────────────────────────────────────────────────

export interface FormFieldValue {
  fieldId: string;
  fieldKey?: string;
  fieldLabel: string;
  value: string;
}

// ─── Section Group ────────────────────────────────────────────────────────────

export interface PreviewRepeaterColumnCondition {
  columnKey: string;
  operator: 'equals' | 'not_equals' | 'contains' | 'is_not_empty' | 'is_empty';
  value?: string;
}

export interface PreviewRepeaterColumnDef {
  key: string;
  label: string;
  type?: string;
  options?: FormDisplayOption[];
  condition?: PreviewRepeaterColumnCondition;
}

export interface DynamicSectionField {
  fieldId: string;
  label: string;
  value: string;
  fieldType?: string;
  options?: FormDisplayOption[];
  repeaterColumns?: PreviewRepeaterColumnDef[];
}

export interface DynamicSectionGroup {
  id: string;
  title: string;
  icon: React.ComponentProps<typeof Icon>['name'];
  accentColor: string;
  fields: DynamicSectionField[];
}

// ─── Preview File ─────────────────────────────────────────────────────────────

export interface PreviewFileObject {
  name: string;
  uri?: string;
}

export type PreviewFileTarget = PreviewFileObject | string | null;

// ─── Extension System ─────────────────────────────────────────────────────────

export interface ServiceIdentifier {
  id?: string;
  title?: string;
  name?: string;
  category?: string;
}

export interface PreviewSectionConfig {
  /** Whether to inject this card before or after the dynamic form sections */
  position: 'before' | 'after';
  render: (props: PreviewExtensionRenderProps) => React.ReactNode | null;
}

export interface PreviewExtension {
  /** Function that returns true when this extension applies to the given service */
  matchService: (service: ServiceIdentifier) => boolean;
  /** Field IDs to suppress from the generic section builder for this service */
  skipFieldIds?: string[];
  /** Field labels (lowercased) to suppress from the generic section builder */
  skipFieldLabels?: string[];
  /** Extra cards to inject before or after the dynamic sections */
  sections?: PreviewSectionConfig[];
}

export interface PreviewExtensionRenderProps {
  service: ServiceIdentifier;
  formFieldValues: FormFieldValue[];
  /** Available in wizard mode */
  activeApplicant?: ActiveApplicantSnapshot;
  /** Available in My Application mode */
  app?: ApplicationSnapshot;
  onPreviewFile?: (uri: string, label: string) => void;
}

// ─── Applicant Snapshots (flexible surface shared between wizard & My App) ───

export interface ActiveApplicantSnapshot {
  applicantType?: string;
  companyName?: string | null;
  representativeName?: string | null;
  firstName?: string;
  middleName?: string;
  lastName?: string;
  suffix?: string;
  email?: string;
  contactNo?: string;
  address?: string;
  street?: string;
  streetAddress?: string;
  barangay?: string;
  city?: string;
  province?: string;
  region?: string;
  zipCode?: string;
  birthDate?: string | null;
  birthMonth?: string;
  birthDay?: string;
  birthYear?: string;
  sex?: string | null;
  civilStatus?: string | null;
  nationality?: string | null;
  notes?: string | null;
  schoolAttended?: string | null;
  schoolName?: string | null;
  courseTaken?: string | null;
  courseDegree?: string | null;
  yearGraduated?: string | null;
  specialOrderNo?: string | null;
  signatureUrl?: string;
  dtiSecRegistration?: string;
  radioCertData?: unknown;
  deviceRegData?: unknown;
  tvroRegData?: unknown;
  vasData?: unknown;
  copyOfCertData?: unknown;
  amateurLicenseData?: unknown;
  lifetimeLicenseData?: unknown;
  permitData?: unknown;
  selectedVariant?: string;
  selectedVariantName?: string;
  selectedVariantId?: string;
  selectedVariantDescription?: string;
  secondaryServiceVariantId?: string | null;
  secondaryServiceVariantName?: string | null;
  includeModification?: boolean;
  includeDuplicate?: boolean;
  applicationType?: string;
  examineeType?: string;
  examType?: string;
  element?: string;
  elements?: string;
  selectedElementTitle?: string;
  selectedOption?: string;
}

export interface ApplicationSnapshot {
  serviceId?: string;
  serviceName?: string;
  serviceCategory?: string;
  serviceVariantId?: string | null;
  serviceVariantName?: string | null;
  secondaryServiceVariantId?: string | null;
  secondaryServiceVariantName?: string | null;
  includeModification?: boolean;
  includeDuplicate?: boolean;
  applicantName?: string;
  companyName?: string | null;
  mode?: string;
}

// ─── Build Options ─────────────────────────────────────────────────────────────

export interface BuildDynamicSectionsOptions {
  actorRole?: 'client' | 'evaluator';
  isAmateurCertService?: boolean;
  isVasCertService?: boolean;
  skipFieldIds?: string[];
  skipFieldLabels?: string[];
  showApplicantCard?: boolean;
  selectedVariantName?: string | null;
  selectedVariantId?: string | null;
  secondaryVariantId?: string | null;
  secondaryVariantName?: string | null;
  includeModification?: boolean;
  includeDuplicate?: boolean;
  serviceTitle?: string | null;
  serviceName?: string | null;
  serviceCode?: string | null;
  applicationType?: string | null;
  applicantType?: 'individual' | 'company' | null;
  formValuesMap?: Record<string, string>;
}

export interface BuildDynamicSectionsResult {
  dynamicSectionsToRender: DynamicSectionGroup[];
  remainingFields: FormFieldValue[];
}
