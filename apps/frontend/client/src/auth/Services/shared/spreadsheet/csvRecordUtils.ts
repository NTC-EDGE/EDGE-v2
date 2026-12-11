/**
 * Pure RFC 4180 CSV & Unicode encoding utilities (zero React Native runtime dependencies).
 */

export function decodeCsvBytes(bytes: Uint8Array): string {
  if (typeof TextDecoder === "undefined") {
    return "";
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    try {
      return new TextDecoder("windows-1252").decode(bytes);
    } catch {
      return new TextDecoder("utf-8").decode(bytes);
    }
  }
}

export function escapeCsvCell(val: string): string {
  if (val.includes(",") || val.includes("\"") || val.includes("\n") || val.includes("\r")) {
    return `"${val.replace(/"/g, '""')}"`;
  }
  return val;
}

export function parseCsvRecords(csvContent: string): string[][] {
  if (!csvContent || typeof csvContent !== "string") return [];
  const cleaned = csvContent.startsWith("\uFEFF") ? csvContent.slice(1) : csvContent;

  const records: string[][] = [];
  let currentRow: string[] = [];
  let currentField = "";
  let insideQuotes = false;

  const commitField = () => {
    const normalized = currentField.replace(/\u0000/g, "").normalize("NFC").trim();
    currentRow.push(normalized);
    currentField = "";
  };

  const commitRow = () => {
    const hasContent = currentRow.some((cell) => cell.length > 0);
    const isCommentRow = currentRow.length === 1 && currentRow[0].startsWith("#");
    if (hasContent && !isCommentRow) {
      records.push(currentRow);
    }
    currentRow = [];
  };

  for (let i = 0; i < cleaned.length; i++) {
    const char = cleaned[i];
    if (insideQuotes) {
      if (char === '"') {
        if (cleaned[i + 1] === '"') {
          currentField += '"';
          i++;
        } else {
          insideQuotes = false;
        }
      } else {
        currentField += char;
      }
    } else {
      if (char === '"' && currentField.length === 0) {
        insideQuotes = true;
      } else if (char === ",") {
        commitField();
      } else if (char === "\r" || char === "\n") {
        if (char === "\r" && cleaned[i + 1] === "\n") {
          i++;
        }
        commitField();
        commitRow();
      } else {
        currentField += char;
      }
    }
  }

  if (currentField.length > 0 || currentRow.length > 0) {
    commitField();
    commitRow();
  }

  return records;
}
