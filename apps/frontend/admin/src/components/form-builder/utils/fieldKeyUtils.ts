import type { FieldCondition, FieldDependencyRule, FormField } from "../types";

export const FIELD_KEY_MAX_LENGTH = 100;
const FIELD_KEY_BASE_MAX_LENGTH = 90;
const FIELD_KEY_REGEX = /^[a-z][a-z0-9_]{0,99}$/;

/**
 * Validates whether a key adheres to canonical lowercase snake_case format:
 * starts with a letter, contains only [a-z0-9_], max 100 characters.
 */
export function isValidFieldKey(raw?: string | null): boolean {
  if (typeof raw !== "string") return false;
  return FIELD_KEY_REGEX.test(raw.trim());
}

/**
 * Deterministically converts camelCase, PascalCase, display labels, or arbitrary strings
 * into lowercase snake_case matching backend FieldKeyHelper.Normalize.
 */
export function normalizeFieldKey(raw?: string | null, fallback = "field"): string {
  if (typeof raw !== "string" || raw.trim().length === 0) {
    return fallback;
  }

  const trimmed = raw.trim();
  let out = "";
  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i] ?? "";
    const isUpper = ch >= "A" && ch <= "Z";
    if (isUpper) {
      if (i > 0) {
        const prev = trimmed[i - 1] ?? "";
        const prevIsLowerOrDigit = (prev >= "a" && prev <= "z") || (prev >= "0" && prev <= "9");
        const next = i + 1 < trimmed.length ? (trimmed[i + 1] ?? "") : "";
        const nextIsLower = next >= "a" && next <= "z";
        const prevIsUpper = prev >= "A" && prev <= "Z";
        if (prevIsLowerOrDigit || (prevIsUpper && nextIsLower)) {
          out += "_";
        }
      }
      out += ch.toLowerCase();
    } else {
      out += ch.toLowerCase();
    }
  }

  let slug = out.replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
  if (slug.length === 0) {
    return fallback;
  }

  const firstChar = slug[0] ?? "";
  if (firstChar >= "0" && firstChar <= "9") {
    slug = `f_${slug}`;
  }

  if (slug.length > FIELD_KEY_MAX_LENGTH) {
    slug = slug.slice(0, FIELD_KEY_MAX_LENGTH).replace(/_+$/g, "");
    if (slug.length === 0) {
      return fallback;
    }
  }

  return slug;
}

/**
 * Deterministically derives a unique fieldKey that does not collide with `usedKeys`.
 * Priority:
 * 1. Normalized preferred key/label (e.g. "station_class")
 * 2. "{section_key}_{base}" if sectionKey is provided and base is taken
 * 3. "{base}_2", "{base}_3", ...
 * Adds the returned key into `usedKeys` if a mutable Set is provided.
 */
export function deriveUniqueFieldKey(
  preferredKeyOrLabel: string | undefined | null,
  sectionKey: string | undefined | null,
  usedKeys: Set<string>,
  fallback = "field"
): string {
  let baseKey = normalizeFieldKey(preferredKeyOrLabel, fallback);
  if (baseKey.length > FIELD_KEY_BASE_MAX_LENGTH) {
    baseKey = baseKey.slice(0, FIELD_KEY_BASE_MAX_LENGTH).replace(/_+$/g, "") || fallback;
  }

  if (!usedKeys.has(baseKey)) {
    usedKeys.add(baseKey);
    return baseKey;
  }

  if (typeof sectionKey === "string" && sectionKey.trim().length > 0) {
    const secSlug = normalizeFieldKey(sectionKey, "");
    if (secSlug.length > 0 && !baseKey.startsWith(`${secSlug}_`)) {
      let scoped = `${secSlug}_${baseKey}`;
      if (scoped.length > FIELD_KEY_BASE_MAX_LENGTH) {
        scoped = scoped.slice(0, FIELD_KEY_BASE_MAX_LENGTH).replace(/_+$/g, "");
      }
      if (scoped.length > 0 && !usedKeys.has(scoped)) {
        usedKeys.add(scoped);
        return scoped;
      }
    }
  }

  let counter = 2;
  while (true) {
    const suffix = `_${counter}`;
    const maxPrefixLen = FIELD_KEY_MAX_LENGTH - suffix.length;
    const prefix =
      baseKey.length > maxPrefixLen
        ? (baseKey.slice(0, maxPrefixLen).replace(/_+$/g, "") || fallback)
        : baseKey;
    const candidate = `${prefix}${suffix}`;
    if (!usedKeys.has(candidate)) {
      usedKeys.add(candidate);
      return candidate;
    }
    counter += 1;
  }
}

