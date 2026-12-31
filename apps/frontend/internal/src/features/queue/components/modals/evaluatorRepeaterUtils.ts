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
  branchSectionTitle?: string;
}

export interface EvaluatorRepeaterConfig {
  columns: EvaluatorRepeaterColumn[];
  addButtonLabel?: string;
  minRows: number;
  maxRows: number;
  helpText?: string;
}

export interface EvaluatorSpreadsheetConfig {
  columns: EvaluatorRepeaterColumn[];
  minRows: number;
  maxRows: number;
  allowCsvImport: boolean;
  helpText?: string;
}

export interface EvaluatorSerialEntry {
  id: string;
  serialNumber: string;
}

export interface EvaluatorEquipmentUnitEntry {
  id: string;
  serialNumber: string;
  frequency: string;
  callSign?: string;
}

function isRecord(val: unknown): val is Record<string, unknown> {
  return typeof val === "object" && val !== null && !Array.isArray(val);
}

const COLUMN_ALIAS_MAP: Record<string, readonly string[]> = {
  stationClass: ["classOfStation"],
  classOfStation: ["stationClass"],
  antennaType: ["type"],
  type: ["antennaType"],
  height: ["antennaHeight"],
  antennaHeight: ["height"],
  gain: ["antennaGain"],
  antennaGain: ["gain"],
  directivity: ["antennaDirectivity"],
  antennaDirectivity: ["directivity"],
  diameter: ["antennaDiameter"],
  antennaDiameter: ["diameter"],
  polarization: ["antennaPolarization"],
  antennaPolarization: ["polarization"],
  beamwidth: ["antennaBeamwidth"],
  antennaBeamwidth: ["beamwidth"],
  equipmentSerials: ["serialNumbers", "serialNumber", "serials"],
  serialNumbers: ["equipmentSerials", "serialNumber", "serials"],
  equipments: ["units"],
};

