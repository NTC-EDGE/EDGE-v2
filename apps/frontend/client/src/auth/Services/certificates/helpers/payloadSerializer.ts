import { isSpreadsheetPayloadString } from "@edge/api";
import { NTCService } from "../../data/servicesData";
import { GeneralApplicantData } from "../../shared/types/generalApplicantTypes";
import { synthesizeAllApplicantFieldValues, FIELD_GUID_MAP } from "../../shared/helpers/applicantFieldSynthesizer";
import { formatCompositeAddress, isRecord } from "../../../../shared/formPreview/core/formPreviewHelpers";
import { parseRepeaterColumnsFromField } from "../../../../shared/formPreview/core/buildDynamicSections";
import { isPreviewRepeaterColumnVisible } from "../../../../shared/formPreview/components/JsonTableSummaryRow";
import { PreviewRepeaterColumnDef } from "../../../../shared/formPreview/core/formPreviewTypes";

function pruneHiddenRepeaterRowKeys(
  rawValue: string,
  repeaterColumns: PreviewRepeaterColumnDef[]
): string {
  const trimmed = rawValue.trim();
  if (isSpreadsheetPayloadString(trimmed)) return rawValue;
  if (!trimmed.startsWith("[") || !trimmed.endsWith("]")) return rawValue;
  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (!Array.isArray(parsed)) return rawValue;
    const prunedRows = parsed.map((row) => {
      if (!isRecord(row)) return row;
      const nextRow: Record<string, unknown> = {};
      if (row["_id"] !== undefined) nextRow["_id"] = row["_id"];
      if (row["id"] !== undefined) nextRow["id"] = row["id"];
      const rowKeys = Object.keys(row);
      for (const col of repeaterColumns) {
        if (!isPreviewRepeaterColumnVisible(col, row, repeaterColumns)) {
          continue;
        }
        const matchedKey = rowKeys.find(
          (rk) => rk === col.key || rk.toLowerCase() === col.key.toLowerCase()
        );
        if (matchedKey !== undefined) {
          nextRow[col.key] = row[matchedKey];
        }
      }
      return nextRow;
    });
    return JSON.stringify(prunedRows);
  } catch {
    return rawValue;
  }
}

/**
 * Static GUID registry is imported directly from applicantFieldSynthesizer
 * to ensure consistent canonical GUID resolution and prevent mapping drift.
 */

/**
 * Resolves a field ID by checking:
 * 1. The static GUID registry (exact or partial key match)
 * 2. The live formFields array returned by the API
 * Guarantees a real GUID is always returned when the field is registered in the seeder.
 */
function resolveFieldId(label: string, formFields: Array<{ label?: string; fieldId?: string }>): string {
  const lowerLabel = label.toLowerCase();

  // 1. Exact match in static map
  const exactId = FIELD_GUID_MAP[lowerLabel];
  if (exactId !== undefined) return exactId;

  // 2. Partial match in static map (label contains a known key)
  for (const [key, id] of Object.entries(FIELD_GUID_MAP)) {
    if (lowerLabel.includes(key) || key.includes(lowerLabel)) return id;
  }

  // 3. Fallback to live formFields from API
  const matched = formFields.find(
    (f) => (f.label ?? "").toLowerCase().includes(lowerLabel)
  );
  if (matched !== undefined && matched.fieldId !== undefined) return matched.fieldId;

  // 4. Last resort — generate a deterministic slug (will be rejected by backend if form is DB-backed)
  return `f-${lowerLabel.replace(/\s+/g, "-")}`;
}

export interface FormFieldValuePayload {
  fieldId: string;
  fieldLabel?: string;
  value: string;
}

export interface SerializedApplicantPayload {
  serviceId?: string;
  serviceVariantId?: string;
  secondaryServiceVariantId?: string;
  includeModification?: boolean;
  includeDuplicate?: boolean;
  applicantType?: string;
  companyName?: string;
  representativeName?: string;
  dtiSecRegistration?: string;
  firstName: string;
  middleName?: string;
  lastName: string;
  suffix?: string;
  email: string;
  contactNumber: string;
  address: string;
  birthDate?: string;
  sex?: string;
  civilStatus?: string;
  nationality?: string;
  zipCode?: string;
  schoolAttended?: string;
  courseTaken?: string;
  yearGraduated?: string;
  eSignature?: string;
  formFieldValues: FormFieldValuePayload[];
}

