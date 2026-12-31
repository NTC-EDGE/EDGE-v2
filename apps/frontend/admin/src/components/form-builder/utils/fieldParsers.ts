import {
  ConditionalAction,
  ConditionalBehaviorRule,
  ConditionCombinator,
  FieldAccessMode,
  FieldAccessPolicy,
  FieldCondition,
  FieldOption,
  FieldVariantOverride,
  LinkedServiceItem,
  RepeaterColumn,
  RepeaterColumnCondition,
  RepeaterColumnType,
  SectionRepeatConfig,
} from "../types";
import { generateId, isRecord, normalizeFieldType } from "./fieldDefaults";

export function parseSectionRepeatConfig(raw: unknown): SectionRepeatConfig | undefined {
  if (!isRecord(raw)) return undefined;
  const enabled = raw["enabled"] === true;
  if (!enabled) return undefined;

  const minInstances =
    typeof raw["minInstances"] === "number" && Number.isFinite(raw["minInstances"]) && raw["minInstances"] >= 1
      ? Math.floor(raw["minInstances"])
      : 1;
  const maxInstances =
    typeof raw["maxInstances"] === "number" && Number.isFinite(raw["maxInstances"]) && raw["maxInstances"] >= minInstances
      ? Math.floor(raw["maxInstances"])
      : 20;
  const addButtonLabel =
    typeof raw["addButtonLabel"] === "string" && raw["addButtonLabel"].trim().length > 0
      ? raw["addButtonLabel"].trim()
      : undefined;

  return {
    enabled: true,
    minInstances,
    maxInstances,
    addButtonLabel,
  };
}

export function parseFieldAccessPolicy(raw: unknown): FieldAccessPolicy | undefined {
  if (!isRecord(raw)) return undefined;
  const rawMode = typeof raw["mode"] === "string" ? raw["mode"].trim().toLowerCase() : "";
  let mode: FieldAccessMode | undefined;
  if (rawMode === "client_editable") mode = "client_editable";
  else if (rawMode === "client_readonly") mode = "client_readonly";
  else if (rawMode === "evaluator_only") mode = "evaluator_only";
  else if (rawMode === "readonly_all") mode = "readonly_all";
  if (!mode) return undefined;

  const clientDisabledNotice =
    typeof raw["clientDisabledNotice"] === "string" && raw["clientDisabledNotice"].trim().length > 0
      ? raw["clientDisabledNotice"].trim()
      : undefined;
  const requiredForEvaluator =
    typeof raw["requiredForEvaluator"] === "boolean" ? raw["requiredForEvaluator"] : undefined;

  return {
    mode,
    clientDisabledNotice,
    requiredForEvaluator,
  };
}

export function parseRepeaterColumnType(rawType: unknown): RepeaterColumnType {
  if (typeof rawType !== "string") return "text";
  const t = rawType.toLowerCase().trim();
  if (t === "textarea") return "textarea";
  if (t === "number") return "number";
  if (t === "email") return "email";
  if (t === "phone" || t === "tel") return "phone";
  if (t === "date") return "date";
  if (t === "time") return "time";
  if (t === "select" || t === "dropdown") return "select";
  if (t === "radio") return "radio";
  if (t === "checkbox") return "checkbox";
  if (t === "file") return "file";
  if (t === "equipments") return "equipments";
  if (t === "serials") return "serials";
  return "text";
}

