export type FieldType =
  | 'text'
  | 'textarea'
  | 'number'
  | 'email'
  | 'phone'
  | 'date'
  | 'time'
  | 'select'
  | 'radio'
  | 'checkbox'
  | 'file'
  | 'repeater'
  | 'spreadsheet'
  | 'section-header'
  | 'divider';

export interface FieldOption {
  id: string;
  label: string;
  value: string;
}

export type FieldAccessMode =
  | 'client_editable'
  | 'client_readonly'
  | 'evaluator_only'
  | 'readonly_all';

export interface FieldAccessPolicy {
  mode: FieldAccessMode;
  clientDisabledNotice?: string;
  requiredForEvaluator?: boolean;
}

export type RepeaterColumnType =
  | 'text'
  | 'textarea'
  | 'number'
  | 'email'
  | 'phone'
  | 'date'
  | 'time'
  | 'select'
  | 'radio'
  | 'checkbox'
  | 'file'
  | 'equipments'
  | 'serials';

export interface RepeaterColumnCondition {
  columnKey: string;
  operator: 'equals' | 'not_equals' | 'contains' | 'is_empty' | 'is_not_empty';
  value?: string;
}

export interface RepeaterColumn {
  id: string;
  key: string;
  label: string;
  type: RepeaterColumnType;
  placeholder?: string;
  defaultValue?: string;
  required?: boolean;
  options?: FieldOption[];
  accessPolicy?: FieldAccessPolicy;
  sourceFieldId?: string;
  sourceFieldKey?: string;
  condition?: RepeaterColumnCondition;
  branchSectionTitle?: string;
}

export type ConditionCombinator = 'AND' | 'OR';

export type ConditionalAction =
  | 'show'
  | 'hide'
  | 'disable_on_client'
  | 'evaluator_only'
  | 'require_on_client';

export interface FieldDependencyRule {
  fieldKey: string;
  fieldId?: string;
  operator: 'equals' | 'not_equals' | 'contains' | 'is_empty' | 'is_not_empty';
  value?: string;
}

export interface ConditionalBehaviorRule {
  id: string;
  action: ConditionalAction;
  combinator?: ConditionCombinator;
  variants?: string[];
  applicantTypes?: ('individual' | 'company')[];
  fieldDependencies?: FieldDependencyRule[];
  noticeText?: string;
}

export interface FieldCondition {
  serviceCodes?: string[];
  services?: string[];
  applicationTypes?: string[];
  variants?: string[];
  excludedVariants?: string[];
  elements?: string[];
  applicantTypes?: ('individual' | 'company')[];
  combinator?: ConditionCombinator;
  fieldDependencies?: FieldDependencyRule[];
  behaviorRules?: ConditionalBehaviorRule[];
}

export interface FieldVariantOverride {
  label?: string;
  type?: FieldType;
  required?: boolean;
  placeholder?: string;
  defaultValue?: string;
  helpText?: string;
  options?: FieldOption[];
  accessPolicy?: FieldAccessPolicy;
  repeaterColumns?: RepeaterColumn[];
  addButtonLabel?: string;
  minRows?: number;
  maxRows?: number;
  allowCsvImport?: boolean;
  allowDuplicateRows?: boolean;
  feeCountTarget?: 'none' | 'units' | 'channels';
}

export interface SectionRepeatConfig {
  enabled: boolean;
  minInstances?: number;
  maxInstances?: number;
  addButtonLabel?: string;
}

export interface FormField {
  id: string;
  fieldKey?: string;
  originalFieldKey?: string;
  isFieldKeyManual?: boolean;
  isPersisted?: boolean;
  type: FieldType;
  label: string;
  placeholder?: string;
  defaultValue?: string;
  helpText?: string;
  required: boolean;
  options?: FieldOption[];
  minLength?: number;
  maxLength?: number;
  min?: number;
  max?: number;
  acceptedFileTypes?: string;
  maxFileSizeMb?: number;
  cols?: 1 | 2;
  sectionTitle?: string;
  sectionKey?: string;
  repeatConfig?: SectionRepeatConfig;
  contractRequired?: boolean;
  // Repeatable table / equipment inventory properties
  repeaterColumns?: RepeaterColumn[];
  minRows?: number;
  maxRows?: number;
  addButtonLabel?: string;
  allowCsvImport?: boolean;
  allowDuplicateRows?: boolean;
  feeCountTarget?: 'none' | 'units' | 'channels';
  accessPolicy?: FieldAccessPolicy;
  visibilityCondition?: string;
  condition?: FieldCondition;
  variantTitles?: Record<string, string>;
  variantOverrides?: Record<string, FieldVariantOverride>;
}

export interface FormVersionSummary {
  formId: string;
  key?: string;
  serviceVariantId?: string;
  version: string;
  name?: string;
  isActive: boolean;
  createdAt: string;
  updatedAt?: string;
  sectionsCount: number;
  fieldsCount: number;
}

export interface LinkedServiceItem {
  id: string;
  name: string;
  code?: string;
  categoryName?: string;
}

export interface ServiceVariantToolbarItem {
  id: string;
  name: string;
  serviceId?: string;
  serviceName?: string;
  serviceCode?: string;
  categoryName?: string;
  applicationType?: string;
  source: 'service' | 'field-condition' | 'catalog' | 'custom';
}

export interface SharedChangesImpact {
  hasSharedUpdates: boolean;
  modifiedItems: string[];
  affectedVariantNames: string[];
  affectedCustomizedVariantNames: string[];
}

export interface FormSchema {
  id: string;
  key?: string;
  serviceId?: string;
  serviceName?: string;
  serviceCode?: string;
  serviceVariantId?: string;
  serviceVariantName?: string;
  baseFormId?: string;
  baseFormKey?: string;
  name: string;
  description: string;
  version?: string;
  isActive?: boolean;
  isCustomized?: boolean;
  fields: FormField[];
  createdAt: string;
  updatedAt: string;
  isPublished: boolean;
  tags?: string[];
  availableVersions?: FormVersionSummary[];
  linkedServices?: LinkedServiceItem[];
  linkedVariants?: string[];
  customizedVariantIds?: string[];
  linkedVariantsCount?: number;
}