export interface FieldKeyConflict {
  scope: "format" | "form" | "global";
  message: string;
}

/**
 * Checks whether `candidateKey` is valid and free of conflicts both inside the current form
 * and across all active fields globally (`globalKeyToFieldId`).
 */
export function findFieldKeyConflict(
  candidateKey: string | undefined | null,
  currentFieldId: string,
  allFields: readonly FormField[],
  globalKeyToFieldId?: ReadonlyMap<string, string>
): FieldKeyConflict | null {
  const trimmed = (candidateKey ?? "").trim().toLowerCase();
  if (trimmed.length === 0) {
    return { scope: "format", message: "Field key is required." };
  }
  if (!isValidFieldKey(trimmed)) {
    return {
      scope: "format",
      message: "Use lowercase snake_case (letters, numbers, underscores; start with a letter).",
    };
  }

  const inFormCollision = allFields.find(
    (f) =>
      f.type !== "section-header" &&
      f.id !== currentFieldId &&
      typeof f.fieldKey === "string" &&
      f.fieldKey.trim().toLowerCase() === trimmed
  );
  if (inFormCollision !== undefined) {
    return {
      scope: "form",
      message: `Conflicts with "${inFormCollision.label || inFormCollision.fieldKey}" in this form.`,
    };
  }

  if (globalKeyToFieldId !== undefined) {
    const ownerFieldId = globalKeyToFieldId.get(trimmed);
    if (ownerFieldId !== undefined && ownerFieldId.toLowerCase() !== currentFieldId.toLowerCase()) {
      return {
        scope: "global",
        message: `Key "${trimmed}" is already used by another field in another form.`,
      };
    }
  }

  return null;
}

/**
 * Collects all normalized fieldKeys currently used in the form (excluding section headers),
 * optionally merged with global active field keys.
 */
export function buildUsedFieldKeySet(
  fields: readonly FormField[],
  globalKeyToFieldId?: ReadonlyMap<string, string>,
  excludeFieldId?: string
): Set<string> {
  const used = new Set<string>();
  if (globalKeyToFieldId !== undefined) {
    for (const [k, ownerId] of globalKeyToFieldId.entries()) {
      if (excludeFieldId !== undefined && ownerId.toLowerCase() === excludeFieldId.toLowerCase()) {
        continue;
      }
      used.add(k.toLowerCase());
    }
  }
  for (const f of fields) {
    if (f.type === "section-header") continue;
    if (excludeFieldId !== undefined && f.id === excludeFieldId) continue;
    if (typeof f.fieldKey === "string" && f.fieldKey.trim().length > 0) {
      used.add(f.fieldKey.trim().toLowerCase());
    }
  }
  return used;
}

/**
 * Finds the sectionKey of the section header preceding `targetFieldId` in a flat FormField[].
 */
export function findSectionKeyForField(fields: readonly FormField[], targetFieldId: string): string | undefined {
  let currentSectionKey: string | undefined;
  for (const f of fields) {
    if (f.type === "section-header") {
      currentSectionKey = f.sectionKey || f.sectionTitle || f.label;
    } else if (f.id === targetFieldId) {
      return currentSectionKey;
    }
  }
  return currentSectionKey;
}

