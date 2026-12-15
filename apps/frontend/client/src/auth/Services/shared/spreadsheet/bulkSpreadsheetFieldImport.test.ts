// @ts-expect-error - bun test runtime module
import { mock, describe, it, expect } from "bun:test";
import { NTCService } from "../../data/servicesData";
import { FormDto } from "../../../../shared/components/dynamic-form/dynamicFormTypes";
import { parseSpreadsheetPayload } from "@edge/api/src/utils/spreadsheetPayload";

mock.module("react-native", () => ({
  View: () => null,
  Text: () => null,
  TouchableOpacity: () => null,
  ScrollView: () => null,
  TextInput: () => null,
  StyleSheet: { create: (s: unknown) => s },
  Platform: { OS: "web", select: (obj: Record<string, unknown>) => obj.web || obj.default },
}));

mock.module("@edge/ui", () => ({
  Icon: () => null,
  COLORS: {
    brand: { 500: "#3B82F6", 600: "#2563EB", 700: "#1D4ED8" },
    neutral: {
      100: "#F1F5F9",
      200: "#E2E8F0",
      300: "#CBD5E1",
      400: "#94A3B8",
      500: "#64748B",
      700: "#334155",
      800: "#1E293B",
      900: "#0F172A",
      white: "#FFF",
    },
    semantic: { error: "#DC2626", success: "#16A34A", warning: "#D97706" },
  },
  TYPOGRAPHY: {
    fonts: { primary: "System" },
    weights: { regular: "400", medium: "500", semibold: "600", bold: "700" },
    sizes: { xs: 11, sm: 13, md: 15, lg: 18 },
  },
  SPACING: { xs: 4, sm: 8, md: 12, lg: 16, xl: 24 },
  RADIUS: { sm: 6, md: 8, lg: 12, card: 10, dialog: 12, input: 8 },
}));

const { getSpreadsheetTemplateForService, generateCsvContent } = await import("./spreadsheetTemplates");
const { parseSpreadsheetContent } = await import("./csvParser");