export function parseFieldVariantOverrides(
  raw: unknown
): Record<string, FieldVariantOverride> | undefined {
  if (!isRecord(raw)) return undefined;
  const map: Record<string, FieldVariantOverride> = {};
  for (const [variantKey, entry] of Object.entries(raw)) {
    if (!isRecord(entry) || !variantKey.trim()) continue;
    const ov: FieldVariantOverride = {};
    if (typeof entry["label"] === "string" && entry["label"].trim().length > 0) {
      ov.label = entry["label"];
    }
    if (typeof entry["type"] === "string" && entry["type"].trim().length > 0) {
      ov.type = normalizeFieldType(entry["type"]);
    }
    if (typeof entry["required"] === "boolean") {
      ov.required = entry["required"];
    }
    if (typeof entry["placeholder"] === "string") {
      ov.placeholder = entry["placeholder"];
    }
    const rawOvDefault =
      typeof entry["defaultValue"] === "string"
        ? entry["defaultValue"]
        : typeof entry["standardValue"] === "string"
        ? entry["standardValue"]
        : undefined;
    if (rawOvDefault !== undefined && rawOvDefault.length > 0) {
      ov.defaultValue = rawOvDefault;
    }
    if (typeof entry["helpText"] === "string") {
      ov.helpText = entry["helpText"];
    }
    const parsedOpts = parseFieldOptions(entry["options"]);
    if (parsedOpts && parsedOpts.length > 0) {
      ov.options = parsedOpts;
    }
    const parsedPolicy = parseFieldAccessPolicy(entry["accessPolicy"]);
    if (parsedPolicy) {
      ov.accessPolicy = parsedPolicy;
    }
    const parsedCols = parseRepeaterColumns(entry["repeaterColumns"]);
    if (parsedCols && parsedCols.length > 0) {
      ov.repeaterColumns = parsedCols;
    }
    if (typeof entry["addButtonLabel"] === "string") {
      ov.addButtonLabel = entry["addButtonLabel"];
    }
    if (typeof entry["minRows"] === "number") {
      ov.minRows = entry["minRows"];
    }
    if (typeof entry["maxRows"] === "number") {
      ov.maxRows = entry["maxRows"];
    }
    if (
      ov.label !== undefined ||
      ov.type !== undefined ||
      ov.required !== undefined ||
      ov.placeholder !== undefined ||
      ov.defaultValue !== undefined ||
      ov.helpText !== undefined ||
      ov.options !== undefined ||
      ov.accessPolicy !== undefined ||
      ov.repeaterColumns !== undefined ||
      ov.addButtonLabel !== undefined ||
      ov.minRows !== undefined ||
      ov.maxRows !== undefined
    ) {
      map[variantKey] = ov;
    }
  }
  return Object.keys(map).length > 0 ? map : undefined;
}

export function parseFormMetadata(raw: unknown): {
  description?: string;
  linkedServices?: LinkedServiceItem[];
  linkedVariants?: string[];
} | undefined {
  if (!isRecord(raw)) return undefined;
  const description = typeof raw["description"] === "string" ? raw["description"] : undefined;
  let linkedServices: LinkedServiceItem[] | undefined = undefined;
  if (Array.isArray(raw["linkedServices"])) {
    const list: LinkedServiceItem[] = [];
    for (const item of raw["linkedServices"]) {
      if (isRecord(item) && typeof item["id"] === "string" && typeof item["name"] === "string") {
        list.push({
          id: item["id"],
          name: item["name"],
          code: typeof item["code"] === "string" ? item["code"] : undefined,
          categoryName: typeof item["categoryName"] === "string" ? item["categoryName"] : undefined,
        });
      }
    }
    if (list.length > 0) linkedServices = list;
  }
  let linkedVariants: string[] | undefined = undefined;
  if (Array.isArray(raw["linkedVariants"])) {
    const vars = raw["linkedVariants"].filter((v): v is string => typeof v === "string" && v.trim().length > 0);
    if (vars.length > 0) linkedVariants = vars;
  }
  if (!description && !linkedServices && !linkedVariants) return undefined;
  return { description, linkedServices, linkedVariants };
}

