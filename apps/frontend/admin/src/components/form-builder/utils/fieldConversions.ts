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
  isDefaultSection: boolean;
  convertibleFields: FormField[];
  skippedFields: Array<{ field: FormField; reason: string }>;
  externalDependencies: Array<{ dependentFieldLabel: string; targetFieldLabel: string }>;
  existingRepeaterCount: number;
  existingRepeaterId: string | null;
}

export interface SectionToRepeaterResult {
  fields: FormField[];
  repeaterFieldId: string;
  columnsCreated: number;
  usedStarterColumn: boolean;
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

function getSectionBounds(
  fields: FormField[],
  sectionHeaderId: string
): { start: number; end: number; isDefaultSection: boolean } | null {
  if (sectionHeaderId === "default-section") {
    let end = 0;
    while (end < fields.length && fields[end]?.type !== "section-header") {
      end++;
    }
    if (end === 0) return null;
    return { start: -1, end, isDefaultSection: true };
  }
  const start = fields.findIndex((f) => f.id === sectionHeaderId && f.type === "section-header");
  if (start < 0) return null;
  let end = start + 1;
  while (end < fields.length && fields[end]?.type !== "section-header") {
    end++;
  }
  return { start, end, isDefaultSection: false };
}

/**
 * Inspects a section before converting it to a Repeater so the Admin UI can display
 * an exact preview of columns, skipped non-scalar fields, and external dependency warnings.
 * Supports both explicit `section-header` sections (including empty sections) and `"default-section"`.
 */
export function analyzeSectionConversionImpact(
  fields: FormField[],
  sectionHeaderId: string
): SectionConversionAnalysis | null {
  const bounds = getSectionBounds(fields, sectionHeaderId);
  if (!bounds) return null;

  const header = bounds.isDefaultSection ? null : fields[bounds.start] ?? null;
  if (!bounds.isDefaultSection && !header) return null;

  const children = bounds.isDefaultSection
    ? fields.slice(0, bounds.end)
    : fields.slice(bounds.start + 1, bounds.end);
  const convertibleFields: FormField[] = [];
  const skippedFields: Array<{ field: FormField; reason: string }> = [];
  let existingRepeaterCount = 0;
  let existingRepeaterId: string | null = null;

  for (const child of children) {
    if (child.type === "divider") {
      skippedFields.push({ field: child, reason: "Visual divider" });
    } else if (child.type === "repeater") {
      existingRepeaterCount++;
      if (!existingRepeaterId) existingRepeaterId = child.id;
      skippedFields.push({ field: child, reason: "Already a repeater (nested repeaters are not flattened)" });
    } else {
      convertibleFields.push(child);
    }
  }

  const absorbedIds = new Set(convertibleFields.map((f) => f.id));
  const absorbedLabelsById = new Map(convertibleFields.map((f) => [f.id, f.label]));
  const externalDependencies: Array<{ dependentFieldLabel: string; targetFieldLabel: string }> = [];
  const sliceStart = bounds.isDefaultSection ? 0 : bounds.start;

  for (let i = 0; i < fields.length; i++) {
    if (i >= sliceStart && i < bounds.end) continue;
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
    sectionTitle: header ? header.sectionTitle || header.label || "Section" : "General Information",
    contractRequired: Boolean(header?.contractRequired),
    isDefaultSection: bounds.isDefaultSection,
    convertibleFields,
    skippedFields,
    externalDependencies,
    existingRepeaterCount,
    existingRepeaterId,
  };
}

/**
 * Converts a section into a Repeatable Section containing a Repeater Table:
 * - If the section has convertible normal fields, each field becomes a column in the Repeater Table.
 * - If the section is empty (0 convertible fields), inserts a starter Repeater Table with a default
 *   editable column so even brand-new empty sections can immediately become Repeatable Sections.
 * - Supports `"default-section"` by creating an explicit `"General Information"` section header.
 * - Preserves the parent `section-header` (`sectionKey`, `contractRequired`, `condition`,
 *   `accessPolicy`, `variantTitles`) and any existing nested repeaters intact.
 */
export function convertSectionToRepeater(
  fields: FormField[],
  sectionHeaderId: string,
  options?: { repeaterLabel?: string; addButtonLabel?: string }
): SectionToRepeaterResult | null {
  const bounds = getSectionBounds(fields, sectionHeaderId);
  if (!bounds) return null;

  const header = bounds.isDefaultSection ? null : fields[bounds.start] ?? null;
  if (!bounds.isDefaultSection && !header) return null;

  const children = bounds.isDefaultSection
    ? fields.slice(0, bounds.end)
    : fields.slice(bounds.start + 1, bounds.end);
  const convertible = children.filter((c) => c.type !== "divider" && c.type !== "repeater");
  const preservedNestedRepeaters = children.filter((c) => c.type === "repeater");

  const usedKeys = new Set<string>();
  const usedStarterColumn = convertible.length === 0;
  const columns: RepeaterColumn[] =
    convertible.length > 0
      ? convertible.map((child, idx) => ({
          id: generateId(),
          key: deriveUniqueColumnKey(child.label || `Field ${idx + 1}`, usedKeys, idx + 1),
          label: child.label || `Column ${idx + 1}`,
          type: mapFieldTypeToRepeaterColumnType(child.type),
          placeholder: child.placeholder,
          required: child.required,
          options: CHOICE_TYPES.includes(child.type) ? cloneOptions(child.options) : undefined,
          accessPolicy: child.accessPolicy ? { ...child.accessPolicy } : undefined,
          sourceFieldId: child.id,
        }))
      : [
          {
            id: generateId(),
            key: "item",
            label: "Item / Description",
            type: "text",
            placeholder: "Enter details...",
            required: false,
          },
        ];

  const sectionTitle = header
    ? header.sectionTitle || header.label || "Repeatable Section"
    : "General Information";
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
    accessPolicy: header?.accessPolicy ? { ...header.accessPolicy } : undefined,
  };

