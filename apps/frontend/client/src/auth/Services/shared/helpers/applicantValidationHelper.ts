import { NTCService } from "../../data/servicesData";
import { GeneralApplicantData } from "../types/generalApplicantTypes";
import { isValidContactNumber, isValidEmailAddress } from "../../../../shared/helpers/fieldValidators";
import { isServiceVariantIndividual } from "./applicantDisplayHelper";

export interface ServiceRequirementItem {
  id?: string;
  key?: string;
  name?: string;
  label?: string;
  title?: string;
  description?: string;
  hint?: string;
  isRequired?: boolean;
  required?: boolean;
  [key: string]: unknown;
}

export function isRequirementMandatory(req: ServiceRequirementItem | string): boolean {
  if (typeof req === "string") {
    const lower = req.toLowerCase().trim();
    return !(
      lower.includes("(optional)") ||
      lower.includes("[optional]") ||
      lower.endsWith("optional") ||
      lower.startsWith("optional")
    );
  }
  if (typeof req === "object" && req !== null) {
    if (req.isRequired !== undefined) return Boolean(req.isRequired);
    if (req.required !== undefined) return Boolean(req.required);
    const label = (req.name || req.label || req.title || req.description || "").toLowerCase().trim();
    return !(
      label.includes("(optional)") ||
      label.includes("[optional]") ||
      label.endsWith("optional") ||
      label.startsWith("optional")
    );
  }
  return true;
}

function isValidUploadEntry(val: unknown): boolean {
  if (val === null || val === undefined) return false;
  if (Array.isArray(val)) {
    return val.some((entry) => isValidUploadEntry(entry));
  }
  if (typeof val === "string") {
    const s = val.trim();
    const lower = s.toLowerCase();
    return s.length > 0 && lower !== "none" && lower !== "null" && lower !== "undefined";
  }
  if (typeof val === "object" && "storedFileId" in val && typeof val.storedFileId === "string" && val.storedFileId.trim().length > 0) {
    return true;
  }
  if (typeof val === "object" && "file" in val && Boolean(val.file)) {
    return true;
  }
  if (typeof val === "object" && "uri" in val && typeof val.uri === "string" && val.uri.trim().length > 0) {
    const u = val.uri.trim().toLowerCase();
    if (u !== "none" && u !== "null" && u !== "undefined") return true;
  }
  if (typeof val === "object" && "name" in val && typeof val.name === "string" && val.name.trim().length > 0) {
    const n = val.name.trim().toLowerCase();
    if (n !== "none" && n !== "null" && n !== "undefined") return true;
  }
  return false;
}

export function isRequirementUploaded(
  req: ServiceRequirementItem | string,
  idx: number,
  uploads: Record<string, unknown> | undefined
): boolean {
  if (!uploads) return false;
  const isReqObj = typeof req === "object" && req !== null;
  const reqId = isReqObj && req.id ? String(req.id).trim() : "";
  const reqLabel = (isReqObj ? (req.name || req.label || req.title || "") : req).trim();

  const candidateKeys = [
    reqId ? `req-${reqId}` : "",
    reqId,
    `req-${idx}`,
    `req-gen-${idx}`,
    idx.toString(),
    reqLabel,
    reqLabel.replace(/\*$/, "").trim(),
  ].filter(Boolean);

  for (const k of candidateKeys) {
    const val = uploads[k];
    if (isValidUploadEntry(val)) return true;
  }

  const uploadEntries = Object.entries(uploads);
  for (const [upKey, upVal] of uploadEntries) {
    if (!isValidUploadEntry(upVal)) continue;

    const upKeyLower = upKey.toLowerCase().trim();
    if (
      (reqId && upKeyLower.includes(reqId.toLowerCase())) ||
      (reqLabel && upKeyLower === reqLabel.toLowerCase()) ||
      (reqLabel && upKeyLower === reqLabel.replace(/\*$/, "").toLowerCase().trim()) ||
      upKeyLower === `req-${idx}` ||
      upKeyLower === `req-gen-${idx}`
    ) {
      return true;
    }
  }

  return false;
}

