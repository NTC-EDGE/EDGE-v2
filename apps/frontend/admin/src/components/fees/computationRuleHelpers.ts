export type RulePredicateSource = "signal" | "field";

export type RulePredicateOperator =
  | "equals"
  | "not_equals"
  | "in"
  | "contains"
  | "not_contains"
  | "gt"
  | "gte"
  | "lt"
  | "lte"
  | "between"
  | "is_empty"
  | "is_not_empty";

export interface RulePredicateItem {
  source: RulePredicateSource;
  key?: string;
  fieldId?: string;
  fieldKey?: string;
  columnKey?: string;
  operator: RulePredicateOperator;
  value?: string;
  values?: string[];
  min?: number;
  max?: number;
}

export interface ParsedRuleConditions {
  combinator: "AND" | "OR";
  predicates: RulePredicateItem[];
}

export interface FeeRateRow {
  code: string;
  amount: string;
}

export interface CanonicalSignalDef {
  key: string;
  label: string;
  options?: string[];
  numeric?: boolean;
}

export const CANONICAL_TECHNICAL_SIGNALS: readonly CanonicalSignalDef[] = [
  { key: "stationClass", label: "Station Class", options: ["FX", "FB", "FX/FB", "ML", "P", "RT"] },
  { key: "powerTier", label: "Power Tier", options: ["High", "Medium", "Low"] },
  { key: "powerWatts", label: "Power Output (Watts)", numeric: true },
  { key: "operationMode", label: "Operation Mode", options: ["Simplex", "Duplex", "Repeater"] },
  { key: "transmissionMode", label: "Transmission Mode", options: ["CW", "HF Telephony", "VHF Telephony"] },
  { key: "amateurClass", label: "Amateur Class", options: ["Class A", "Class B", "Class C", "Class D"] },
  { key: "modificationScope", label: "Modification Scope", options: ["Technical", "Administrative"] },
  { key: "bandwidthKHz", label: "Bandwidth (kHz)", numeric: true },
  { key: "spectrumAreaTier", label: "Spectrum Area Tier", options: ["Metro Manila / NCR", "Highly Urbanized City", "All Other Areas"] },
  { key: "frequencyBand", label: "Frequency Band", options: ["< 1 GHz", "1-3 GHz", "3-10 GHz", "> 10 GHz"] },
];

export const RULE_OPERATORS: readonly { value: RulePredicateOperator; label: string }[] = [
  { value: "equals", label: "Equals" },
  { value: "not_equals", label: "Not Equals" },
  { value: "in", label: "In List (comma-separated)" },
  { value: "contains", label: "Contains" },
  { value: "gte", label: ">= (Greater / Equal)" },
  { value: "lte", label: "<= (Less / Equal)" },
  { value: "between", label: "Between (Min–Max)" },
  { value: "is_not_empty", label: "Is Not Empty" },
  { value: "is_empty", label: "Is Empty" },
];

