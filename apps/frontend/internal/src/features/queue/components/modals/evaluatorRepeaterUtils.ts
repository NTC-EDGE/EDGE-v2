export interface EvaluatorRepeaterOption {
  label: string;
  value: string;
}

export interface EvaluatorRepeaterColumnCondition {
  columnKey: string;
  operator: "equals" | "not_equals" | "contains" | "is_empty" | "is_not_empty";
  value?: string;
}

export interface EvaluatorRepeaterColumn {
  key: string;
  label: string;
  type: string;
  placeholder?: string;
  defaultValue?: string;
  required?: boolean;
  options?: EvaluatorRepeaterOption[];
  accessMode?: string;
  condition?: EvaluatorRepeaterColumnCondition;
}

export function isEvaluatorRepeaterColumnVisible(
  col: EvaluatorRepeaterColumn,
  allColumns: ReadonlyArray<EvaluatorRepeaterColumn>,
  row: Record<string, unknown>,
  visitedKeys: Set<string> = new Set()
): boolean {
  const cond = col.condition;
  if (!cond || !cond.columnKey) return true;
  if (visitedKeys.has(col.key)) return true;

  // Never hide a column that already holds a non-empty submitted value in this row
  const existingSelfVal = row[col.key];
  if (typeof existingSelfVal === "string" && existingSelfVal.trim().length > 0) {
    return true;
  }

  const nextVisited = new Set(visitedKeys);
  nextVisited.add(col.key);

  const parentCol = allColumns.find((c) => c.key === cond.columnKey);
  if (parentCol && !isEvaluatorRepeaterColumnVisible(parentCol, allColumns, row, nextVisited)) {
    return false;
  }

  const rawParent = row[cond.columnKey];
  const rawParentStr =
    typeof rawParent === "string"
      ? rawParent.trim()
      : rawParent !== null && rawParent !== undefined
      ? String(rawParent).trim()
      : "";
  const normParent = rawParentStr.toLowerCase();
  const normTarget = (cond.value ?? "").trim().toLowerCase();

  let multiParts: string[] = [];
  if (rawParentStr.startsWith("[")) {
    try {
      const parsedArr: unknown = JSON.parse(rawParentStr);
      if (Array.isArray(parsedArr)) {
        multiParts = parsedArr
          .map((item) => (typeof item === "string" ? item : String(item)).trim().toLowerCase())
          .filter(Boolean);
      }
    } catch {
      multiParts = normParent.split(",").map((p) => p.trim()).filter(Boolean);
    }
  } else {
    multiParts = normParent.split(",").map((p) => p.trim()).filter(Boolean);
  }

  if (cond.operator === "is_not_empty") {
    return rawParentStr.length > 0 && (rawParentStr.startsWith("[") ? multiParts.length > 0 : true);
  }
  if (cond.operator === "is_empty") {
    return rawParentStr.length === 0 || (rawParentStr.startsWith("[") && multiParts.length === 0);
  }
  if (cond.operator === "equals") {
    if (!normTarget) return true;
    return normParent === normTarget || multiParts.includes(normTarget);
  }
  if (cond.operator === "not_equals") {
    if (!normTarget) return true;
    return normParent !== normTarget && !multiParts.includes(normTarget);
  }
  if (cond.operator === "contains") {
    if (!normTarget) return true;
    return normParent.includes(normTarget) || multiParts.some((p) => p.includes(normTarget));
  }
  return true;
}

function isRecord(val: unknown): val is Record<string, unknown> {
  return typeof val === "object" && val !== null && !Array.isArray(val);
}

export function humanizeColumnKey(key: string): string {
  return key
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .replace(/\b\w/g, (ch) => ch.toUpperCase())
    .trim();
}

export function parseRepeaterRowsSafe(rawValue: string): {
  rows: Array<Record<string, unknown>>;
  isMalformed: boolean;
} {
  const trimmed = rawValue.trim();
  if (!trimmed) {
    return { rows: [], isMalformed: false };
  }
  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (Array.isArray(parsed)) {
      const normalized = parsed
        .filter((item): item is Record<string, unknown> => isRecord(item))
        .map((item) => ({ ...item }));
      return { rows: normalized, isMalformed: false };
    }
    if (isRecord(parsed)) {
      return { rows: [{ ...parsed }], isMalformed: false };
    }
    return { rows: [], isMalformed: true };
  } catch {
    return { rows: [], isMalformed: true };
  }
}

