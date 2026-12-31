import { FieldCondition, FieldDependencyRule, FormField } from "../types";
import { parseFieldCondition } from "./fieldParsers";

export interface CircularDependencyCheck {
  hasCycle: boolean;
  cyclePath: string[];
}

function getAllDependencyTokens(cond?: FieldCondition): string[] {
  if (!cond) return [];
  const tokens = new Set<string>();
  for (const dep of cond.fieldDependencies ?? []) {
    const ref = (dep.fieldKey || dep.fieldId || "").trim();
    if (ref.length > 0) tokens.add(ref.toLowerCase());
  }
  for (const rule of cond.behaviorRules ?? []) {
    for (const dep of rule.fieldDependencies ?? []) {
      const ref = (dep.fieldKey || dep.fieldId || "").trim();
      if (ref.length > 0) tokens.add(ref.toLowerCase());
    }
  }
  return Array.from(tokens);
}

/**
 * Checks whether setting `candidateCondition` on `targetFieldId` would introduce a circular dependency
 * (e.g., Field A depends on Field B and Field B depends on Field A, or self-dependency).
 */
export function detectCircularDependency(
  fields: FormField[],
  targetFieldId: string,
  candidateCondition?: FieldCondition
): CircularDependencyCheck {
  const adjacency = new Map<string, string[]>();
  const labelById = new Map<string, string>();
  const refToFieldId = new Map<string, string>();

  for (const f of fields) {
    labelById.set(f.id, f.label || f.fieldKey || f.id);
    refToFieldId.set(f.id.trim().toLowerCase(), f.id);
    if (typeof f.fieldKey === "string" && f.fieldKey.trim().length > 0) {
      refToFieldId.set(f.fieldKey.trim().toLowerCase(), f.id);
    }
  }

  for (const f of fields) {
    const cond =
      f.id === targetFieldId
        ? candidateCondition
        : f.condition ?? (f.visibilityCondition ? parseFieldCondition(f.visibilityCondition) : undefined);
    const depTokens = getAllDependencyTokens(cond);
    const resolvedDeps: string[] = [];
    for (const tok of depTokens) {
      const resolvedId = refToFieldId.get(tok);
      if (resolvedId) resolvedDeps.push(resolvedId);
    }
    if (resolvedDeps.length > 0) {
      adjacency.set(f.id, resolvedDeps);
    }
  }

  // DFS starting from targetFieldId to see if we can reach targetFieldId again
  const visited = new Set<string>();
  const stack: string[] = [];

  function dfs(currentId: string): boolean {
    const neighbors = adjacency.get(currentId) ?? [];
    for (const nextId of neighbors) {
      if (nextId === targetFieldId) {
        stack.push(labelById.get(nextId) ?? nextId);
        return true;
      }
      if (!visited.has(nextId)) {
        visited.add(nextId);
        stack.push(labelById.get(nextId) ?? nextId);
        if (dfs(nextId)) return true;
        stack.pop();
      }
    }
    return false;
  }

  stack.push(labelById.get(targetFieldId) ?? targetFieldId);
  const found = dfs(targetFieldId);
  return {
    hasCycle: found,
    cyclePath: found ? stack : [],
  };
}

/**
 * Returns user-friendly warnings if a dependency references a field positioned AFTER
 * the current field on the form canvas (which can confuse applicants filling top-to-bottom).
 */
export function getDependencyOrderWarnings(
  fields: FormField[],
  targetFieldId: string,
  deps: FieldDependencyRule[]
): string[] {
  const targetIdx = fields.findIndex((f) => f.id === targetFieldId);
  if (targetIdx < 0) return [];

  const warnings: string[] = [];
  for (const dep of deps) {
    const depRef = (dep.fieldKey || dep.fieldId || "").trim().toLowerCase();
    const parentIdx = fields.findIndex(
      (f) =>
        (typeof f.fieldKey === "string" && f.fieldKey.trim().toLowerCase() === depRef) ||
        f.id.trim().toLowerCase() === depRef
    );
    if (parentIdx > targetIdx) {
      const parentField = fields[parentIdx];
      warnings.push(
        `"${parentField?.label || dep.fieldKey}" appears below this field on the form. Consider moving it above so applicants answer it first.`
      );
    }
  }
  return warnings;
}
