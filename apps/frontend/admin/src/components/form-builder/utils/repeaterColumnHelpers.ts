import { RepeaterColumn } from "../types";

/**
 * Atomically renames a dropdown/radio/checkbox option inside a repeater column
 * AND cascades the new value to any matching child branch condition and column defaultValue
 * in a single immutable update (avoiding stale-closure overwrites when typing).
 */
export function applyRepeaterOptionRename(
  columns: ReadonlyArray<RepeaterColumn>,
  colId: string,
  colKey: string,
  optId: string,
  prevVal: string,
  nextText: string
): RepeaterColumn[] {
  const normOld = prevVal.trim().toLowerCase();
  const shouldCascade =
    normOld.length > 0 &&
    nextText.trim().length > 0 &&
    normOld !== nextText.trim().toLowerCase();

  return columns.map((c) => {
    if (c.id === colId) {
      const updatedOptions = (c.options ?? []).map((o) =>
        o.id === optId ? { ...o, label: nextText, value: nextText } : o
      );
      const nextDefaultValue =
        shouldCascade &&
        c.defaultValue !== undefined &&
        c.defaultValue.trim().toLowerCase() === normOld
          ? nextText
          : c.defaultValue;
      return {
        ...c,
        options: updatedOptions,
        defaultValue: nextDefaultValue,
      };
    }

    if (
      shouldCascade &&
      c.condition &&
      c.condition.columnKey === colKey &&
      (c.condition.value ?? "").trim().toLowerCase() === normOld
    ) {
      return {
        ...c,
        condition: { ...c.condition, value: nextText },
      };
    }

    return c;
  });
}