export const isGeneralApplicantComplete = (
  app: GeneralApplicantData,
  service?: NTCService,
  variantRequirements: Array<ServiceRequirementItem | string> = []
): boolean => {
  const hasVariantContext = Boolean(service || app.serviceId || app.selectedVariantId || app.selectedVariantName);
  const isIndividualApp =
    app.applicantType !== "company" ||
    (hasVariantContext &&
      isServiceVariantIndividual(
        service || (app.serviceId ? { id: app.serviceId, title: "" } : null),
        undefined,
        app.selectedVariantId,
        app.selectedVariantName
      ));

  const hasName = isIndividualApp
    ? (Boolean(app.firstName && app.firstName.trim().length > 0) && Boolean(app.lastName && app.lastName.trim().length > 0)) ||
      Boolean(
        app.formFieldValues?.some((fv) => {
          const idLower = (fv.fieldId || "").toLowerCase();
          const lblLower = (fv.fieldLabel || "").toLowerCase();
          const isCompanyOrRepField =
            idLower.includes("company") ||
            idLower.includes("corporate") ||
            idLower.includes("representative") ||
            lblLower.includes("company") ||
            lblLower.includes("corporate") ||
            lblLower.includes("representative");
          if (isCompanyOrRepField) return false;
          const isNameField =
            idLower.includes("fullname") ||
            idLower.includes("name") ||
            idLower.includes("applicant") ||
            lblLower.includes("full name") ||
            lblLower.includes("applicant name") ||
            lblLower.includes("name");
          return isNameField && Boolean(fv.value && fv.value.trim().length > 0);
        })
      )
    : Boolean(app.companyName && app.companyName.trim().length > 0) ||
      Boolean(
        app.formFieldValues?.some((fv) => {
          const idLower = (fv.fieldId || "").toLowerCase();
          const lblLower = (fv.fieldLabel || "").toLowerCase();
          if (idLower.includes("representative") || lblLower.includes("representative")) return false;
          const isCompNameField =
            idLower.includes("name") ||
            idLower.includes("fullname") ||
            idLower.includes("company") ||
            idLower.includes("applicant") ||
            lblLower.includes("name") ||
            lblLower.includes("applicant") ||
            lblLower.includes("company");
          return isCompNameField && Boolean(fv.value && fv.value.trim().length > 0);
        })
      );

  const hasEmail =
    Boolean(app.email && isValidEmailAddress(app.email)) ||
    Boolean(
      app.formFieldValues?.some(
        (fv) =>
          (fv.fieldId?.toLowerCase().includes("email") || fv.fieldLabel?.toLowerCase().includes("email")) &&
          fv.value &&
          isValidEmailAddress(fv.value.trim())
      )
    );

  const hasContact =
    Boolean(app.contactNo && isValidContactNumber(app.contactNo)) ||
    Boolean(
      app.formFieldValues?.some(
        (fv) =>
          (fv.fieldId?.toLowerCase().includes("contact") ||
            fv.fieldLabel?.toLowerCase().includes("contact") ||
            fv.fieldId?.toLowerCase().includes("phone") ||
            fv.fieldLabel?.toLowerCase().includes("phone") ||
            fv.fieldId?.toLowerCase().includes("mobile") ||
            fv.fieldLabel?.toLowerCase().includes("mobile")) &&
          fv.value &&
          fv.value.trim().length > 0
      )
    );

  if (!hasName || !hasEmail || !hasContact) {
    return false;
  }

  const reqList =
    variantRequirements && variantRequirements.length > 0
      ? variantRequirements
      : service?.requirements && service.requirements.length > 0
      ? service.requirements
      : [];

  if (reqList.length > 0) {
    const mandatoryList = reqList
      .map((req, idx) => ({ req, idx }))
      .filter(({ req }) => isRequirementMandatory(req));

    if (mandatoryList.length > 0) {
      const allMandatoryUploaded = mandatoryList.every(({ req, idx }) =>
        isRequirementUploaded(req, idx, app.uploads)
      );

      if (!allMandatoryUploaded) {
        // Fallback if reqList only has plain strings (without requirement IDs) while app.uploads stores keys by requirement UUID (`req-<uuid>`)
        const allItemsLackIds = mandatoryList.every(
          ({ req }) => typeof req === "string" || !req.id
        );
        const validUploadedCount = app.uploads
          ? Object.values(app.uploads).filter((v) => isValidUploadEntry(v)).length
          : 0;
        if (!(allItemsLackIds && validUploadedCount >= mandatoryList.length)) {
          return false;
        }
      }
    }
  }

  return true;
};