  if (bounds.isDefaultSection) {
    const newHeader: FormField = {
      id: generateId(),
      type: "section-header",
      label: sectionTitle,
      sectionTitle,
      required: false,
      cols: 2,
    };
    const nextFields: FormField[] = [
      newHeader,
      repeaterField,
      ...preservedNestedRepeaters,
      ...fields.slice(bounds.end),
    ];
    return {
      fields: nextFields,
      repeaterFieldId,
      columnsCreated: columns.length,
      usedStarterColumn,
    };
  }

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
    usedStarterColumn,
  };
}

export function enableRepeatableFormSection(
  fields: FormField[],
  sectionHeaderId: string,
  config?: {
    addButtonLabel?: string;
    minInstances?: number;
    maxInstances?: number;
  }
): { fields: FormField[]; headerId: string } | null {
  const minInstances = Math.max(1, Math.floor(config?.minInstances ?? 1));
  const maxInstances = Math.max(minInstances, Math.floor(config?.maxInstances ?? 20));

  if (sectionHeaderId === "default-section") {
    const title = "General Information";
    const addButtonLabel = config?.addButtonLabel?.trim() || `Add New ${title}`;
    const newHeader: FormField = {
      id: generateId(),
      type: "section-header",
      label: title,
      sectionTitle: title,
      required: false,
      cols: 2,
      repeatConfig: {
        enabled: true,
        minInstances,
        maxInstances,
        addButtonLabel,
      },
    };
    return { fields: [newHeader, ...fields], headerId: newHeader.id };
  }

  const headerIdx = fields.findIndex((f) => f.id === sectionHeaderId && f.type === "section-header");
  if (headerIdx < 0) return null;
  const header = fields[headerIdx];
  if (!header) return null;

  const title = header.sectionTitle || header.label || "Section";
  const addButtonLabel = config?.addButtonLabel?.trim() || `Add New ${title}`;

  const updatedHeader: FormField = {
    ...header,
    repeatConfig: {
      enabled: true,
      minInstances,
      maxInstances,
      addButtonLabel,
    },
  };

  return {
    fields: fields.map((f, idx) => (idx === headerIdx ? updatedHeader : f)),
    headerId: updatedHeader.id,
  };
}

/**
 * Creates a true Repeatable Form Section: a `section-header` with `repeatConfig.enabled = true`
 * followed by normal editable starter form fields so admins can add ANY field types (text,
 * dropdown, radio, checkbox, date, file, etc.) and clients can fill out multiple full section
 * cards with distinct values!
 */
export function createRepeatableSectionBlock(options?: {
  title?: string;
  selectedVariant?: string;
}): { headerField: FormField; starterFields: FormField[] } {
  const title = options?.title?.trim() || "Repeatable Section";
  const variantScope =
    options?.selectedVariant && options.selectedVariant !== "ALL"
      ? {
          condition: { variants: [options.selectedVariant] },
          visibilityCondition: JSON.stringify({ variants: [options.selectedVariant] }),
        }
      : {};

  const headerField: FormField = {
    id: generateId(),
    type: "section-header",
    label: title,
    sectionTitle: title,
    required: false,
    cols: 2,
    repeatConfig: {
      enabled: true,
      minInstances: 1,
      maxInstances: 20,
      addButtonLabel: `Add New ${title}`,
    },
    ...variantScope,
  };

  const fieldPrefix =
    title.replace(/Repeatable|Section|Details|Information/gi, "").trim() || "Entry";

  const starterFields: FormField[] = [
    {
      id: generateId(),
      type: "text",
      label: `${fieldPrefix} Name`,
      placeholder: `Enter ${fieldPrefix.toLowerCase()} name...`,
      required: true,
      cols: 1,
      ...variantScope,
    },
    {
      id: generateId(),
      type: "text",
      label: "Details / Specification",
      placeholder: "Enter details...",
      required: false,
      cols: 1,
      ...variantScope,
    },
  ];

  return { headerField, starterFields };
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
