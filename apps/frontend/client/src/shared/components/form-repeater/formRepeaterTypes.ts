import type { FieldAccessPolicy } from "../dynamic-form/dynamicFormTypes";

export type FormRepeaterColumnType =
  | "text"
  | "textarea"
  | "number"
  | "email"
  | "phone"
  | "select"
  | "radio"
  | "checkbox"
  | "date"
  | "time"
  | "serials"
  | "equipments"
  | "file";

export interface FormRepeaterColumnCondition {
  columnKey: string;
  operator: "equals" | "not_equals" | "contains" | "is_empty" | "is_not_empty";
  value?: string;
}

export interface FormRepeaterColumn {
  key: string;
  label: string;
  type?: FormRepeaterColumnType;
  placeholder?: string;
  defaultValue?: string;
  required?: boolean;
  options?: Array<{ label: string; value: string }>;
  accessPolicy?: FieldAccessPolicy;
  condition?: FormRepeaterColumnCondition;
  branchSectionTitle?: string;
}

export interface DeviceSerialEntry {
  id: string;
  serialNumber: string;
}

export interface EquipmentUnitEntry {
  id: string;
  serialNumber: string;
  frequency: string;
  callSign?: string;
}

export interface FormRepeaterTableProps {
  label?: string;
  isRequired?: boolean;
  value?: string;
  columns?: FormRepeaterColumn[];
  onChange: (value: string) => void;
  error?: string;
  addButtonLabel?: string;
  minRows?: number;
  maxRows?: number;
  instruction?: string;
  fieldKey?: string;
  parentMakeTypeModel?: string;
  showCallSign?: boolean;
  hideAddButton?: boolean;
  disabled?: boolean;
  disabledNotice?: string;
  actorRole?: "client" | "evaluator";
}