export function parseFieldOptions(rawList: unknown): FieldOption[] | undefined {
  if (!Array.isArray(rawList) || rawList.length === 0) return undefined;
  const result: FieldOption[] = [];
  for (let i = 0; i < rawList.length; i++) {
    const item = rawList[i];
    if (typeof item === "string") {
      const trimmed = item.trim();
      if (trimmed.length > 0) {
        result.push({ id: `opt-${i + 1}-${generateId().slice(0, 4)}`, label: trimmed, value: trimmed });
      }
    } else if (isRecord(item)) {
      const rawLabel = item["label"];
      const rawVal = item["value"];
      const rawId = item["id"];
      let label = typeof rawLabel === "string" ? rawLabel : typeof rawVal === "string" ? rawVal : `Option ${i + 1}`;
      let val = typeof rawVal === "string" ? rawVal : label;
      const isDefaultLabel = /^option\s*\d+$/i.test(label.trim());
      const isDefaultVal = /^option[_\s]*\d+$/i.test(val.trim());
      if (isDefaultLabel && val.trim().length > 0 && !isDefaultVal) {
        label = val;
      } else if (isDefaultVal && label.trim().length > 0 && !isDefaultLabel) {
        val = label;
      }
      const id = typeof rawId === "string" && rawId.length > 0 ? rawId : `opt-${i + 1}-${generateId().slice(0, 4)}`;
      result.push({ id, label, value: val });
    } else if (typeof item === "number" || typeof item === "boolean") {
      const str = String(item);
      result.push({ id: `opt-${i + 1}-${generateId().slice(0, 4)}`, label: str, value: str });
    }
  }
  return result.length > 0 ? result : undefined;
}

function parseRepeaterColumnCondition(raw: unknown): RepeaterColumnCondition | undefined {
  if (!isRecord(raw)) return undefined;
  const columnKey = typeof raw["columnKey"] === "string" ? raw["columnKey"].trim() : "";
  if (columnKey.length === 0) return undefined;
  const operator = normalizeDependencyOperator(raw["operator"]);
  const value = typeof raw["value"] === "string" ? raw["value"] : undefined;
  return { columnKey, operator, value };
}

export function parseRepeaterColumns(rawColumns: unknown): RepeaterColumn[] | undefined {
  if (!Array.isArray(rawColumns) || rawColumns.length === 0) return undefined;
  const result: RepeaterColumn[] = [];
  for (let i = 0; i < rawColumns.length; i++) {
    const col = rawColumns[i];
    if (isRecord(col)) {
      const key = typeof col["key"] === "string" ? col["key"] : `col_${i + 1}`;
      const label = typeof col["label"] === "string" ? col["label"] : key;
      const type = parseRepeaterColumnType(col["type"]);
      const placeholder = typeof col["placeholder"] === "string" ? col["placeholder"] : undefined;
      const rawDefaultVal =
        typeof col["defaultValue"] === "string"
          ? col["defaultValue"]
          : typeof col["standardValue"] === "string"
          ? col["standardValue"]
          : undefined;
      const defaultValue = rawDefaultVal !== undefined && rawDefaultVal.length > 0 ? rawDefaultVal : undefined;
      const required = typeof col["required"] === "boolean" ? col["required"] : false;
      const options = parseFieldOptions(col["options"]);
      const accessPolicy = parseFieldAccessPolicy(col["accessPolicy"]);
      const sourceFieldId = typeof col["sourceFieldId"] === "string" ? col["sourceFieldId"] : undefined;
      const sourceFieldKey = typeof col["sourceFieldKey"] === "string" ? col["sourceFieldKey"] : undefined;
      const condition = parseRepeaterColumnCondition(col["condition"]);
      const branchSectionTitle =
        typeof col["branchSectionTitle"] === "string" && col["branchSectionTitle"].trim().length > 0
          ? col["branchSectionTitle"].trim()
          : undefined;
      const id = typeof col["id"] === "string" && col["id"].length > 0 ? col["id"] : `col-${i + 1}`;
      result.push({
        id,
        key,
        label,
        type,
        placeholder,
        defaultValue,
        required,
        options,
        accessPolicy,
        sourceFieldId,
        sourceFieldKey,
        condition,
        branchSectionTitle,
      });
    }
  }
  return result.length > 0 ? result : undefined;
}

function normalizeDependencyOperator(
  rawOp: unknown
): "equals" | "not_equals" | "contains" | "is_empty" | "is_not_empty" {
  if (typeof rawOp !== "string") return "equals";
  const op = rawOp.toLowerCase().trim();
  if (op === "not_equals" || op === "notequals") return "not_equals";
  if (op === "contains") return "contains";
  if (op === "is_empty" || op === "isempty") return "is_empty";
  if (op === "is_not_empty" || op === "notempty") return "is_not_empty";
  return "equals";
}

