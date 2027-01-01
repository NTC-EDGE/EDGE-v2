import { StructuredNameData } from "../ApplicantNameField";

export type FieldAccessMode =
  | "client_editable"
  | "client_readonly"
  | "evaluator_only"
  | "readonly_all";

export interface FieldAccessPolicy {
  mode: FieldAccessMode;
  clientDisabledNotice?: string;
  requiredForEvaluator?: boolean;
}

export interface EffectiveFieldState {
  visible: boolean;
  disabled: boolean;
  required: boolean;
  isEvaluatorManaged: boolean;
  disabledNotice?: string;
}

export interface FieldDto {
  id?: string;
  fieldId?: string;
  fieldKey?: string;
  label: string;
  fieldType?: string;
  type?: string;
  isRequired?: boolean;
  isCompact?: boolean;
  options?: Array<{ label: string; value: string } | string>;
  placeholder?: string;
  orderIndex?: number;
  validationRules?: string;
  visibilityCondition?: string;
  repeaterColumns?: unknown[];
}

export interface SectionRepeatConfig {
  enabled: boolean;
  minInstances?: number;
  maxInstances?: number;
  addButtonLabel?: string;
}

export interface FormSectionDto {
  id?: string;
  key?: string;
  title: string;
  description?: string;
  orderIndex?: number;
  visibilityCondition?: string;
  metadataJson?: string | null;
  fields: FieldDto[];
}

export interface FormDto {
  id?: string;
  formId?: string;
  version: string;
  serviceId?: string;
  serviceVariantId?: string;
  serviceVariantName?: string;
  serviceName?: string;
  serviceCode?: string;
  name?: string;
  description?: string;
  sections: FormSectionDto[];
}

export interface DynamicFormRendererProps {
  form: FormDto;
  values: Record<string, string>;
  onChange: (fieldId: string, label: string, value: string) => void;
  onStructuredNameChange?: (data: StructuredNameData) => void;
  structuredNameData?: Partial<StructuredNameData>;
  applicantName?: string;
  allowCompany?: boolean;
  applicantType?: "individual" | "company";
  serviceCategory?: string;
  serviceTitle?: string;
  selectedVariantId?: string;
  secondaryVariantId?: string;
  includeModification?: boolean;
  includeDuplicate?: boolean;
  onVariantChange?: (variantId: string, variantName: string) => void;
  selectedElementId?: string;
  onElementChange?: (elementId: string, elementTitle: string) => void;
  noOfYears?: string;
  onNoOfYearsChange?: (years: string) => void;
  showApplicationTypeSection?: boolean;
  variants?: Array<{ id: string; name?: string; type?: string; description?: string; isIndividual?: boolean; [key: string]: unknown }>;
  variantElements?: Array<{ id: string; code?: string; name?: string; description?: string; [key: string]: unknown }>;
  errors?: Record<string, string>;
  hideSections?: string[];
  isBulk?: boolean;
  appMode?: "SINGLE" | "BULK" | "";
}

export interface FormVariantFlags {
  catLower: string;
  titLower: string;
  varDesc: string;
  varType: string;
  isVas: boolean;
  isDuplicateCopy: boolean;
  isCertifiedTrueCopy: boolean;
  isCopyOfCert: boolean;
  isAmateurPermitService: boolean;
  isAeroService: boolean;
  isAeroStationPurchase: boolean;
  isAeroStationPossess: boolean;
  isAmateurPurchaseVariant: boolean;
  isAmateurPurchasePossessVariant: boolean;
  isAmateurStorageVariant: boolean;
  isAmateurSellTransfer: boolean;
  isAmateurCert: boolean;
  isCpeAccreditation: boolean;
  isRocService: boolean;
  isModification: boolean;
  isRenewal: boolean;
  isRenewalOrMod: boolean;
  isLifetimeSupplementary: boolean;
  isVanity: boolean;
  isVanityRen: boolean;
  isVanityNew: boolean;
  isSpecialEvent: boolean;
  isForeignVisitor: boolean;
  isVanityOrSpecialEvent: boolean;
  isNonIndividualEntity: boolean;
  isIndividualVar: boolean;
  showElements: boolean;
  showNumberOfYears: boolean;
  isPermitService: boolean;
}