export function resolveRepeaterCellValue(
  row: Record<string, unknown>,
  colKey: string
): unknown {
  if (row[colKey] !== undefined && row[colKey] !== null && String(row[colKey]).length > 0) {
    return row[colKey];
  }
  const aliases = COLUMN_ALIAS_MAP[colKey];
  if (aliases) {
    for (const alias of aliases) {
      if (row[alias] !== undefined && row[alias] !== null && String(row[alias]).length > 0) {
        return row[alias];
      }
    }
  }
  return row[colKey];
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
  const existingSelfVal = resolveRepeaterCellValue(row, col.key);
  if (typeof existingSelfVal === "string" && existingSelfVal.trim().length > 0) {
    return true;
  }

  const nextVisited = new Set(visitedKeys);
  nextVisited.add(col.key);

  const parentCol = allColumns.find((c) => c.key === cond.columnKey);
  if (parentCol && !isEvaluatorRepeaterColumnVisible(parentCol, allColumns, row, nextVisited)) {
    return false;
  }

  const rawParent = resolveRepeaterCellValue(row, cond.columnKey);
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

function parseRawColumnsArray(rawCols: unknown[]): EvaluatorRepeaterColumn[] {
  const result: EvaluatorRepeaterColumn[] = [];
  for (let i = 0; i < rawCols.length; i++) {
    const col = rawCols[i];
    if (!isRecord(col)) continue;
    const key =
      typeof col["key"] === "string" && col["key"].trim().length > 0
        ? col["key"].trim()
        : typeof col["id"] === "string" && col["id"].trim().length > 0
        ? col["id"].trim()
        : typeof col["name"] === "string" && col["name"].trim().length > 0
        ? col["name"].trim()
        : `col_${i + 1}`;
    const label =
      typeof col["label"] === "string" && col["label"].trim().length > 0
        ? col["label"].trim()
        : typeof col["name"] === "string" && col["name"].trim().length > 0
        ? col["name"].trim()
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
          const lbl =
            typeof opt["label"] === "string"
              ? opt["label"]
              : typeof opt["value"] === "string"
              ? opt["value"]
              : "";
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

    const branchSectionTitle =
      typeof col["branchSectionTitle"] === "string" && col["branchSectionTitle"].trim().length > 0
        ? col["branchSectionTitle"].trim()
        : undefined;

    result.push({
      key,
      label,
      type,
      placeholder,
      defaultValue,
      required,
      options,
      accessMode,
      condition,
      branchSectionTitle,
    });
  }
  return result;
}

function parseValidationRulesRecord(validationRules?: string | null): Record<string, unknown> | null {
  if (!validationRules || !validationRules.trim().startsWith("{")) return null;
  try {
    const parsed: unknown = JSON.parse(validationRules.trim());
    return isRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function extractRepeaterColumnsFromRules(
  validationRules?: string | null,
  directColumns?: unknown[]
): EvaluatorRepeaterColumn[] {
  if (Array.isArray(directColumns) && directColumns.length > 0) {
    const parsedDirect = parseRawColumnsArray(directColumns);
    if (parsedDirect.length > 0) return parsedDirect;
  }
  const parsed = parseValidationRulesRecord(validationRules);
  if (!parsed) return [];
  const rawCols = Array.isArray(parsed["repeaterColumns"])
    ? parsed["repeaterColumns"]
    : Array.isArray(parsed["columns"])
    ? parsed["columns"]
    : [];
  return parseRawColumnsArray(rawCols);
}

export function extractRepeaterConfigFromRules(
  validationRules?: string | null,
  directColumns?: unknown[]
): EvaluatorRepeaterConfig {
  const columns = extractRepeaterColumnsFromRules(validationRules, directColumns);
  const parsed = parseValidationRulesRecord(validationRules);

  const addButtonLabel =
    parsed && typeof parsed["addButtonLabel"] === "string" && parsed["addButtonLabel"].trim().length > 0
      ? parsed["addButtonLabel"].trim()
      : undefined;
  const minRows =
    parsed && typeof parsed["minRows"] === "number" && Number.isFinite(parsed["minRows"]) && parsed["minRows"] >= 0
      ? Math.floor(parsed["minRows"])
      : 0;
  const maxRows =
    parsed && typeof parsed["maxRows"] === "number" && Number.isFinite(parsed["maxRows"]) && parsed["maxRows"] > 0
      ? Math.floor(parsed["maxRows"])
      : 50;
  const helpText =
    parsed && typeof parsed["helpText"] === "string" && parsed["helpText"].trim().length > 0
      ? parsed["helpText"].trim()
      : parsed && typeof parsed["instruction"] === "string" && parsed["instruction"].trim().length > 0
      ? parsed["instruction"].trim()
      : undefined;

  return { columns, addButtonLabel, minRows, maxRows, helpText };
}

export function extractSpreadsheetConfigFromRules(
  validationRules?: string | null,
  directColumns?: unknown[]
): EvaluatorSpreadsheetConfig {
  const columns = extractRepeaterColumnsFromRules(validationRules, directColumns);
  const parsed = parseValidationRulesRecord(validationRules);

  const minRows =
    parsed && typeof parsed["minRows"] === "number" && Number.isFinite(parsed["minRows"]) && parsed["minRows"] >= 0
      ? Math.floor(parsed["minRows"])
      : 0;
  const maxRows =
    parsed && typeof parsed["maxRows"] === "number" && Number.isFinite(parsed["maxRows"]) && parsed["maxRows"] > 0
      ? Math.floor(parsed["maxRows"])
      : 10000;
  const allowCsvImport =
    parsed && typeof parsed["allowCsvImport"] === "boolean" ? parsed["allowCsvImport"] : true;
  const helpText =
    parsed && typeof parsed["helpText"] === "string" && parsed["helpText"].trim().length > 0
      ? parsed["helpText"].trim()
      : parsed && typeof parsed["instruction"] === "string" && parsed["instruction"].trim().length > 0
      ? parsed["instruction"].trim()
      : undefined;

  return { columns, minRows, maxRows, allowCsvImport, helpText };
}

export function parseMultiSelectCellValues(raw: unknown): string[] {
  if (raw === null || raw === undefined) return [];
  if (Array.isArray(raw)) {
    return raw
      .map((item) => (typeof item === "string" ? item.trim() : String(item).trim()))
      .filter((s) => s.length > 0);
  }
  const str = typeof raw === "string" ? raw.trim() : String(raw).trim();
  if (!str) return [];
  if (str.startsWith("[")) {
    try {
      const parsed: unknown = JSON.parse(str);
      if (Array.isArray(parsed)) {
        return parsed
          .map((item) => (typeof item === "string" ? item.trim() : String(item).trim()))
          .filter((s) => s.length > 0);
      }
    } catch {
      // Fallback to comma split
    }
  }
  return str
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

export function parseEvaluatorSerialEntries(raw: unknown): EvaluatorSerialEntry[] {
  const createDefault = (): EvaluatorSerialEntry[] => [{ id: "sn-1", serialNumber: "" }];
  if (raw === null || raw === undefined) return createDefault();

  let parsed: unknown = raw;
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) return createDefault();
    if (trimmed.startsWith("[")) {
      try {
        parsed = JSON.parse(trimmed);
      } catch {
        return trimmed
          .split(/[\n,]+/)
          .map((s, idx) => ({ id: `sn-${idx + 1}`, serialNumber: s.trim() }))
          .filter((entry) => entry.serialNumber.length > 0);
      }
    } else {
      const parts = trimmed
        .split(/[\n,]+/)
        .map((s, idx) => ({ id: `sn-${idx + 1}`, serialNumber: s.trim() }))
        .filter((entry) => entry.serialNumber.length > 0);
      return parts.length > 0 ? parts : createDefault();
    }
  }

  if (Array.isArray(parsed) && parsed.length > 0) {
    const out: EvaluatorSerialEntry[] = [];
    parsed.forEach((item, idx) => {
      if (typeof item === "string") {
        out.push({ id: `sn-${idx + 1}`, serialNumber: item });
      } else if (isRecord(item)) {
        const id = typeof item["id"] === "string" && item["id"].length > 0 ? item["id"] : `sn-${idx + 1}`;
        const sn =
          typeof item["serialNumber"] === "string"
            ? item["serialNumber"]
            : typeof item["serial"] === "string"
            ? item["serial"]
            : typeof item["value"] === "string"
            ? item["value"]
            : "";
        out.push({ id, serialNumber: sn });
      }
    });
    return out.length > 0 ? out : createDefault();
  }

  return createDefault();
}

export function parseEvaluatorEquipmentEntries(raw: unknown): EvaluatorEquipmentUnitEntry[] {
  const createDefault = (): EvaluatorEquipmentUnitEntry[] => [
    { id: "unit-1", serialNumber: "", frequency: "" },
  ];
  if (raw === null || raw === undefined) return createDefault();

  let parsed: unknown = raw;
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) return createDefault();
    if (trimmed.startsWith("[")) {
      try {
        parsed = JSON.parse(trimmed);
      } catch {
        return [{ id: "unit-1", serialNumber: trimmed, frequency: "" }];
      }
    } else {
      return [{ id: "unit-1", serialNumber: trimmed, frequency: "" }];
    }
  }

  if (Array.isArray(parsed) && parsed.length > 0) {
    const out: EvaluatorEquipmentUnitEntry[] = [];
    parsed.forEach((item, idx) => {
      if (isRecord(item)) {
        const id = typeof item["id"] === "string" && item["id"].length > 0 ? item["id"] : `unit-${idx + 1}`;
        const serialNumber =
          typeof item["serialNumber"] === "string"
            ? item["serialNumber"]
            : typeof item["serial"] === "string"
            ? item["serial"]
            : "";
        const frequency =
          typeof item["frequency"] === "string"
            ? item["frequency"]
            : typeof item["frequencyRange"] === "string"
            ? item["frequencyRange"]
            : "";
        const callSign =
          typeof item["callSign"] === "string" && item["callSign"].length > 0
            ? item["callSign"]
            : undefined;
        out.push({ id, serialNumber, frequency, callSign });
      }
    });
    return out.length > 0 ? out : createDefault();
  }

  return createDefault();
}

export function extractFieldDefaultValueFromRules(
  validationRules?: string | null
): string | undefined {
  const parsed = parseValidationRulesRecord(validationRules);
  if (!parsed) return undefined;
  const raw =
    typeof parsed["defaultValue"] === "string"
      ? parsed["defaultValue"]
      : typeof parsed["standardValue"] === "string"
      ? parsed["standardValue"]
      : undefined;
  return raw !== undefined && raw.length > 0 ? raw : undefined;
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
