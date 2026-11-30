import {
  FieldCondition,
  FieldOption,
  FieldType,
  FormField,
  RepeaterColumn,
  RepeaterColumnType,
} from "../types";
import { generateId } from "./fieldDefaults";
import { remapFieldDependenciesWithIdMap } from "./fieldOperations";
import { parseFieldCondition } from "./fieldParsers";

export interface FieldTypeConversionResult {
  fields: FormField[];
  newFieldId: string;
  mintedFreshId: boolean;
}

export interface SectionConversionAnalysis {
  sectionTitle: string;
  contractRequired: boolean;
  convertibleFields: FormField[];
  skippedFields: Array<{ field: FormField; reason: string }>;
  externalDependencies: Array<{ dependentFieldLabel: string; targetFieldLabel: string }>;
}

export interface SectionToRepeaterResult {
  fields: FormField[];
  repeaterFieldId: string;
  columnsCreated: number;
}

export interface UnpackRepeaterResult {
  fields: FormField[];
  firstFieldId: string | null;
  fieldsCreated: number;
}

const CHOICE_TYPES: ReadonlyArray<FieldType> = ["select", "radio", "checkbox"];

export function isStructuralConversion(fromType: FieldType, toType: FieldType): boolean {
  if (fromType === toType) return false;
  return fromType === "repeater" || toType === "repeater";
}

export function mapFieldTypeToRepeaterColumnType(type: FieldType): RepeaterColumnType {
  switch (type) {
    case "textarea":
      return "textarea";
    case "number":
      return "number";
    case "email":
      return "email";
    case "phone":
      return "phone";
    case "date":
      return "date";
    case "time":
      return "time";
    case "select":
      return "select";
    case "radio":
      return "radio";
    case "checkbox":
      return "checkbox";
    case "file":
      return "file";
    default:
      return "text";
  }
}

export function mapRepeaterColumnTypeToFieldType(colType: RepeaterColumnType): FieldType {
  switch (colType) {
    case "textarea":
      return "textarea";
    case "number":
      return "number";
    case "email":
      return "email";
    case "phone":
      return "phone";
    case "date":
      return "date";
    case "time":
      return "time";
    case "select":
      return "select";
    case "radio":
      return "radio";
    case "checkbox":
      return "checkbox";
    case "file":
      return "file";
    default:
      return "text";
  }
}

export function deriveUniqueColumnKey(label: string, usedKeys: Set<string>, fallbackIdx: number): string {
  const words = label
    .trim()
    .replace(/[^a-zA-Z0-9\s]+/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 0);

  let base =
    words.length > 0
      ? words
          .map((w, idx) =>
            idx === 0
              ? w.toLowerCase()
              : w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()
          )
          .join("")
      : `col${fallbackIdx}`;

  if (/^\d/.test(base)) {
    base = `col_${base}`;
  }

  let candidate = base;
  let suffix = 2;
  while (usedKeys.has(candidate.toLowerCase())) {
    candidate = `${base}_${suffix}`;
    suffix++;
  }
  usedKeys.add(candidate.toLowerCase());
  return candidate;
}

function buildDefaultOptions(): FieldOption[] {
  return [
    { id: generateId(), label: "Option 1", value: "Option 1" },
    { id: generateId(), label: "Option 2", value: "Option 2" },
  ];
}

function deriveAddButtonLabel(title: string): string {
  const cleaned = title.replace(/Details|Particulars|Information|Section/gi, "").trim();
  return cleaned.length > 0 ? `Add ${cleaned}` : "Add Row";
}

function cloneOptions(options?: FieldOption[]): FieldOption[] | undefined {
  if (!Array.isArray(options) || options.length === 0) return undefined;
  return options.map((opt) => ({
    id: generateId(),
    label: opt.label,
    value: opt.value,
  }));
}

/**
 * Converts an existing field's type cleanly:
 * - Scalar <-> Scalar keeps the existing FieldId so historical submissions & print mappings stay intact.
 * - Scalar <-> Repeater mints a fresh FieldId (preventing shared Field.FieldType corruption on old submissions)
 *   and automatically remaps all intra-form fieldDependencies to the new ID.
 */