describe("Bulk Spreadsheet Field Template Expansion & 1-Company Grouping", () => {
  const corporateService: NTCService = {
    id: "serv-pte-01",
    code: "NTC_1_18",
    title: "Customer Premises Equipment (CPE) Supplier Accreditation",
    category: "Accreditations",
    description: "Corporate licensing & frequency allocation service",
    requirements: [],
    fee: "PHP 2,500.00",
    time: "3 working days",
  };

  const bulkFreqForm: FormDto = {
    formId: "form-bulk-freq-01",
    version: "1.0",
    serviceId: "serv-radio-01",
    sections: [
      {
        key: "frequencies",
        title: "Assigned Frequencies",
        orderIndex: 1,
        fields: [
          {
            fieldId: "fld-freq-sheet",
            label: "Radio Frequencies",
            type: "spreadsheet",
            isRequired: true,
            orderIndex: 1,
            validationRules: JSON.stringify({
              columns: [
                { key: "frequency", label: "Frequency (MHz)", type: "text", required: true },
                { key: "bandwidth", label: "Bandwidth (kHz)", type: "text" },
                { key: "site", label: "Site Location", type: "text" },
              ],
              maxRows: 10000,
              feeCountTarget: "channels",
            }),
          },
        ],
      },
    ],
  };

  it("expands spreadsheet field columns in template and merges 1,000 rows for one company into a compact spreadsheet envelope", () => {
    const template = getSpreadsheetTemplateForService(corporateService, bulkFreqForm);
    expect(template.headers.some((h) => h.includes("Frequency (MHz)"))).toBe(true);
    expect(template.headers.some((h) => h.includes("Bandwidth (kHz)"))).toBe(true);
    expect(template.headers.some((h) => h.includes("Site Location"))).toBe(true);

    const freqColIdx = template.headers.findIndex((h) => h.includes("Frequency (MHz)"));
    const bwColIdx = template.headers.findIndex((h) => h.includes("Bandwidth (kHz)"));
    const siteColIdx = template.headers.findIndex((h) => h.includes("Site Location"));
    const bizColIdx = template.headers.findIndex((h) => h === "Business Name");
    const emailColIdx = template.headers.findIndex((h) => h === "Email");
    expect(bizColIdx).toBeGreaterThanOrEqual(0);
    expect(emailColIdx).toBeGreaterThanOrEqual(0);

    const baseRow = [...(template.sampleRows[0] || [])];
    const rows: string[][] = [];
    for (let i = 0; i < 1000; i++) {
      // Mix repeated company rows (first 500) and blank continuation rows (next 500)
      const row = i < 500 ? [...baseRow] : new Array<string>(template.headers.length).fill("");
      if (i < 500) {
        row[bizColIdx] = "MegaTelco Corporation";
        row[emailColIdx] = "licensing@megatelco.ph";
      }
      row[freqColIdx] = `${(145 + i * 0.025).toFixed(3)} MHz`;
      row[bwColIdx] = "25 kHz";
      row[siteColIdx] = `Site ${i + 1}`;
      rows.push(row);
    }

    const csvContent = generateCsvContent({ ...template, sampleRows: rows });
    const parseResult = parseSpreadsheetContent(csvContent, corporateService, bulkFreqForm);

    expect(parseResult.totalRows).toBe(1);
    expect(parseResult.validCount).toBe(1);
    expect(parseResult.invalidCount).toBe(0);
    expect(parseResult.applicants.length).toBe(1);
    expect(parseResult.applicants[0]?.companyName).toBe("MegaTelco Corporation");

    const sheetField = parseResult.applicants[0]?.formFieldValues?.find(
      (fv) => fv.fieldId === "fld-freq-sheet"
    );
    expect(sheetField).toBeDefined();
    const parsedEnvelope = parseSpreadsheetPayload(sheetField?.value);
    expect(parsedEnvelope).not.toBeNull();
    expect(parsedEnvelope?.rows.length).toBe(1000);
    expect(parsedEnvelope?.rows[0]?.[0]).toBe("145.000 MHz");
    expect(parsedEnvelope?.rows[999]?.[0]).toBe("169.975 MHz");
    expect(parsedEnvelope?.rows[999]?.[2]).toBe("Site 1000");
  });

  it("separates multiple companies while preserving each company's bulk frequency rows", () => {
    const template = getSpreadsheetTemplateForService(corporateService, bulkFreqForm);
    const freqColIdx = template.headers.findIndex((h) => h.includes("Frequency (MHz)"));
    const bwColIdx = template.headers.findIndex((h) => h.includes("Bandwidth (kHz)"));
    const siteColIdx = template.headers.findIndex((h) => h.includes("Site Location"));
    const bizColIdx = template.headers.findIndex((h) => h === "Business Name");
    const emailColIdx = template.headers.findIndex((h) => h === "Email");
    expect(bizColIdx).toBeGreaterThanOrEqual(0);
    expect(emailColIdx).toBeGreaterThanOrEqual(0);

    const baseRow = [...(template.sampleRows[0] || [])];
    const rows: string[][] = [];

    for (let i = 0; i < 200; i++) {
      const row = i === 0 ? [...baseRow] : new Array<string>(template.headers.length).fill("");
      if (i === 0) {
        row[bizColIdx] = "Alpha Radio Inc.";
        row[emailColIdx] = "ops@alpharadio.ph";
      }
      row[freqColIdx] = `${(150 + i * 0.025).toFixed(3)} MHz`;
      row[bwColIdx] = "12.5 kHz";
      row[siteColIdx] = `Alpha Tower ${i + 1}`;
      rows.push(row);
    }

    for (let i = 0; i < 150; i++) {
      const row = [...baseRow];
      row[bizColIdx] = "Beta Comms Corp.";
      row[emailColIdx] = "regulatory@betacomms.ph";
      row[freqColIdx] = `${(450 + i * 0.025).toFixed(3)} MHz`;
      row[bwColIdx] = "25 kHz";
      row[siteColIdx] = `Beta Hub ${i + 1}`;
      rows.push(row);
    }

    const csvContent = generateCsvContent({ ...template, sampleRows: rows });
    const parseResult = parseSpreadsheetContent(csvContent, corporateService, bulkFreqForm);

    expect(parseResult.applicants.length).toBe(2);
    expect(parseResult.validCount).toBe(2);
    expect(parseResult.invalidCount).toBe(0);

    const alphaSheet = parseSpreadsheetPayload(
      parseResult.applicants[0]?.formFieldValues?.find((f) => f.fieldId === "fld-freq-sheet")?.value
    );
    const betaSheet = parseSpreadsheetPayload(
      parseResult.applicants[1]?.formFieldValues?.find((f) => f.fieldId === "fld-freq-sheet")?.value
    );
    expect(alphaSheet?.rows.length).toBe(200);
    expect(betaSheet?.rows.length).toBe(150);
  });
});