function mapDependencyRecords(rawList: unknown[]): NonNullable<FieldCondition["fieldDependencies"]> {
  return rawList
    .filter(isRecord)
    .map((dep) => {
      const explicitKey =
        typeof dep["fieldKey"] === "string" && dep["fieldKey"].trim().length > 0
          ? dep["fieldKey"].trim()
          : undefined;
      const explicitId =
        typeof dep["fieldId"] === "string" && dep["fieldId"].trim().length > 0
          ? dep["fieldId"].trim()
          : undefined;
      const fallbackField =
        typeof dep["field"] === "string" && dep["field"].trim().length > 0
          ? dep["field"].trim()
          : undefined;
      const resolvedKey = explicitKey ?? explicitId ?? fallbackField ?? "";
      return {
        fieldKey: resolvedKey,
        ...(explicitKey === undefined && explicitId !== undefined ? { fieldId: explicitId } : {}),
        operator: normalizeDependencyOperator(dep["operator"]),
        value: typeof dep["value"] === "string" ? dep["value"] : undefined,
      };
    })
    .filter((d) => d.fieldKey.length > 0);
}

function collectDistinctStrings(valRecord: Record<string, unknown>, keys: string[]): string[] {
  const list: string[] = [];
  for (const key of keys) {
    const val = valRecord[key];
    if (typeof val === "string" && val.trim().length > 0) {
      if (!list.includes(val)) list.push(val);
    } else if (Array.isArray(val)) {
      for (const item of val) {
        if (typeof item === "string" && !list.includes(item)) list.push(item);
      }
    }
  }
  return list;
}