const VALID_OPERATORS: readonly RulePredicateOperator[] = [
  "equals",
  "not_equals",
  "in",
  "contains",
  "not_contains",
  "gt",
  "gte",
  "lt",
  "lte",
  "between",
  "is_empty",
  "is_not_empty",
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function parseOperator(raw: unknown): RulePredicateOperator {
  if (typeof raw === "string") {
    const lower = raw.trim().toLowerCase();
    for (const op of VALID_OPERATORS) {
      if (op === lower) return op;
    }
  }
  return "equals";
}

export function parseConditionsJson(rawJson: string | null | undefined): ParsedRuleConditions {
  if (!rawJson || rawJson.trim().length === 0) {
    return { combinator: "AND", predicates: [] };
  }

  try {
    const parsed: unknown = JSON.parse(rawJson);
    if (!isRecord(parsed)) {
      return { combinator: "AND", predicates: [] };
    }

    const comb =
      typeof parsed.combinator === "string" && parsed.combinator.trim().toUpperCase() === "OR"
        ? "OR"
        : "AND";

    const rawPreds = Array.isArray(parsed.predicates) ? parsed.predicates : [];
    const predicates: RulePredicateItem[] = [];

    for (const item of rawPreds) {
      if (!isRecord(item)) continue;
      const source: RulePredicateSource =
        typeof item.source === "string" && item.source.trim().toLowerCase() === "field"
          ? "field"
          : "signal";
      const key = typeof item.key === "string" ? item.key.trim() : undefined;
      const fieldId = typeof item.fieldId === "string" ? item.fieldId.trim() : undefined;
      const fieldKey = typeof item.fieldKey === "string" ? item.fieldKey.trim() : undefined;
      const columnKey = typeof item.columnKey === "string" ? item.columnKey.trim() : undefined;
      const operator = parseOperator(item.operator);
      const value =
        typeof item.value === "string"
          ? item.value
          : typeof item.value === "number"
          ? String(item.value)
          : undefined;
      const values = Array.isArray(item.values)
        ? item.values.filter((v): v is string => typeof v === "string" && v.trim().length > 0)
        : undefined;
      const min = typeof item.min === "number" ? item.min : undefined;
      const max = typeof item.max === "number" ? item.max : undefined;

      predicates.push({ source, key, fieldId, fieldKey, columnKey, operator, value, values, min, max });
    }

    return { combinator: comb, predicates };
  } catch {
    return { combinator: "AND", predicates: [] };
  }
}

export function serializeConditionsJson(parsed: ParsedRuleConditions): string {
  const cleanPredicates = parsed.predicates
    .filter((p) => (p.source === "field" ? Boolean(p.fieldKey || p.fieldId || p.key) : Boolean(p.key)))
    .map((p) => {
      const out: Record<string, unknown> = {
        source: p.source,
        operator: p.operator,
      };
      if (p.source === "field" && p.fieldKey) {
        out.fieldKey = p.fieldKey;
      }
      if (p.source === "field" && p.fieldId) {
        out.fieldId = p.fieldId;
      }
      if (p.source === "field" && p.columnKey && p.columnKey.trim().length > 0) {
        out.columnKey = p.columnKey.trim();
      }
      if (p.key) {
        out.key = p.key;
      }
      if (p.operator === "in") {
        const list =
          p.values && p.values.length > 0
            ? p.values
            : (p.value ?? "")
                .split(",")
                .map((s) => s.trim())
                .filter((s) => s.length > 0);
        out.values = list;
      } else if (p.operator === "between") {
        if (p.min !== undefined) out.min = p.min;
        if (p.max !== undefined) out.max = p.max;
      } else if (p.operator !== "is_empty" && p.operator !== "is_not_empty") {
        out.value = (p.value ?? "").trim();
      }
      return out;
    });

  if (cleanPredicates.length === 0) {
    return "{}";
  }

  return JSON.stringify({
    combinator: parsed.combinator,
    predicates: cleanPredicates,
  });
}

export function parseFeeRatesJson(rawJson: string | null | undefined): FeeRateRow[] {
  if (!rawJson || rawJson.trim().length === 0) return [];
  try {
    const parsed: unknown = JSON.parse(rawJson);
    if (!isRecord(parsed)) return [];
    const rows: FeeRateRow[] = [];
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === "number" || typeof v === "string") {
        rows.push({ code: k.trim().toUpperCase(), amount: String(v) });
      }
    }
    return rows;
  } catch {
    return [];
  }
}

export function serializeFeeRatesJson(rows: FeeRateRow[]): string {
  const obj: Record<string, number> = {};
  for (const row of rows) {
    const code = row.code.trim().toUpperCase();
    const num = Number(row.amount);
    if (code.length > 0 && Number.isFinite(num) && num >= 0) {
      obj[code] = num;
    }
  }
  return JSON.stringify(obj);
}

export function formatPredicateBadge(
  p: RulePredicateItem,
  fieldLabelMap?: ReadonlyMap<string, string>
): string {
  const baseLabel =
    p.source === "field" && (p.fieldKey || p.fieldId)
      ? (p.fieldKey ? fieldLabelMap?.get(p.fieldKey) ?? fieldLabelMap?.get(p.fieldKey.toLowerCase()) : undefined) ??
        (p.fieldId ? fieldLabelMap?.get(p.fieldId) : undefined) ??
        p.key ??
        p.fieldKey ??
        "Form Field"
      : CANONICAL_TECHNICAL_SIGNALS.find((s) => s.key === p.key)?.label ?? p.key ?? "Signal";
  const targetLabel =
    p.source === "field" && p.columnKey && p.columnKey.trim().length > 0
      ? `${baseLabel} → ${p.columnKey}`
      : baseLabel;

  if (p.operator === "is_empty") return `${targetLabel} is empty`;
  if (p.operator === "is_not_empty") return `${targetLabel} is set`;
  if (p.operator === "between") {
    return `${targetLabel} ${p.min ?? 0}–${p.max ?? "∞"}`;
  }
  if (p.operator === "in") {
    const vals = p.values && p.values.length > 0 ? p.values.join(" / ") : (p.value ?? "");
    return `${targetLabel} ∈ [${vals}]`;
  }
  const opSym =
    p.operator === "equals"
      ? "="
      : p.operator === "not_equals"
      ? "≠"
      : p.operator === "gte"
      ? "≥"
      : p.operator === "lte"
      ? "≤"
      : p.operator === "gt"
      ? ">"
      : p.operator === "lt"
      ? "<"
      : p.operator;
  return `${targetLabel} ${opSym} ${p.value ?? ""}`;
}
