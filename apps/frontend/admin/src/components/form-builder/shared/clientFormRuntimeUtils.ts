import { ConnectedFieldOptionDto, FormDto, FormFieldDto, FormSectionDto } from "@edge/api";
import {
  isRepeaterColumnVisible,
  pruneHiddenRepeaterRowValues,
} from "../utils/fieldConversions";
import { RepeaterColumn, RepeaterColumnCondition, RepeaterColumnType } from "../types";

export interface ParsedFieldMeta {
  cols: 1 | 2;
  placeholder?: string;
  defaultValue?: string;
  helpText?: string;
  min?: number;
  max?: number;
  minRows: number;
  maxRows: number;
  addButtonLabel?: string;
  options: ConnectedFieldOptionDto[];
  repeaterColumns: RepeaterColumn[];
  isEvaluatorOnly: boolean;
}

export interface SimulatorRepeaterRow {
  id: string;
  values: Record<string, string>;
}

interface ParsedDependencyRule {
  fieldId?: string;
  fieldKey?: string;
  fieldLabel?: string;
  operator: string;
  value?: unknown;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseJsonSafe(raw: string | null | undefined): unknown {
  if (!raw || raw.trim().length === 0) return null;
  try {
    let parsed: unknown = JSON.parse(raw.trim());
    if (
      typeof parsed === "string" &&
      (parsed.trim().startsWith("{") || parsed.trim().startsWith("["))
    ) {
      parsed = JSON.parse(parsed.trim());
    }
    return parsed;
  } catch {
    return null;
  }
}

function parseColumnType(raw: unknown): RepeaterColumnType {
  if (typeof raw !== "string") return "text";
  switch (raw.trim().toLowerCase()) {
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

function normalizeOptionItem(item: unknown, idx: number): ConnectedFieldOptionDto | null {
  if (item === null || item === undefined) return null;
  if (typeof item === "string") {
    const trimmed = item.trim();
    return trimmed.length > 0 ? { id: `opt-${idx}`, label: trimmed, value: trimmed } : null;
  }
  if (typeof item === "number" || typeof item === "boolean") {
    const str = String(item);
    return { id: `opt-${idx}`, label: str, value: str };
  }
  if (isRecord(item)) {
    const rawId = typeof item.id === "string" ? item.id.trim() : undefined;
    const rawLabel =
      typeof item.label === "string"
        ? item.label.trim()
        : typeof item.name === "string"
        ? item.name.trim()
        : "";
    const rawValue = typeof item.value === "string" ? item.value.trim() : "";
    const label = rawLabel.length > 0 ? rawLabel : rawValue;
    const value = rawValue.length > 0 ? rawValue : rawLabel;
    if (label.length > 0 || value.length > 0) {
      return {
        id: rawId && rawId.length > 0 ? rawId : `opt-${idx}`,
        label: label.length > 0 ? label : value,
        value: value.length > 0 ? value : label,
      };
    }
  }
  return null;
}

function parseRepeaterColumnCondition(raw: unknown): RepeaterColumnCondition | undefined {
  if (!isRecord(raw)) return undefined;
  const colKey = typeof raw.columnKey === "string" ? raw.columnKey.trim() : "";
  if (colKey.length === 0) return undefined;
  const rawOp = typeof raw.operator === "string" ? raw.operator.trim().toLowerCase() : "equals";
  const operator: RepeaterColumnCondition["operator"] =
    rawOp === "not_equals" ||
    rawOp === "contains" ||
    rawOp === "is_empty" ||
    rawOp === "is_not_empty"
      ? rawOp
      : "equals";
  const value = typeof raw.value === "string" ? raw.value : undefined;
  return { columnKey: colKey, operator, value };
}

export function parseClientFieldMeta(field: FormFieldDto): ParsedFieldMeta {
  const parsed = parseJsonSafe(field.validationRules);
  let cols: 1 | 2 = 1;
  let placeholder: string | undefined;
  let defaultValue: string | undefined;
  let helpText: string | undefined;
  let min: number | undefined;
  let max: number | undefined;
  let minRows = 1;
  let maxRows = 50;
  let addButtonLabel: string | undefined;
  let isEvaluatorOnly = false;
  const options: ConnectedFieldOptionDto[] = [];
  const repeaterColumns: RepeaterColumn[] = [];

  if (isRecord(parsed)) {
    if (parsed.cols === 2) cols = 2;
    if (typeof parsed.placeholder === "string" && parsed.placeholder.trim().length > 0) {
      placeholder = parsed.placeholder.trim();
    }
    const rawDefault =
      typeof parsed.defaultValue === "string"
        ? parsed.defaultValue
        : typeof parsed.standardValue === "string"
        ? parsed.standardValue
        : undefined;
    if (rawDefault !== undefined && rawDefault.length > 0) {
      defaultValue = rawDefault;
    }
    if (typeof parsed.helpText === "string" && parsed.helpText.trim().length > 0) {
      helpText = parsed.helpText.trim();
    }
    if (typeof parsed.min === "number") min = parsed.min;
    if (typeof parsed.max === "number") max = parsed.max;
    if (typeof parsed.minRows === "number" && parsed.minRows >= 1) minRows = parsed.minRows;
    if (typeof parsed.maxRows === "number" && parsed.maxRows >= 1) maxRows = parsed.maxRows;
    if (typeof parsed.addButtonLabel === "string" && parsed.addButtonLabel.trim().length > 0) {
      addButtonLabel = parsed.addButtonLabel.trim();
    }
    if (isRecord(parsed.accessPolicy) && parsed.accessPolicy.mode === "evaluator_only") {
      isEvaluatorOnly = true;
    }

    if (Array.isArray(parsed.options)) {
      for (let i = 0; i < parsed.options.length; i++) {
        const norm = normalizeOptionItem(parsed.options[i], i);
        if (norm !== null) options.push(norm);
      }
    }

    if (Array.isArray(parsed.repeaterColumns)) {
      for (let i = 0; i < parsed.repeaterColumns.length; i++) {
        const rawCol = parsed.repeaterColumns[i];
        if (!isRecord(rawCol)) continue;
        const key = typeof rawCol.key === "string" ? rawCol.key.trim() : "";
        if (key.length === 0) continue;
        const label =
          typeof rawCol.label === "string" && rawCol.label.trim().length > 0
            ? rawCol.label.trim()
            : key;
        const colOptions: Array<{ id: string; label: string; value: string }> = [];
        if (Array.isArray(rawCol.options)) {
          for (let j = 0; j < rawCol.options.length; j++) {
            const norm = normalizeOptionItem(rawCol.options[j], j);
            if (norm !== null) {
              colOptions.push({
                id: norm.id ?? `copt-${j}`,
                label: norm.label,
                value: norm.value,
              });
            }
          }
        }
        const colDefault =
          typeof rawCol.defaultValue === "string"
            ? rawCol.defaultValue
            : typeof rawCol.standardValue === "string"
            ? rawCol.standardValue
            : undefined;
        const colPlaceholder =
          typeof rawCol.placeholder === "string" ? rawCol.placeholder : undefined;
        const colAccessMode =
          isRecord(rawCol.accessPolicy) && typeof rawCol.accessPolicy.mode === "string"
            ? rawCol.accessPolicy.mode
            : undefined;

        repeaterColumns.push({
          id: typeof rawCol.id === "string" && rawCol.id.length > 0 ? rawCol.id : `col-${i + 1}`,
          key,
          label,
          type: parseColumnType(rawCol.type),
          required: Boolean(rawCol.required),
          placeholder: colPlaceholder,
          defaultValue: colDefault,
          options: colOptions.length > 0 ? colOptions : undefined,
          condition: parseRepeaterColumnCondition(rawCol.condition),
          accessPolicy:
            colAccessMode === "evaluator_only" ||
            colAccessMode === "client_readonly" ||
            colAccessMode === "readonly_all" ||
            colAccessMode === "client_editable"
              ? { mode: colAccessMode }
              : undefined,
        });
      }
    }
  } else if (Array.isArray(parsed)) {
    for (let i = 0; i < parsed.length; i++) {
      const norm = normalizeOptionItem(parsed[i], i);
      if (norm !== null) options.push(norm);
    }
  }

  // Fallback to DTO options if validationRules had none
  if (options.length === 0 && Array.isArray(field.options)) {
    for (let i = 0; i < field.options.length; i++) {
      const norm = normalizeOptionItem(field.options[i], i);
      if (norm !== null) options.push(norm);
    }
  }

  return {
    cols,
    placeholder,
    defaultValue,
    helpText,
    min,
    max,
    minRows,
    maxRows,
    addButtonLabel,
    options,
    repeaterColumns,
    isEvaluatorOnly,
  };
}

function extractValueTokens(rawVal: string): string[] {
  const trimmed = rawVal.trim();
  if (trimmed.length === 0) return [];
  if (trimmed.startsWith("[")) {
    const parsed = parseJsonSafe(trimmed);
    if (Array.isArray(parsed)) {
      const tokens: string[] = [];
      for (const item of parsed) {
        if (typeof item === "string" && item.trim().length > 0) {
          tokens.push(item.trim().toLowerCase());
        } else if (typeof item === "number" || typeof item === "boolean") {
          tokens.push(String(item).toLowerCase());
        }
      }
      return tokens;
    }
  }
  return trimmed
    .split(",")
    .map((p) => p.trim().toLowerCase())
    .filter((p) => p.length > 0);
}

function resolveDependencyActualValue(
  dep: ParsedDependencyRule,
  formValues: Record<string, string>,
  labelToFieldId: ReadonlyMap<string, string>
): string {
  const candidates = [dep.fieldKey, dep.fieldId, dep.fieldLabel];
  for (const candidate of candidates) {
    if (!candidate) continue;
    const direct = formValues[candidate];
    if (typeof direct === "string") return direct;
    const lower = candidate.trim().toLowerCase();
    for (const [k, v] of Object.entries(formValues)) {
      if (k.trim().toLowerCase() === lower) return v;
    }
    const mappedId = labelToFieldId.get(lower);
    if (mappedId !== undefined && typeof formValues[mappedId] === "string") {
      return formValues[mappedId];
    }
  }
  return "";
}

function evaluateSingleDep(
  dep: ParsedDependencyRule,
  formValues: Record<string, string>,
  labelToFieldId: ReadonlyMap<string, string>
): boolean {
  const rawParent = resolveDependencyActualValue(dep, formValues, labelToFieldId).trim();
  const parentLower = rawParent.toLowerCase();
  const parentTokens = extractValueTokens(rawParent);
  const op = dep.operator.trim().toLowerCase();

  if (op === "notempty" || op === "is_not_empty") return rawParent.length > 0;
  if (op === "isempty" || op === "is_empty") return rawParent.length === 0;

  if (op === "in" && Array.isArray(dep.value)) {
    return dep.value.some((item) => {
      const s = typeof item === "string" ? item.trim().toLowerCase() : String(item).trim().toLowerCase();
      return s.length > 0 && (parentLower === s || parentTokens.includes(s));
    });
  }

  const expected =
    typeof dep.value === "string"
      ? dep.value.trim().toLowerCase()
      : dep.value !== null && dep.value !== undefined
      ? String(dep.value).trim().toLowerCase()
      : "";

  if (op === "notequals" || op === "not_equals") {
    return expected.length === 0 || (parentLower !== expected && !parentTokens.includes(expected));
  }
  if (op === "contains") {
    return expected.length === 0 || parentLower.includes(expected);
  }
  // equals
  if (expected.length === 0) return true;
  return parentLower === expected || parentTokens.includes(expected);
}

export function evaluateBranchCondition(
  conditionJson: string | null | undefined,
  formValues: Record<string, string>,
  applicantType: "individual" | "company",
  labelToFieldId: ReadonlyMap<string, string>
): boolean {
  if (!conditionJson || conditionJson.trim().length === 0) return true;
  const parsed = parseJsonSafe(conditionJson);
  if (!isRecord(parsed)) return true;

  // Applicant type filter
  if (Array.isArray(parsed.applicantTypes) && parsed.applicantTypes.length > 0) {
    const allowed = parsed.applicantTypes
      .filter((t): t is string => typeof t === "string")
      .map((t) => t.trim().toLowerCase());
    if (allowed.length > 0 && !allowed.includes("all") && !allowed.includes(applicantType)) {
      return false;
    }
  }

  if (!Array.isArray(parsed.fieldDependencies) || parsed.fieldDependencies.length === 0) {
    return true;
  }

  const deps: ParsedDependencyRule[] = [];
  for (const item of parsed.fieldDependencies) {
    if (!isRecord(item)) continue;
    deps.push({
      fieldId: typeof item.fieldId === "string" ? item.fieldId.trim() : undefined,
      fieldKey: typeof item.fieldKey === "string" ? item.fieldKey.trim() : undefined,
      fieldLabel: typeof item.fieldLabel === "string" ? item.fieldLabel.trim() : undefined,
      operator: typeof item.operator === "string" ? item.operator : "equals",
      value: item.value,
    });
  }
  if (deps.length === 0) return true;

  const rawCombinator = typeof parsed.combinator === "string" ? parsed.combinator.trim().toUpperCase() : "";
  if (rawCombinator === "OR") {
    return deps.some((d) => evaluateSingleDep(d, formValues, labelToFieldId));
  }
  if (rawCombinator === "AND") {
    return deps.every((d) => evaluateSingleDep(d, formValues, labelToFieldId));
  }

  // Unspecified combinator: group multiple `equals` dependencies on the same parent field with OR
  const sameFieldEquals = new Map<string, ParsedDependencyRule[]>();
  const standalone: ParsedDependencyRule[] = [];
  for (const d of deps) {
    const opLower = d.operator.trim().toLowerCase();
    const targetKey = (d.fieldKey ?? d.fieldId ?? d.fieldLabel ?? "").trim().toLowerCase();
    if (opLower === "equals" && targetKey.length > 0) {
      const grp = sameFieldEquals.get(targetKey) ?? [];
      grp.push(d);
      sameFieldEquals.set(targetKey, grp);
    } else {
      standalone.push(d);
    }
  }

  for (const grp of sameFieldEquals.values()) {
    if (!grp.some((d) => evaluateSingleDep(d, formValues, labelToFieldId))) return false;
  }
  return standalone.every((d) => evaluateSingleDep(d, formValues, labelToFieldId));
}

export function buildLabelToFieldIdMap(formSchema: FormDto | null | undefined): Map<string, string> {
  const map = new Map<string, string>();
  if (!formSchema) return map;
  for (const sec of formSchema.sections) {
    for (const f of sec.fields) {
      if (typeof f.fieldKey === "string" && f.fieldKey.trim().length > 0) {
        map.set(f.fieldKey.trim().toLowerCase(), f.fieldId);
      }
      if (f.label.trim().length > 0) {
        map.set(f.label.trim().toLowerCase(), f.fieldId);
      }
    }
  }
  return map;
}

export function buildDefaultRepeaterRow(columns: ReadonlyArray<RepeaterColumn>): Record<string, string> {
  const vals: Record<string, string> = {};
  for (const col of columns) {
    if (typeof col.defaultValue === "string" && col.defaultValue.length > 0) {
      vals[col.key] = col.defaultValue;
    }
  }
  return vals;
}

export function parseSimulatorRepeaterRows(
  rawValue: string | undefined,
  minRows: number,
  columns: ReadonlyArray<RepeaterColumn>
): SimulatorRepeaterRow[] {
  const safeMin = Math.max(1, minRows);
  const parsed = parseJsonSafe(rawValue);
  if (Array.isArray(parsed) && parsed.length > 0) {
    return parsed.map((entry, idx) => {
      const values: Record<string, string> = {};
      let rowId = `row-${idx + 1}`;
      if (isRecord(entry)) {
        for (const [k, v] of Object.entries(entry)) {
          if (k === "__rowId" && typeof v === "string" && v.length > 0) {
            rowId = v;
          } else if (k !== "__rowId") {
            values[k] = typeof v === "string" ? v : v !== null && v !== undefined ? String(v) : "";
          }
        }
      }
      return { id: rowId, values };
    });
  }

  return Array.from({ length: safeMin }, (_, i) => ({
    id: `row-${i + 1}`,
    values: buildDefaultRepeaterRow(columns),
  }));
}

export function serializeSimulatorRepeaterRows(rows: ReadonlyArray<SimulatorRepeaterRow>): string {
  return JSON.stringify(
    rows.map((r) => ({
      __rowId: r.id,
      ...r.values,
    }))
  );
}

export function buildInitialSimulatorValues(formSchema: FormDto | null | undefined): Record<string, string> {
  const initial: Record<string, string> = {};
  if (!formSchema) return initial;

  for (const sec of formSchema.sections) {
    for (const field of sec.fields) {
      const meta = parseClientFieldMeta(field);
      if (field.type.toLowerCase() === "repeater") {
        const defaultRows = parseSimulatorRepeaterRows(undefined, meta.minRows, meta.repeaterColumns);
        const hasAnyDefaults = defaultRows.some((r) => Object.keys(r.values).length > 0);
        if (hasAnyDefaults) {
          initial[field.fieldId] = serializeSimulatorRepeaterRows(defaultRows);
        }
      } else if (meta.defaultValue !== undefined && meta.defaultValue.length > 0) {
        initial[field.fieldId] = meta.defaultValue;
      }
    }
  }

  return initial;
}

export function isSimulatorSectionVisible(
  section: FormSectionDto,
  formValues: Record<string, string>,
  applicantType: "individual" | "company",
  labelToFieldId: ReadonlyMap<string, string>
): boolean {
  return evaluateBranchCondition(
    section.visibilityCondition,
    formValues,
    applicantType,
    labelToFieldId
  );
}

export function isSimulatorFieldVisible(
  field: FormFieldDto,
  formValues: Record<string, string>,
  applicantType: "individual" | "company",
  labelToFieldId: ReadonlyMap<string, string>
): boolean {
  if (field.type.toLowerCase() === "divider") return false;
  const meta = parseClientFieldMeta(field);
  if (meta.isEvaluatorOnly) return false;
  return evaluateBranchCondition(
    field.visibilityCondition,
    formValues,
    applicantType,
    labelToFieldId
  );
}

export function pruneSimulatorValuesByVisibility(
  formSchema: FormDto | null | undefined,
  formValues: Record<string, string>,
  applicantType: "individual" | "company"
): { visibleValues: Record<string, string>; hiddenLabels: string[] } {
  if (!formSchema) {
    return { visibleValues: { ...formValues }, hiddenLabels: [] };
  }

  const labelToFieldId = buildLabelToFieldIdMap(formSchema);
  const visibleValues: Record<string, string> = {};
  const hiddenLabels: string[] = [];

  for (const sec of formSchema.sections) {
    const secVisible = isSimulatorSectionVisible(sec, formValues, applicantType, labelToFieldId);
    for (const field of sec.fields) {
      const rawVal = formValues[field.fieldId];
      if (rawVal === undefined || rawVal.trim().length === 0) continue;

      const fieldVisible =
        secVisible && isSimulatorFieldVisible(field, formValues, applicantType, labelToFieldId);

      if (fieldVisible) {
        if (field.type.toLowerCase() === "repeater") {
          const meta = parseClientFieldMeta(field);
          const rows = parseSimulatorRepeaterRows(rawVal, meta.minRows, meta.repeaterColumns);
          const cleanedRows = rows
            .map((r) => ({
              id: r.id,
              values: pruneHiddenRepeaterRowValues(meta.repeaterColumns, r.values),
            }))
            .filter((r) => Object.values(r.values).some((v) => v.trim().length > 0));
          if (cleanedRows.length > 0) {
            visibleValues[field.fieldId] = serializeSimulatorRepeaterRows(cleanedRows);
          }
        } else {
          visibleValues[field.fieldId] = rawVal;
        }
      } else {
        hiddenLabels.push(field.label);
      }
    }
  }

  return { visibleValues, hiddenLabels };
}

export { isRepeaterColumnVisible, pruneHiddenRepeaterRowValues };