export function parseFieldCondition(val: unknown): FieldCondition | undefined {
  let targetVal: unknown = val;
  if (typeof targetVal === "string") {
    const trimmed = targetVal.trim();
    if (!trimmed.startsWith("{")) return undefined;
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (!isRecord(parsed)) return undefined;
      targetVal = parsed;
    } catch {
      return undefined;
    }
  }
  if (!isRecord(targetVal)) return undefined;
  const valRecord = targetVal;

  const serviceCodes = Array.isArray(valRecord["serviceCodes"])
    ? valRecord["serviceCodes"].filter((s): s is string => typeof s === "string")
    : undefined;
  const services = Array.isArray(valRecord["services"])
    ? valRecord["services"].filter((s): s is string => typeof s === "string")
    : undefined;
  const appTypesList = collectDistinctStrings(valRecord, ["applicationTypes", "variantDescription"]);
  const variantsList = collectDistinctStrings(valRecord, ["variants", "variantType"]);
  const excludedVariantsList = collectDistinctStrings(valRecord, ["excludedVariants"]);
  const elements = Array.isArray(valRecord["elements"])
    ? valRecord["elements"].filter((s): s is string => typeof s === "string")
    : undefined;

  let applicantTypes: ("individual" | "company")[] | undefined = undefined;
  if (Array.isArray(valRecord["applicantTypes"])) {
    const filtered = valRecord["applicantTypes"].filter(
      (s): s is "individual" | "company" => s === "individual" || s === "company"
    );
    if (filtered.length > 0) applicantTypes = filtered;
  } else if (valRecord["applicantType"] === "individual" || valRecord["applicantType"] === "company") {
    applicantTypes = [valRecord["applicantType"]];
  }

  let fieldDependencies: FieldCondition["fieldDependencies"] = undefined;
  if (Array.isArray(valRecord["fieldDependencies"])) {
    const mapped = mapDependencyRecords(valRecord["fieldDependencies"]);
    if (mapped.length > 0) fieldDependencies = mapped;
  } else if (valRecord["dependsOn"] !== undefined && valRecord["dependsOn"] !== null) {
    const rawDep = valRecord["dependsOn"];
    const mapped = mapDependencyRecords(Array.isArray(rawDep) ? rawDep : [rawDep]);
    if (mapped.length > 0) fieldDependencies = mapped;
  } else if (
    (typeof valRecord["fieldKey"] === "string" && valRecord["fieldKey"].trim().length > 0) ||
    (typeof valRecord["field"] === "string" && valRecord["field"].trim().length > 0)
  ) {
    const target =
      typeof valRecord["fieldKey"] === "string" && valRecord["fieldKey"].trim().length > 0
        ? valRecord["fieldKey"].trim()
        : typeof valRecord["field"] === "string"
        ? valRecord["field"].trim()
        : "";
    fieldDependencies = [
      {
        fieldKey: target,
        operator: normalizeDependencyOperator(valRecord["operator"]),
        value: typeof valRecord["value"] === "string" ? valRecord["value"] : undefined,
      },
    ];
  }

  const rawCombinator = typeof valRecord["combinator"] === "string" ? valRecord["combinator"].toUpperCase() : "";
  const combinator: ConditionCombinator | undefined =
    rawCombinator === "OR" ? "OR" : rawCombinator === "AND" ? "AND" : undefined;

  let behaviorRules: ConditionalBehaviorRule[] | undefined = undefined;
  if (Array.isArray(valRecord["behaviorRules"])) {
    const parsedRules: ConditionalBehaviorRule[] = [];
    for (let i = 0; i < valRecord["behaviorRules"].length; i++) {
      const item = valRecord["behaviorRules"][i];
      if (!isRecord(item)) continue;
      const rawAct = typeof item["action"] === "string" ? item["action"].trim().toLowerCase() : "";
      let action: ConditionalAction | undefined;
      if (rawAct === "show") action = "show";
      else if (rawAct === "hide") action = "hide";
      else if (rawAct === "disable_on_client") action = "disable_on_client";
      else if (rawAct === "evaluator_only") action = "evaluator_only";
      else if (rawAct === "require_on_client") action = "require_on_client";
      if (!action) continue;

      const ruleCombRaw = typeof item["combinator"] === "string" ? item["combinator"].toUpperCase() : "";
      const ruleCombinator: ConditionCombinator | undefined =
        ruleCombRaw === "OR" ? "OR" : ruleCombRaw === "AND" ? "AND" : undefined;
      const ruleVars = collectDistinctStrings(item, ["variants"]);
      const ruleAppTypes = Array.isArray(item["applicantTypes"])
        ? item["applicantTypes"].filter(
            (s): s is "individual" | "company" => s === "individual" || s === "company"
          )
        : undefined;
      const ruleDeps = Array.isArray(item["fieldDependencies"])
        ? mapDependencyRecords(item["fieldDependencies"])
        : undefined;
      const noticeText =
        typeof item["noticeText"] === "string" && item["noticeText"].trim().length > 0
          ? item["noticeText"].trim()
          : undefined;
      const id = typeof item["id"] === "string" && item["id"].length > 0 ? item["id"] : `rule-${i + 1}-${generateId().slice(0, 4)}`;

      parsedRules.push({
        id,
        action,
        combinator: ruleCombinator,
        variants: ruleVars.length > 0 ? ruleVars : undefined,
        applicantTypes: ruleAppTypes && ruleAppTypes.length > 0 ? ruleAppTypes : undefined,
        fieldDependencies: ruleDeps && ruleDeps.length > 0 ? ruleDeps : undefined,
        noticeText,
      });
    }
    if (parsedRules.length > 0) behaviorRules = parsedRules;
  }

  return {
    serviceCodes: serviceCodes && serviceCodes.length > 0 ? serviceCodes : undefined,
    services: services && services.length > 0 ? services : undefined,
    applicationTypes: appTypesList.length > 0 ? appTypesList : undefined,
    variants: variantsList.length > 0 ? variantsList : undefined,
    excludedVariants: excludedVariantsList.length > 0 ? excludedVariantsList : undefined,
    elements: elements && elements.length > 0 ? elements : undefined,
    applicantTypes,
    combinator,
    fieldDependencies,
    behaviorRules,
  };
}