export function extractRepeaterColumnsFromRules(validationRules?: string | null): EvaluatorRepeaterColumn[] {
  if (!validationRules || !validationRules.trim().startsWith("{")) return [];
  try {
    const parsed: unknown = JSON.parse(validationRules.trim());
    if (!isRecord(parsed)) return [];
    const rawCols = Array.isArray(parsed["repeaterColumns"])
      ? parsed["repeaterColumns"]
      : Array.isArray(parsed["columns"])
      ? parsed["columns"]
      : [];

    const result: EvaluatorRepeaterColumn[] = [];
    for (let i = 0; i < rawCols.length; i++) {
      const col = rawCols[i];
      if (!isRecord(col)) continue;
      const key =
        typeof col["key"] === "string" && col["key"].trim().length > 0
          ? col["key"].trim()
          : `col_${i + 1}`;
      const label =
        typeof col["label"] === "string" && col["label"].trim().length > 0
          ? col["label"].trim()
          : humanizeColumnKey(key);
      const type = typeof col["type"] === "string" ? col["type"].toLowerCase().trim() : "text";
      const placeholder = typeof col["placeholder"] === "string" ? col["placeholder"] : undefined;
      const rawDefaultVal =
        typeof col["defaultValue"] === "string"
          ? col["defaultValue"]
          : typeof col["standardValue"] === "string"
          ? col["standardValue"]
          : undefined;
      const defaultValue = rawDefaultVal !== undefined && rawDefaultVal.length > 0 ? rawDefaultVal : undefined;
      const required = typeof col["required"] === "boolean" ? col["required"] : false;

      let options: EvaluatorRepeaterOption[] | undefined;
      if (Array.isArray(col["options"])) {
        const list: EvaluatorRepeaterOption[] = [];
        for (const opt of col["options"]) {
          if (typeof opt === "string" && opt.trim().length > 0) {
            list.push({ label: opt.trim(), value: opt.trim() });
          } else if (isRecord(opt)) {
            const lbl = typeof opt["label"] === "string" ? opt["label"] : typeof opt["value"] === "string" ? opt["value"] : "";
            const val = typeof opt["value"] === "string" ? opt["value"] : lbl;
            if (lbl.length > 0 || val.length > 0) {
              list.push({ label: lbl || val, value: val || lbl });
            }
          }
        }
        if (list.length > 0) options = list;
      }

      const rawPolicy = col["accessPolicy"];
      const accessMode =
        isRecord(rawPolicy) && typeof rawPolicy["mode"] === "string"
          ? rawPolicy["mode"].trim().toLowerCase()
          : undefined;

      let condition: EvaluatorRepeaterColumnCondition | undefined;
      const rawCond = col["condition"];
      if (isRecord(rawCond) && typeof rawCond["columnKey"] === "string" && rawCond["columnKey"].trim().length > 0) {
        const rawOp = typeof rawCond["operator"] === "string" ? rawCond["operator"].toLowerCase().trim() : "equals";
        const operator: EvaluatorRepeaterColumnCondition["operator"] =
          rawOp === "not_equals" || rawOp === "notequals"
            ? "not_equals"
            : rawOp === "contains"
            ? "contains"
            : rawOp === "is_empty" || rawOp === "isempty"
            ? "is_empty"
            : rawOp === "is_not_empty" || rawOp === "notempty"
            ? "is_not_empty"
            : "equals";
        condition = {
          columnKey: rawCond["columnKey"].trim(),
          operator,
          value: typeof rawCond["value"] === "string" ? rawCond["value"] : undefined,
        };
      }

      result.push({ key, label, type, placeholder, defaultValue, required, options, accessMode, condition });
    }
    return result;
  } catch {
    return [];
  }
}

export function extractFieldDefaultValueFromRules(
  validationRules?: string | null
): string | undefined {
  if (!validationRules || !validationRules.trim().startsWith("{")) return undefined;
  try {
    const parsed: unknown = JSON.parse(validationRules.trim());
    if (!isRecord(parsed)) return undefined;
    const raw =
      typeof parsed["defaultValue"] === "string"
        ? parsed["defaultValue"]
        : typeof parsed["standardValue"] === "string"
        ? parsed["standardValue"]
        : undefined;
    return raw !== undefined && raw.length > 0 ? raw : undefined;
  } catch {
    return undefined;
  }
}

export function hydrateRepeaterRowDefaults(
  rawValue: string,
  validationRules?: string | null
): string {
  const cols = extractRepeaterColumnsFromRules(validationRules);
  const colsWithDefaults = cols.filter(
    (c) => typeof c.defaultValue === "string" && c.defaultValue.length > 0
  );
  if (colsWithDefaults.length === 0) return rawValue;

  const parsed = parseRepeaterRowsSafe(rawValue);
  if (parsed.isMalformed || parsed.rows.length === 0) return rawValue;

  let changed = false;
  const hydratedRows = parsed.rows.map((row) => {
    let nextRow = row;
    for (const col of colsWithDefaults) {
      const existing = row[col.key];
      const isEmpty =
        existing === undefined ||
        existing === null ||
        (typeof existing === "string" && existing.trim().length === 0);
      if (isEmpty && col.defaultValue !== undefined) {
        if (nextRow === row) nextRow = { ...row };
        nextRow[col.key] = col.defaultValue;
        changed = true;
      }
    }
    return nextRow;
  });

  return changed ? serializeRepeaterRows(hydratedRows) : rawValue;
}

export function serializeRepeaterRows(rows: Array<Record<string, unknown>>): string {
  return JSON.stringify(rows);
}