export function serializeCertificateApplicant(
  app: GeneralApplicantData,
  _service: NTCService,
  formFields: Array<{
    label?: string;
    fieldId?: string;
    id?: string;
    validationRules?: string | null;
    repeaterColumns?: unknown[];
  }> = []
): SerializedApplicantPayload {
  const monthMap: Record<string, string> = {
    January: "01",
    February: "02",
    March: "03",
    April: "04",
    May: "05",
    June: "06",
    July: "07",
    August: "08",
    September: "09",
    October: "10",
    November: "11",
    December: "12",
  };

  const hasBirthDate = Boolean(app.birthYear && app.birthMonth && app.birthDay);
  const birthDate = hasBirthDate
    ? `${app.birthYear}-${monthMap[app.birthMonth] || "01"}-${(app.birthDay || "1").padStart(2, "0")}`
    : (app.birthDate && app.birthDate.trim() !== "" ? app.birthDate.trim() : undefined);

  // Synthesize ALL applicant inputs: dynamic form fields, standard particulars, and specialized models
  const synthesized = synthesizeAllApplicantFieldValues(app, formFields);

  const validFieldIdSet = new Set<string>();
  const repeaterColumnsByFieldId = new Map<string, PreviewRepeaterColumnDef[]>();
  formFields.forEach((f) => {
    const id = f.fieldId || f.id;
    if (id && id.trim() !== '') {
      const idKey = id.toLowerCase().trim();
      validFieldIdSet.add(idKey);
      const cols = parseRepeaterColumnsFromField(f);
      if (cols && cols.length > 0) {
        repeaterColumnsByFieldId.set(idKey, cols);
      }
    }
  });

  if (formFields.length > 0) {
    // When an active variant form schema is loaded, only allow fields from that schema
    // PLUS strictly core applicant identity, contact, address, and signature metadata GUIDs.
    // Service-specific fields (education, exam elements, station class, etc.) are ONLY saved
    // when explicitly present and visible in the service's form schema.
    const coreApplicantMetadataGuids = [
      'fd000000-0000-0000-0000-000000000001', // fullName
      'fd000000-0000-0000-0000-000000000002', // birthDate
      'fd000000-0000-0000-0000-000000000003', // address
      'fd000000-0000-0000-0000-000000000004', // contactNo
      'fd000000-0000-0000-0000-000000000005', // email
      'fd000000-0000-0000-0000-000000000012', // signatureField
      'fd000000-0000-0000-0000-000000000013', // declarationCheckbox
      'fd000000-0000-0000-0000-000000000041', // sex
      'fd000000-0000-0000-0000-000000000042', // civilStatus
      'fd000000-0000-0000-0000-000000000043', // nationality
      'fd000000-0000-0000-0000-000000000051', // region
      'fd000000-0000-0000-0000-000000000052', // province
      'fd000000-0000-0000-0000-000000000053', // city
      'fd000000-0000-0000-0000-000000000054', // barangay
      'fd000000-0000-0000-0000-000000000055', // street
      'fd000000-0000-0000-0000-000000000056', // zipCode
      'fd000000-0000-0000-0000-000000000081', // companyName
      'fd000000-0000-0000-0000-000000000082', // representativeName
      'fd000000-0000-0000-0000-000000000083', // representativePosition
      'fd000000-0000-0000-0000-000000000086', // dtiSecRegistration
      'fd000000-0000-0000-0000-000000000088', // applicantName
      'fd000000-0000-0000-0000-000000000210', // middleName
      'fd000000-0000-0000-0000-000000000211', // suffix
    ];
    coreApplicantMetadataGuids.forEach((guid) => {
      validFieldIdSet.add(guid.toLowerCase().trim());
    });
  } else {
    // Fallback when no DB schema fields were loaded
    Object.values(FIELD_GUID_MAP).forEach((guid) => {
      validFieldIdSet.add(guid.toLowerCase().trim());
    });
  }

  const finalFieldValues: FormFieldValuePayload[] = [];
  const processedFieldIds = new Set<string>();

  synthesized.forEach((fv) => {
    const cleanId = (fv.fieldId || '').trim();
    const idLower = cleanId.toLowerCase();

    // If validFieldIdSet has registered IDs, only include recognized fields to avoid bogus GUIDs
    if (validFieldIdSet.size > 0 && !validFieldIdSet.has(idLower)) {
      return;
    }

    if (cleanId && !processedFieldIds.has(idLower)) {
      processedFieldIds.add(idLower);
      const cols = repeaterColumnsByFieldId.get(idLower);
      const sanitizedValue = cols ? pruneHiddenRepeaterRowKeys(fv.value, cols) : fv.value;
      finalFieldValues.push({
        fieldId: cleanId,
        fieldLabel: fv.fieldLabel,
        value: sanitizedValue,
      });
    }
  });

  // If validFieldIdSet was empty (e.g. no DB schema provided or draft), preserve all synthesized fields
  if (finalFieldValues.length === 0 && synthesized.length > 0) {
    synthesized.forEach((fv) => {
      const cleanId = (fv.fieldId || '').trim();
      const idLower = cleanId.toLowerCase();
      if (cleanId && !processedFieldIds.has(idLower)) {
        processedFieldIds.add(idLower);
        finalFieldValues.push({
          fieldId: cleanId,
          fieldLabel: fv.fieldLabel,
          value: fv.value,
        });
      }
    });
  }

  const fnFromFields = finalFieldValues.find(fv => {
    const l = (fv.fieldLabel || "").toLowerCase();
    return l.includes("first name") || l === "fname";
  })?.value?.trim();

  const lnFromFields = finalFieldValues.find(fv => {
    const l = (fv.fieldLabel || "").toLowerCase();
    return l.includes("last name") || l.includes("surname") || l === "lname";
  })?.value?.trim();

  const fullNameField = finalFieldValues.find(fv => {
    const l = (fv.fieldLabel || "").toLowerCase();
    return l.includes("full name") || l.includes("applicant name") || l === "name";
  })?.value?.trim() || "";

  let finalFirstName = app.firstName?.trim() || fnFromFields || "";
  let finalLastName = app.lastName?.trim() || lnFromFields || "";

  if (!finalFirstName && fullNameField) {
    const parts = fullNameField.split(/\s+/);
    finalFirstName = parts[0] || "";
    finalLastName = parts.slice(1).join(" ") || "";
  }

  const isComp = (app.applicantType || "").toLowerCase() === "company";
  const effectiveFirstName = finalFirstName || (isComp ? app.representativeFirstName || "" : "");
  const effectiveMiddleName = app.middleName || (isComp ? app.representativeMiddleName : undefined);
  const effectiveLastName = finalLastName || (isComp ? app.representativeLastName || "" : "");
  const effectiveSuffix = app.suffix || (isComp ? app.representativeSuffix : undefined);

  const emailVal = app.email?.trim() || finalFieldValues.find(fv => (fv.fieldLabel || '').toLowerCase().includes('email'))?.value?.trim() || "";
  const contactVal = app.contactNo?.trim() || finalFieldValues.find(fv => (fv.fieldLabel || '').toLowerCase().includes('contact') || (fv.fieldLabel || '').toLowerCase().includes('mobile'))?.value?.trim() || "";

  const compositeAddress = formatCompositeAddress({
    ...app,
    address: app.street ? undefined : app.address,
  });

  const addressVal = compositeAddress || app.address?.trim() || finalFieldValues.find(fv => (fv.fieldLabel || '').toLowerCase().includes('address') && !(fv.fieldLabel || '').toLowerCase().includes('email'))?.value?.trim() || "";

  const hasSponsoringCompany = isComp || Boolean(app.companyName && app.companyName.trim().length > 0);

  return {
    serviceId: app.serviceId || _service.id || undefined,
    serviceVariantId: app.selectedVariantId || undefined,
    secondaryServiceVariantId: app.secondaryServiceVariantId || undefined,
    includeModification: Boolean(app.includeModification),
    includeDuplicate: Boolean(app.includeDuplicate),
    applicantType: app.applicantType || "individual",
    companyName: hasSponsoringCompany ? (app.companyName || undefined) : undefined,
    representativeName: hasSponsoringCompany ? (app.representativeName || undefined) : undefined,
    dtiSecRegistration: hasSponsoringCompany ? (app.dtiSecRegistration || undefined) : undefined,
    firstName: effectiveFirstName,
    middleName: effectiveMiddleName || undefined,
    lastName: effectiveLastName,
    suffix: effectiveSuffix || undefined,
    email: emailVal,
    contactNumber: contactVal,
    address: addressVal,
    birthDate,
    sex: app.sex || undefined,
    civilStatus: app.civilStatus || undefined,
    nationality: app.nationality || undefined,
    zipCode: app.zipCode || undefined,
    schoolAttended: app.schoolName || undefined,
    courseTaken: app.courseDegree || undefined,
    yearGraduated: app.yearGraduated || undefined,
    eSignature: app.signatureUrl || undefined,
    formFieldValues: finalFieldValues,
  };
}
