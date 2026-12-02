// @ts-expect-error - bun test runtime module
import { describe, it, expect } from "bun:test";
import { decodeCsvBytes, escapeCsvCell, parseCsvRecords } from "./csvRecordUtils";

describe("CSV special characters & RFC 4180 handling", () => {
  it("strips UTF-8 BOM, normalizes NFD accents to NFC, and preserves multiline quoted fields and # addresses", () => {
    const nfdFirstName = "Nin\u0303o";
    const csv =
      "\uFEFFFirst Name,Last Name,Street Address,Company Name\r\n" +
      `${nfdFirstName},Peña,"#12 Gen. Luna St., ""Unit B""\r\nBrgy. San Niño, Parañaque","Santos & Sons, Inc."\r\n`;

    const records = parseCsvRecords(csv);

    expect(records.length).toBe(2);
    expect(records[0][0]).toBe("First Name");
    expect(records[1][0]).toBe("Niño");
    expect(records[1][1]).toBe("Peña");
    expect(records[1][2]).toBe('#12 Gen. Luna St., "Unit B"\r\nBrgy. San Niño, Parañaque');
    expect(records[1][3]).toBe("Santos & Sons, Inc.");
  });

  it("does not drop multi-column data rows whose first cell starts with #", () => {
    const csv =
      "Street Address,City\r\n" +
      "#45 Rizal Ave.,Quezon City\r\n" +
      "# This is a standalone single-column comment row\r\n";

    const records = parseCsvRecords(csv);

    expect(records.length).toBe(2);
    expect(records[1][0]).toBe("#45 Rizal Ave.");
    expect(records[1][1]).toBe("Quezon City");
  });

  it("round-trips special characters including commas, quotes, CR/LF, and Filipino accents", () => {
    const headers = ["First Name", "Last Name", "Address", "Notes"];
    const row = [
      "Niño",
      "O'Connor-Peña",
      '#12 "Rizal" St.,\nParañaque',
      "Freq ±2.5 kHz, 50 Ω, ₱1,200.00 & <check>",
    ];

    const csv = [
      headers.map(escapeCsvCell).join(","),
      row.map(escapeCsvCell).join(","),
    ].join("\r\n");

    const parsed = parseCsvRecords(csv);

    expect(parsed.length).toBe(2);
    expect(parsed[1][0]).toBe("Niño");
    expect(parsed[1][1]).toBe("O'Connor-Peña");
    expect(parsed[1][2]).toBe('#12 "Rizal" St.,\nParañaque');
    expect(parsed[1][3]).toBe("Freq ±2.5 kHz, 50 Ω, ₱1,200.00 & <check>");
  });

  it("falls back to Windows-1252 when Excel exports ANSI CSV bytes containing Ñ/ñ", () => {
    // "Niño,Peña" in Windows-1252: 0xF1 = 'ñ'
    const win1252Bytes = new Uint8Array([
      0x4e, 0x69, 0xf1, 0x6f, 0x2c, 0x50, 0x65, 0xf1, 0x61,
    ]);
    const decoded = decodeCsvBytes(win1252Bytes);
    expect(decoded).toBe("Niño,Peña");
  });
});