export function convertFieldType(
  fields: FormField[],
  fieldId: string,
  targetType: FieldType,
  options?: { sourceColumnIndex?: number }
): FieldTypeConversionResult {
  const idx = fields.findIndex((f) => f.id === fieldId);
  if (idx < 0) {
    return { fields, newFieldId: fieldId, mintedFreshId: false };
  }

  const current = fields[idx];
  if (!current || current.type === targetType || current.type === "section-header" || targetType === "section-header") {
    return { fields, newFieldId: fieldId, mintedFreshId: false };
  }

  const mintedFreshId = isStructuralConversion(current.type, targetType);
  const nextId = mintedFreshId ? generateId() : current.id;

  let converted: FormField;

  if (targetType === "repeater") {
    const usedKeys = new Set<string>();
    const colKey = deriveUniqueColumnKey(current.label || "Item", usedKeys, 1);
    const colType = mapFieldTypeToRepeaterColumnType(current.type);
    const initialCol: RepeaterColumn = {
      id: generateId(),
      key: colKey,
      label: current.label || "Value",
      type: colType,
      placeholder: current.placeholder,
      required: current.required,
      options: CHOICE_TYPES.includes(current.type) ? cloneOptions(current.options) : undefined,
      accessPolicy: current.accessPolicy ? { ...current.accessPolicy } : undefined,
      sourceFieldId: current.id,
    };

    converted = {
      ...current,
      id: nextId,
      type: "repeater",
      cols: 2,
      options: undefined,
      repeaterColumns: [initialCol],
      minRows: 1,
      maxRows: 20,
      addButtonLabel: deriveAddButtonLabel(current.label || "Row"),
    };
  } else if (current.type === "repeater") {
    const cols = current.repeaterColumns ?? [];
    const colIdx = Math.max(0, Math.min(options?.sourceColumnIndex ?? 0, Math.max(0, cols.length - 1)));
    const sourceCol = cols[colIdx];
    const needsOptions = CHOICE_TYPES.includes(targetType);
    const inheritedOptions = sourceCol?.options ? cloneOptions(sourceCol.options) : undefined;

    converted = {
      ...current,
      id: nextId,
      type: targetType,
      label: current.label || sourceCol?.label || "Converted Field",
      placeholder: sourceCol?.placeholder ?? current.placeholder,
      required: sourceCol?.required ?? current.required,
      options: needsOptions ? inheritedOptions ?? buildDefaultOptions() : undefined,
      repeaterColumns: undefined,
      minRows: undefined,
      maxRows: undefined,
      addButtonLabel: undefined,
    };
  } else {
    // Scalar -> Scalar (keeps same FieldId)
    const needsOptions = CHOICE_TYPES.includes(targetType);
    const nextOptions = needsOptions
      ? current.options && current.options.length > 0
        ? current.options
        : buildDefaultOptions()
      : undefined;

    converted = {
      ...current,
      id: nextId,
      type: targetType,
      options: nextOptions,
      minLength: targetType === "text" || targetType === "textarea" ? current.minLength : undefined,
      maxLength: targetType === "text" || targetType === "textarea" ? current.maxLength : undefined,
      min: targetType === "number" ? current.min : undefined,
      max: targetType === "number" ? current.max : undefined,
    };
  }

  let nextFields = fields.map((f, i) => (i === idx ? converted : f));

  if (mintedFreshId) {
    const idMap = new Map<string, string>([[current.id, nextId]]);
    nextFields = nextFields.map((f) => remapFieldDependenciesWithIdMap(f, idMap));
  }

  return { fields: nextFields, newFieldId: nextId, mintedFreshId };
}

function getSectionBounds(fields: FormField[], sectionHeaderId: string): { start: number; end: number } | null {
  const start = fields.findIndex((f) => f.id === sectionHeaderId && f.type === "section-header");
  if (start < 0) return null;
  let end = start + 1;
  while (end < fields.length && fields[end]?.type !== "section-header") {
    end++;
  }
  return { start, end };
}

/**
 * Inspects a section before converting it to a Repeater so the Admin UI can display
 * an exact preview of columns, skipped non-scalar fields, and external dependency warnings.
 */
export function analyzeSectionConversionImpact(
  fields: FormField[],
  sectionHeaderId: string
): SectionConversionAnalysis | null {
  const bounds = getSectionBounds(fields, sectionHeaderId);
  if (!bounds) return null;

  const header = fields[bounds.start];
  if (!header) return null;

  const children = fields.slice(bounds.start + 1, bounds.end);
  const convertibleFields: FormField[] = [];
  const skippedFields: Array<{ field: FormField; reason: string }> = [];

  for (const child of children) {
    if (child.type === "divider") {
      skippedFields.push({ field: child, reason: "Visual divider" });
    } else if (child.type === "repeater") {
      skippedFields.push({ field: child, reason: "Already a repeater (nested repeaters are not flattened)" });
    } else {
      convertibleFields.push(child);
    }
  }

  const absorbedIds = new Set(convertibleFields.map((f) => f.id));
  const absorbedLabelsById = new Map(convertibleFields.map((f) => [f.id, f.label]));
  const externalDependencies: Array<{ dependentFieldLabel: string; targetFieldLabel: string }> = [];

  for (let i = 0; i < fields.length; i++) {
    if (i >= bounds.start && i < bounds.end) continue;
    const other = fields[i];
    if (!other) continue;
    const cond: FieldCondition | undefined =
      other.condition ??
      (other.visibilityCondition ? parseFieldCondition(other.visibilityCondition) : undefined);

    const allDeps = [
      ...(cond?.fieldDependencies ?? []),
      ...(cond?.behaviorRules ?? []).flatMap((r) => r.fieldDependencies ?? []),
    ];

    for (const dep of allDeps) {
      if (absorbedIds.has(dep.fieldId)) {
        externalDependencies.push({
          dependentFieldLabel: other.label || other.id,
          targetFieldLabel: absorbedLabelsById.get(dep.fieldId) || dep.fieldId,
        });
      }
    }
  }

  return {
    sectionTitle: header.sectionTitle || header.label || "Section",
    contractRequired: Boolean(header.contractRequired),
    convertibleFields,
    skippedFields,
    externalDependencies,
  };
}

