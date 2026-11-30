export interface EvaluatorRepeaterOption {
  label: string;
  value: string;
}

export interface EvaluatorRepeaterColumn {
  key: string;
  label: string;
  type: string;
  placeholder?: string;
  required?: boolean;
  options?: EvaluatorRepeaterOption[];
  accessMode?: string;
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

      result.push({ key, label, type, placeholder, required, options, accessMode });
    }
    return result;
  } catch {
    return [];
  }
}

export function serializeRepeaterRows(rows: Array<Record<string, unknown>>): string {
  return JSON.stringify(rows);
}