function remapDependencyList(
  deps: readonly FieldDependencyRule[] | undefined,
  renameMap: ReadonlyMap<string, string>
): { next: FieldDependencyRule[] | undefined; changed: boolean } {
  if (!Array.isArray(deps) || deps.length === 0) {
    return { next: deps ? [...deps] : undefined, changed: false };
  }
  let changed = false;
  const next = deps.map((dep) => {
    const curKey = (dep.fieldKey ?? "").trim();
    const mapped = renameMap.get(curKey.toLowerCase());
    if (mapped !== undefined && mapped !== curKey) {
      changed = true;
      return { ...dep, fieldKey: mapped, fieldId: undefined };
    }
    return dep;
  });
  return { next, changed };
}

function remapConditionKeys(
  cond: FieldCondition | undefined,
  renameMap: ReadonlyMap<string, string>
): { next: FieldCondition | undefined; changed: boolean } {
  if (cond === undefined) return { next: undefined, changed: false };
  let changed = false;
  const updated: FieldCondition = { ...cond };

  const depsRes = remapDependencyList(cond.fieldDependencies, renameMap);
  if (depsRes.changed) {
    updated.fieldDependencies = depsRes.next;
    changed = true;
  }

  if (Array.isArray(cond.behaviorRules) && cond.behaviorRules.length > 0) {
    let behaviorChanged = false;
    const nextBehavior = cond.behaviorRules.map((rule) => {
      const ruleDepsRes = remapDependencyList(rule.fieldDependencies, renameMap);
      if (ruleDepsRes.changed) {
        behaviorChanged = true;
        return { ...rule, fieldDependencies: ruleDepsRes.next };
      }
      return rule;
    });
    if (behaviorChanged) {
      updated.behaviorRules = nextBehavior;
      changed = true;
    }
  }

  return { next: changed ? updated : cond, changed };
}

/**
 * Cascades one or more fieldKey renames across ALL condition rules, behavior rules,
 * visibilityCondition JSON strings, and repeaterColumns[].sourceFieldKey in the form.
 */
export function cascadeFieldKeyRenames(
  fields: FormField[],
  renameEntries: ReadonlyMap<string, string>
): FormField[] {
  if (renameEntries.size === 0) return fields;

  const lowerRenameMap = new Map<string, string>();
  for (const [oldK, newK] of renameEntries.entries()) {
    const o = oldK.trim().toLowerCase();
    const n = newK.trim().toLowerCase();
    if (o.length > 0 && n.length > 0 && o !== n) {
      lowerRenameMap.set(o, n);
    }
  }
  if (lowerRenameMap.size === 0) return fields;

  return fields.map((f) => {
    let fieldChanged = false;
    let nextCondition = f.condition;
    let nextVis = f.visibilityCondition;
    let nextRepeaterCols = f.repeaterColumns;

    if (f.condition !== undefined) {
      const res = remapConditionKeys(f.condition, lowerRenameMap);
      if (res.changed && res.next !== undefined) {
        nextCondition = res.next;
        nextVis = JSON.stringify(res.next);
        fieldChanged = true;
      }
    }

    if (Array.isArray(f.repeaterColumns) && f.repeaterColumns.length > 0) {
      let colsChanged = false;
      const mappedCols = f.repeaterColumns.map((col) => {
        if (typeof col.sourceFieldKey === "string" && col.sourceFieldKey.trim().length > 0) {
          const renamed = lowerRenameMap.get(col.sourceFieldKey.trim().toLowerCase());
          if (renamed !== undefined && renamed !== col.sourceFieldKey) {
            colsChanged = true;
            return { ...col, sourceFieldKey: renamed };
          }
        }
        return col;
      });
      if (colsChanged) {
        nextRepeaterCols = mappedCols;
        fieldChanged = true;
      }
    }

    if (!fieldChanged) return f;
    return {
      ...f,
      condition: nextCondition,
      visibilityCondition: nextVis,
      repeaterColumns: nextRepeaterCols,
    };
  });
}

export function cascadeFieldKeyRename(
  fields: FormField[],
  oldKey: string,
  newKey: string
): FormField[] {
  return cascadeFieldKeyRenames(fields, new Map([[oldKey, newKey]]));
}