/**
 * Converts all convertible normal fields inside a section into a single Repeater field,
 * preserving the parent `section-header` (including `sectionKey`, `contractRequired`,
 * `condition`, `accessPolicy`, `variantTitles`) and keeping any existing nested repeaters intact.
 */
export function convertSectionToRepeater(
  fields: FormField[],
  sectionHeaderId: string,
  options?: { repeaterLabel?: string; addButtonLabel?: string }
): SectionToRepeaterResult | null {
  const bounds = getSectionBounds(fields, sectionHeaderId);
  if (!bounds) return null;

  const header = fields[bounds.start];
  if (!header) return null;

  const children = fields.slice(bounds.start + 1, bounds.end);
  const convertible = children.filter((c) => c.type !== "divider" && c.type !== "repeater");
  const preservedNestedRepeaters = children.filter((c) => c.type === "repeater");

  if (convertible.length === 0) return null;

  const usedKeys = new Set<string>();
  const columns: RepeaterColumn[] = convertible.map((child, idx) => ({
    id: generateId(),
    key: deriveUniqueColumnKey(child.label || `Field ${idx + 1}`, usedKeys, idx + 1),
    label: child.label || `Column ${idx + 1}`,
    type: mapFieldTypeToRepeaterColumnType(child.type),
    placeholder: child.placeholder,
    required: child.required,
    options: CHOICE_TYPES.includes(child.type) ? cloneOptions(child.options) : undefined,
    accessPolicy: child.accessPolicy ? { ...child.accessPolicy } : undefined,
    sourceFieldId: child.id,
  }));

  const sectionTitle = header.sectionTitle || header.label || "Repeatable Section";
  const repeaterFieldId = generateId();
  const anyRequired = convertible.some((c) => c.required);

  const repeaterField: FormField = {
    id: repeaterFieldId,
    type: "repeater",
    label: options?.repeaterLabel?.trim() || sectionTitle,
    required: anyRequired,
    cols: 2,
    repeaterColumns: columns,
    minRows: 1,
    maxRows: 20,
    addButtonLabel: options?.addButtonLabel?.trim() || deriveAddButtonLabel(sectionTitle),
    accessPolicy: header.accessPolicy ? { ...header.accessPolicy } : undefined,
  };

  const nextFields: FormField[] = [
    ...fields.slice(0, bounds.start + 1),
    repeaterField,
    ...preservedNestedRepeaters,
    ...fields.slice(bounds.end),
  ];

  return {
    fields: nextFields,
    repeaterFieldId,
    columnsCreated: columns.length,
  };
}

/**
 * Reverse operation: unpacks a Repeater field's columns back into individual normal fields
 * inside its parent section, preserving labels, types, placeholders, options, required, and accessPolicy.
 */
export function unpackRepeaterToSectionFields(
  fields: FormField[],
  repeaterFieldId: string
): UnpackRepeaterResult | null {
  const idx = fields.findIndex((f) => f.id === repeaterFieldId && f.type === "repeater");
  if (idx < 0) return null;

  const repeater = fields[idx];
  if (!repeater) return null;

  const cols = repeater.repeaterColumns ?? [];
  if (cols.length === 0) return null;

  const expandedFields: FormField[] = cols.map((col) => {
    const fieldType = mapRepeaterColumnTypeToFieldType(col.type);
    const needsOptions = CHOICE_TYPES.includes(fieldType);
    return {
      id: generateId(),
      type: fieldType,
      label: col.label || col.key,
      placeholder: col.placeholder,
      required: Boolean(col.required),
      cols: fieldType === "textarea" ? 2 : 1,
      options: needsOptions ? cloneOptions(col.options) ?? buildDefaultOptions() : undefined,
      accessPolicy: col.accessPolicy
        ? { ...col.accessPolicy }
        : repeater.accessPolicy
        ? { ...repeater.accessPolicy }
        : undefined,
      condition: repeater.condition ? { ...repeater.condition } : undefined,
      visibilityCondition: repeater.visibilityCondition,
    };
  });

  const nextFields = [
    ...fields.slice(0, idx),
    ...expandedFields,
    ...fields.slice(idx + 1),
  ];

  return {
    fields: nextFields,
    firstFieldId: expandedFields[0]?.id ?? null,
    fieldsCreated: expandedFields.length,
  };
}
