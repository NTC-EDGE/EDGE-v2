import {
  EffectiveFieldState,
  FieldAccessMode,
  FieldAccessPolicy,
  FieldDto,
  FormSectionDto,
  FormVariantFlags,
  DynamicFormRendererProps,
  SectionRepeatConfig,
} from "./dynamicFormTypes";
import {
  FIELD_ID_FULL_NAME,
  FIELD_ID_BIRTH_DATE,
  FIELD_ID_REGION,
  FIELD_ID_PROVINCE,
  FIELD_ID_CITY,
  FIELD_ID_BARANGAY,
  FIELD_ID_ENTITY_TYPE,
  FIELD_ID_COMPANY_NAME,
  FIELD_ID_APPLICANT_NAME,
  FIELD_ID_REP_NAME,
  FIELD_ID_DTI_SEC_REG,
} from "../../constants/fieldIds";

export function buildFormVariantFlags(
  serviceCategory?: string,
  serviceTitle?: string,
  selectedVariantId?: string,
  variants: DynamicFormRendererProps["variants"] = [],
  variantElements: DynamicFormRendererProps["variantElements"] = [],
  applicantType?: "individual" | "company",
  includeModification?: boolean
): FormVariantFlags {
  const catLower = (serviceCategory || "").trim().toLowerCase();
  const titLower = (serviceTitle || "").trim().toLowerCase();
  const matchedVariant = variants.find((v) => String(v.id) === String(selectedVariantId)) || variants[0];
  const varDesc = (matchedVariant?.description || matchedVariant?.name || "").trim().toLowerCase();
  const varType = (matchedVariant?.type || "").trim().toLowerCase();

  const isVas = catLower.includes("certificate") && (titLower.includes("value-added") || titLower.includes("vas") || varDesc.includes("vas") || varDesc.includes("value-added"));
  const isDuplicateCopy = varDesc.includes("duplicate");
  const isCertifiedTrueCopy = varDesc.includes("certified true copy") || varDesc.includes("true copy");
  const isCopyOfCert = (catLower.includes("certificate") || catLower.includes("permit")) && (titLower.includes("copy") || titLower.includes("ntc 1-21") || titLower.includes("ntc_1_21") || isDuplicateCopy || isCertifiedTrueCopy);
  const isAmateurPermitService = catLower.includes("permit") && (titLower.includes("amateur") || titLower.includes("ntc 1-09") || titLower.includes("ntc_1_09") || varDesc.includes("amateur"));
  const isAeroService =
    catLower.includes("aeronautical") ||
    titLower.includes("aeronautical") ||
    varDesc.includes("aeronautical") ||
    (serviceTitle || "").trim().toLowerCase().includes("aeronautical");
  const isAeroStationPurchase =
    isAeroService &&
    varDesc.includes("permit to purchase") &&
    (varDesc.includes("aeronautical station") || !varDesc.includes("aircraft"));
  const isAeroStationPossess =
    isAeroService &&
    (varDesc.includes("permit to possess") || varDesc.includes("possess")) &&
    !varDesc.includes("purchase") &&
    !varDesc.includes("storage") &&
    (varDesc.includes("aeronautical station") || !varDesc.includes("aircraft"));
  const isAmateurPurchasePossessVariant =
    isAmateurPermitService &&
    !varDesc.includes("storage") &&
    (varDesc.includes("purchase/possess") ||
      varDesc.includes("purchase / possess") ||
      varDesc.includes("purchase to possess") ||
      varDesc.includes("purchase and possess") ||
      titLower.includes("purchase/possess") ||
      titLower.includes("purchase / possess") ||
      titLower.includes("purchase to possess") ||
      titLower.includes("purchase and possess"));
  const isAmateurPurchaseVariant =
    isAmateurPermitService &&
    !varDesc.includes("storage") &&
    (varDesc.includes("permit to purchase") ||
      varDesc.includes("purchase/possess") ||
      varDesc.includes("purchase to possess") ||
      titLower.includes("permit to purchase") ||
      titLower.includes("purchase/possess") ||
      titLower.includes("purchase to possess") ||
      (varDesc.includes("purchase") && !varDesc.includes("sell")));
  const isAmateurSellTransfer =
    isAmateurPermitService &&
    (varDesc.includes("sell") || varDesc.includes("transfer") || titLower.includes("sell") || titLower.includes("transfer"));
  const isAmateurStorageVariant =
    isAmateurPermitService &&
    (varDesc.includes("storage") || titLower.includes("storage"));
  const isAmateurCert = catLower.includes("certificate") && (titLower.includes("amateur") || titLower.includes("ntc 1-03") || titLower.includes("ntc_1_03"));
  const isCpeAccreditation = catLower.includes("accreditation") && (titLower.includes("customer premises") || titLower.includes("cpe"));
  const isRocService = catLower.includes("certificate") && (titLower.includes("radio operator certificates (roc)") || titLower.includes("ntc 1-02"));
  const isModification =
    varType.includes("modification") ||
    varDesc.includes("modification") ||
    Boolean(includeModification);
  const isRenewal = varType.includes("renewal") || varDesc.includes("renewal");
  const isRenewalOrMod = isRenewal || isModification;
  const isLifetimeSupplementary = varDesc.includes("lifetime amateur radio station supplementary");
  const isVanity = varDesc.includes("vanity call sign") || varDesc.includes("vanity");
  const isVanityRen = isVanity && (varType.includes("renewal") || varDesc.includes("renewal"));
  const isVanityNew = isVanity && !isVanityRen;
  const isSpecialEvent = varDesc.includes("special event");
  const isForeignVisitor = varDesc.includes("foreign visitor");
  const isVanityOrSpecialEvent = isVanity || isSpecialEvent;
  const isNonIndividualEntity = applicantType === "company" || isAeroStationPurchase || isAeroStationPossess || (!applicantType && matchedVariant?.isIndividual === false && !isVanityOrSpecialEvent);
  const isIndividualVar = !isNonIndividualEntity;
  const showElements = !isCopyOfCert && variantElements.length > 0 && !isLifetimeSupplementary && !varDesc.includes("special radio operator");
  const isLicenseService = catLower.includes("license") || titLower.includes("license") || titLower.includes("ntc 1-04") || titLower.includes("ntc 1-11");
  const isEquipOrMpPermit = catLower.includes("permit") && (titLower.includes("equipment") || titLower.includes("mobile phone") || titLower.includes("ntc 1-18")) && !varDesc.includes("transport");
  const isForeignPilot = varDesc.includes("foreign pilot");
  const showNumberOfYears =
    !isDuplicateCopy &&
    !isCertifiedTrueCopy &&
    !isModification &&
    !isLifetimeSupplementary &&
    !varDesc.includes("lifetime") &&
    ((isVas && isRenewal) ||
      isCpeAccreditation ||
      isEquipOrMpPermit ||
      (isRocService && !isForeignPilot) ||
      isAmateurCert ||
      isLicenseService ||
      (isAmateurPermitService && (isForeignVisitor || isVanityNew || isVanityRen || isSpecialEvent)));
  const isPermitService =
    catLower.includes("permit") ||
    titLower.includes("permit") ||
    varDesc.includes("permit") ||
    isAmateurPermitService;

  return {
    catLower,
    titLower,
    varDesc,
    varType,
    isVas,
    isDuplicateCopy,
    isCertifiedTrueCopy,
    isCopyOfCert,
    isAmateurPermitService,
    isAeroService,
    isAeroStationPurchase,
    isAeroStationPossess,
    isAmateurPurchaseVariant,
    isAmateurPurchasePossessVariant,
    isAmateurStorageVariant,
    isAmateurSellTransfer,
    isAmateurCert,
    isCpeAccreditation,
    isRocService,
    isModification,
    isRenewal,
    isRenewalOrMod,
    isLifetimeSupplementary,
    isVanity,
    isVanityRen,
    isVanityNew,
    isSpecialEvent,
    isForeignVisitor,
    isVanityOrSpecialEvent,
    isNonIndividualEntity,
    isIndividualVar,
    showElements,
    showNumberOfYears,
    isPermitService,
  };
}

export function getElementFieldLabel(category?: string, title?: string): string {
  const cat = (category || "").toLowerCase();
  const tit = (title || "").toLowerCase();

  if (cat.includes("certificate") || tit.includes("certificate") || tit.includes("cert")) return "Type of Certificate";
  if (cat.includes("license") || cat.includes("licence") || tit.includes("license") || tit.includes("licence")) {
    if (tit.includes("amateur") || tit.includes("station") || tit.includes("radio")) return "Class of Station";
    return "Type of License";
  }
  if (cat.includes("permit") || tit.includes("permit")) return "Type of Permit";
  if (cat.includes("exam") || tit.includes("exam") || tit.includes("admission") || tit.includes("operator examination")) return "Exam Element / Station Class";
  if (cat.includes("accreditation") || tit.includes("accreditation")) return "Accreditation Category";
  return "Classification / Element";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export interface ValidationRulesMetadata {
  cols?: 1 | 2;
  placeholder?: string;
  defaultValue?: string;
  helpText?: string;
  minLength?: number;
  maxLength?: number;
  min?: number;
  max?: number;
  acceptedFileTypes?: string;
  maxFileSizeMb?: number;
}

export function parseValidationRulesMetadata(field: FieldDto): ValidationRulesMetadata {
  const meta: ValidationRulesMetadata = {};
  let parsed: unknown = field.validationRules;

  if (typeof parsed === "string" && parsed.trim().length > 0) {
    try {
      parsed = JSON.parse(parsed.trim());
      if (typeof parsed === "string" && (parsed.trim().startsWith("{") || parsed.trim().startsWith("["))) {
        parsed = JSON.parse(parsed.trim());
      }
    } catch {
      return meta;
    }
  }

  if (isRecord(parsed)) {
    if (parsed.cols === 1 || parsed.cols === 2) {
      meta.cols = parsed.cols;
    }
    if (typeof parsed.placeholder === "string" && parsed.placeholder.trim().length > 0) {
      meta.placeholder = parsed.placeholder.trim();
    }
    const rawDefault =
      typeof parsed.defaultValue === "string"
        ? parsed.defaultValue
        : typeof parsed.standardValue === "string"
        ? parsed.standardValue
        : undefined;
    if (rawDefault !== undefined && rawDefault.length > 0) {
      meta.defaultValue = rawDefault;
    }
    if (typeof parsed.helpText === "string" && parsed.helpText.trim().length > 0) {
      meta.helpText = parsed.helpText.trim();
    }
    if (typeof parsed.minLength === "number") meta.minLength = parsed.minLength;
    if (typeof parsed.maxLength === "number") meta.maxLength = parsed.maxLength;
    if (typeof parsed.min === "number") meta.min = parsed.min;
    if (typeof parsed.max === "number") meta.max = parsed.max;
    if (typeof parsed.acceptedFileTypes === "string") meta.acceptedFileTypes = parsed.acceptedFileTypes;
    if (typeof parsed.maxFileSizeMb === "number") meta.maxFileSizeMb = parsed.maxFileSizeMb;
  }
  return meta;
}

export function parseOptions(field: FieldDto): Array<{ label: string; value: string }> {
  const normalizeItem = (item: unknown): { label: string; value: string } | null => {
    if (item === null || item === undefined) return null;
    if (typeof item === "string") {
      const trimmed = item.trim();
      return trimmed.length > 0 ? { label: trimmed, value: trimmed } : null;
    }
    if (typeof item === "number" || typeof item === "boolean") {
      const str = String(item);
      return { label: str, value: str };
    }
    if (isRecord(item)) {
      const rawLabel = item["label"];
      const rawName = item["name"];
      const rawValue = item["value"];
      const rawId = item["id"];
      let label =
        typeof rawLabel === "string"
          ? rawLabel.trim()
          : typeof rawName === "string"
          ? rawName.trim()
          : typeof rawValue === "string"
          ? rawValue.trim()
          : "";
      let value =
        typeof rawValue === "string"
          ? rawValue.trim()
          : typeof rawId === "string"
          ? rawId.trim()
          : label;
      const isDefaultLabel = /^option\s*\d+$/i.test(label);
      const isDefaultVal = /^option[_\s]*\d+$/i.test(value);
      if (isDefaultLabel && value.length > 0 && !isDefaultVal) {
        label = value;
      }
      if (label.length > 0 || value.length > 0) {
        return {
          label: label.length > 0 ? label : value,
          value: value.length > 0 ? value : label,
        };
      }
    }
    return null;
  };

  // 1. Parsed from validationRules (always reflects the latest saved Form Builder JSON)
  if (field.validationRules !== null && field.validationRules !== undefined) {
    let parsed: unknown = field.validationRules;
    if (typeof parsed === "string" && parsed.trim().length > 0) {
      try {
        parsed = JSON.parse(parsed.trim());
        if (typeof parsed === "string" && (parsed.trim().startsWith("{") || parsed.trim().startsWith("["))) {
          parsed = JSON.parse(parsed.trim());
        }
      } catch {
        parsed = null;
      }
    }

    let targetArray: unknown[] | null = null;
    if (Array.isArray(parsed)) {
      targetArray = parsed;
    } else if (isRecord(parsed)) {
      const rawOpts = parsed["options"];
      if (Array.isArray(rawOpts)) {
        targetArray = rawOpts;
      }
    }

    if (targetArray !== null && targetArray.length > 0) {
      const list: Array<{ label: string; value: string }> = [];
      for (let i = 0; i < targetArray.length; i++) {
        const norm = normalizeItem(targetArray[i]);
        if (norm !== null) {
          list.push(norm);
        }
      }
      if (list.length > 0) {
        return list;
      }
    }
  }

  // 2. Direct field.options fallback (if provided in DTO)
  if (field.options !== null && field.options !== undefined && Array.isArray(field.options) && field.options.length > 0) {
    const list: Array<{ label: string; value: string }> = [];
    for (let i = 0; i < field.options.length; i++) {
      const norm = normalizeItem(field.options[i]);
      if (norm !== null) {
        list.push(norm);
      }
    }
    if (list.length > 0) {
      return list;
    }
  }

  return [];
}

export function getFieldSortPriority(field: FieldDto, defaultIndex: number): number {
  if (!field) return defaultIndex;
  const labelLower = (field.label || "").toLowerCase().trim();
  const idLower = (field.fieldId || field.id || "").toLowerCase().trim();

  // Company / Applicant Name topmost in Applicant Details
  if (
    idLower === "applicantname" ||
    idLower === "companyname" ||
    idLower === "businessname" ||
    idLower === FIELD_ID_COMPANY_NAME.toLowerCase() ||
    idLower === FIELD_ID_APPLICANT_NAME.toLowerCase() ||
    labelLower === "applicant name" ||
    labelLower === "company / business name" ||
    labelLower === "company name" ||
    labelLower === "business / registered entity name" ||
    labelLower === "business name"
  ) {
    return 0;
  }

  // Representative Name right after Applicant Name
  if (
    idLower === "representativename" ||
    idLower === FIELD_ID_REP_NAME.toLowerCase() ||
    labelLower.includes("representative") ||
    labelLower.includes("authorized representative")
  ) {
    return 1;
  }

  // Entity Type and SEC/DTI Registration Number in Row 2
  if (idLower === "entitytype" || idLower === FIELD_ID_ENTITY_TYPE.toLowerCase() || labelLower === "entity type" || labelLower.includes("entity type")) return 2;
  if (idLower === "dtisecregistration" || idLower === "dti_sec_registration" || idLower === FIELD_ID_DTI_SEC_REG.toLowerCase() || labelLower.includes("sec / dti") || labelLower.includes("sec/dti") || labelLower.includes("dti / sec") || labelLower.includes("dti/sec")) return 3;

  // Personal Identity Fields
  if (labelLower.includes("full name") || labelLower.includes("legal name") || idLower === "fullname" || idLower === FIELD_ID_FULL_NAME.toLowerCase()) return 3;
  if (labelLower.includes("birth") || idLower === "birthdate" || idLower === FIELD_ID_BIRTH_DATE.toLowerCase()) return 4;
  if (labelLower.includes("sex") || labelLower.includes("gender")) return 5;
  if (labelLower.includes("civil status")) return 6;
  if (labelLower.includes("nationality") || labelLower.includes("citizenship")) return 7;

  // Address Fields
  if (labelLower === "region" || idLower === "region" || idLower === FIELD_ID_REGION.toLowerCase()) return 10;
  if (labelLower === "province" || idLower === "province" || idLower === FIELD_ID_PROVINCE.toLowerCase()) return 20;
  if (labelLower === "city" || labelLower.includes("city / municipality") || labelLower.includes("municipality") || idLower === "city" || idLower === FIELD_ID_CITY.toLowerCase()) return 30;
  if (labelLower === "barangay" || idLower === "barangay" || idLower === FIELD_ID_BARANGAY.toLowerCase()) return 40;
  if (labelLower.includes("street") || idLower === "street" || labelLower.includes("unit") || labelLower.includes("building") || idLower === "address" || labelLower === "complete address") return 50;
  if (labelLower.includes("zip") || labelLower.includes("postal") || idLower === "zipcode" || idLower === "postalcode") return 60;

  // Contact Fields
  if (labelLower.includes("contact") || labelLower.includes("mobile") || labelLower.includes("phone") || idLower === "contactno" || idLower === "mobileno") return 70;
  if (labelLower.includes("email") || idLower === "email") return 80;

  // Technical Personnel Fields (Supervising Engineer & Technician)
  if (idLower === "supervisingengineer" || labelLower === "supervising engineer") return 90;
  if (idLower === "supervisingengineercertno" || idLower === "certificateectno" || labelLower === "certificate/ect no." || (labelLower.includes("certificate/ect") && !labelLower.includes("expiry"))) return 91;
  if (idLower === "supervisingengineerexpirydate" || idLower === "certificateectexpirydate" || labelLower.includes("certificate/ect no. date of expiry") || labelLower.includes("certificate/ect date of expiry")) return 92;
  if (idLower === "technicianname" || labelLower === "technician name") return 93;
  if (idLower === "techniciancertno" || labelLower === "certificate/number" || (labelLower.includes("certificate/number") && !labelLower.includes("expiry"))) return 94;
  if (idLower === "technicianexpirydate" || labelLower.includes("certificate/number date of expiry") || (labelLower.includes("expiry") && defaultIndex > 2)) return 95;

  // Station / Equipment fields
  if (idLower === "noofyears" || idLower === "no_of_years" || labelLower.includes("number of years") || labelLower.includes("no. of years")) return 200.5;
  if (idLower === "preferredcallsign" || idLower === "preferred_call_sign" || labelLower.includes("preferred call sign") || labelLower.includes("preferred")) return 201;
  if ((idLower === "callsign" || labelLower.includes("call sign")) && !idLower.includes("preferred") && !labelLower.includes("preferred")) return 201.5;
  if (idLower === "servicearea" || labelLower.includes("points of comm") || labelLower.includes("service area")) return 202;
  if (idLower === "frequency" || labelLower.includes("frequency: within") || labelLower === "frequency") return 203;
  if (idLower === "bandwidth" || labelLower === "bandwidth") return 204;
  if (idLower === "bandwidthunit" || labelLower === "unit") return 205;
  if (idLower === "emission" || labelLower === "emission") return 206;
  if (idLower === "poweroutput" || labelLower.includes("power output")) return 207;
  if (idLower === "hoursofoperation" || labelLower.includes("hours of operation")) return 208;
  if (idLower === "stationclass" || labelLower.includes("station class") || labelLower.includes("class of station")) return 209;
  if (idLower === "exactlocation" || labelLower.includes("exact location")) return 210;
  if (idLower === "longitude" || labelLower.includes("longitude")) return 211;
  if (idLower === "latitude" || labelLower.includes("latitude")) return 212;
  if (idLower === "configuration" || labelLower.includes("configuration")) return 213;
  if (idLower === "datarate" || labelLower.includes("data rate")) return 214;
  if (idLower === "remarks" || labelLower.includes("remarks")) return 215;
  if (idLower === "equipmentdetails" || labelLower.includes("particulars of equipment")) return 216;

  return 300 + defaultIndex;
}

export function getSectionTitle(
  sec: FormSectionDto,
  flagsOrAmateurPermit: FormVariantFlags | boolean,
  isAmateurPurchaseVariant?: boolean,
  isVanityOrSpecialEvent?: boolean,
  isForeignVisitor?: boolean,
  isAmateurSellTransfer?: boolean,
  isAeroStationPurchase?: boolean
): string {
  const isAmateurPermitService =
    typeof flagsOrAmateurPermit === "object"
      ? flagsOrAmateurPermit.isAmateurPermitService
      : flagsOrAmateurPermit;
  const isStorage =
    typeof flagsOrAmateurPermit === "object"
      ? flagsOrAmateurPermit.isAmateurStorageVariant
      : false;
  const isPurchase =
    typeof flagsOrAmateurPermit === "object"
      ? flagsOrAmateurPermit.isAmateurPurchaseVariant
      : Boolean(isAmateurPurchaseVariant);
  const isVanitySpecial =
    typeof flagsOrAmateurPermit === "object"
      ? flagsOrAmateurPermit.isVanityOrSpecialEvent
      : Boolean(isVanityOrSpecialEvent);
  const isForeign =
    typeof flagsOrAmateurPermit === "object"
      ? flagsOrAmateurPermit.isForeignVisitor
      : Boolean(isForeignVisitor);
  const isSellTransfer =
    typeof flagsOrAmateurPermit === "object"
      ? flagsOrAmateurPermit.isAmateurSellTransfer
      : Boolean(isAmateurSellTransfer);
  const isAeroPurchase =
    typeof flagsOrAmateurPermit === "object"
      ? flagsOrAmateurPermit.isAeroStationPurchase
      : Boolean(isAeroStationPurchase);

  if (isAmateurPermitService || isAeroPurchase) {
    const k = (sec.key || sec.id || "").trim().toLowerCase();
    const t = (sec.title || "").trim().toLowerCase();
    if (k === "applicant" || t.includes("applicant")) return "Applicant Details";
    if (k === "stationequipment" || k === "proposedstation" || t.includes("station/equipment") || t.includes("proposed station") || t.includes("station") || k === "particulars" || t.includes("particulars")) {
      if (isStorage) return "Station/Equipment";
      if (isPurchase || isVanitySpecial) return "Particulars";
      if (isSellTransfer) return "Particulars of Station, Equipment & Antenna";
      if (isForeign) return "Particulars of Equipment";
      return "Particulars of Proposed Station / Equipment";
    }
    if (k === "sourceofequipment" || t.includes("source")) return "Source of Equipment";
    if (k === "intendeduse" || t.includes("intended")) return "Intended Use of Equipment";
    if (k === "declaration" || t.includes("declaration") || t.includes("acknowledgement")) {
      return "Acknowledgement & Applicant Signature";
    }
  }
  return sec.title;
}

export interface FormEvaluationContext {
  serviceCategory?: string;
  serviceTitle?: string;
  serviceName?: string;
  serviceCode?: string;
  applicationType?: string;
  variantType?: string;
  variantId?: string;
  variantName?: string;
  variantDescription?: string;
  secondaryVariantId?: string;
  secondaryVariantType?: string;
  secondaryVariantName?: string;
  secondaryVariantDescription?: string;
  includeModification?: boolean;
  includeDuplicate?: boolean;
  elementCodes?: string[];
  elementNames?: string[];
  applicantType?: "individual" | "company";
  formValues?: Record<string, string>;
}

export interface SingleDependencyRule {
  fieldId?: string;
  fieldKey?: string;
  fieldLabel?: string;
  operator?: string;
  value?: unknown;
}

const SEMANTIC_FIELD_ALIASES: Record<string, string[]> = {
  loss_reason: ["fd000000-0000-0000-0000-000000000313", "incident type", "loss_reason"],
  "fd000000-0000-0000-0000-000000000313": ["loss_reason", "incident type", "fd000000-0000-0000-0000-000000000313"],
  complaint_types: ["fd000000-0000-0000-0000-000000000327", "nature of complaint", "complaint_types"],
  "fd000000-0000-0000-0000-000000000327": ["complaint_types", "nature of complaint", "fd000000-0000-0000-0000-000000000327"],
  knownbyanothername: ["fd000000-0000-0000-0000-000000000234", "known by other name", "knownbyanothername", "known_by_other_name"],
  "fd000000-0000-0000-0000-000000000234": ["knownbyanothername", "known by other name", "fd000000-0000-0000-0000-000000000234"],
  action_requested: ["fd000000-0000-0000-0000-000000000307", "action requested", "action_requested"],
  "fd000000-0000-0000-0000-000000000307": ["action_requested", "action requested", "fd000000-0000-0000-0000-000000000307"],
};

export function resolveFieldValue(formValues: Record<string, string>, dep: SingleDependencyRule): string | undefined {
  if (dep.fieldKey && typeof formValues[dep.fieldKey] === "string") {
    return formValues[dep.fieldKey];
  }
  if (dep.fieldId && typeof formValues[dep.fieldId] === "string") {
    return formValues[dep.fieldId];
  }
  if (dep.fieldLabel && typeof formValues[dep.fieldLabel] === "string") {
    return formValues[dep.fieldLabel];
  }

  const baseKeys = [dep.fieldKey, dep.fieldId, dep.fieldLabel]
    .filter((k): k is string => typeof k === "string" && k.length > 0)
    .map((k) => k.toLowerCase().trim());

  if (baseKeys.length === 0) return undefined;

  const expandedKeys = new Set<string>(baseKeys);
  for (const k of baseKeys) {
    const aliases = SEMANTIC_FIELD_ALIASES[k];
    if (aliases) {
      for (const a of aliases) {
        expandedKeys.add(a.toLowerCase().trim());
      }
    }
  }

  for (const [key, val] of Object.entries(formValues)) {
    if (expandedKeys.has(key.toLowerCase().trim())) {
      return val;
    }
  }

  return undefined;
}

function extractNormalizedValueTokens(rawVal: string): string[] {
  const trimmed = rawVal.trim();
  if (trimmed.length === 0) return [];
  if (trimmed.startsWith("[")) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        const list: string[] = [];
        for (const item of parsed) {
          const s = typeof item === "string" ? item.trim().toLowerCase() : String(item).trim().toLowerCase();
          if (s.length > 0) list.push(s);
        }
        return list;
      }
    } catch {
      // Fall through to comma splitting
    }
  }
  return trimmed
    .split(",")
    .map((p) => p.trim().toLowerCase())
    .filter((p) => p.length > 0);
}

export function checkSingleDependency(dep: SingleDependencyRule, formValues: Record<string, string>): boolean {
  const rawParentVal = resolveFieldValue(formValues, dep);
  const parentVal = rawParentVal !== undefined ? rawParentVal.trim() : "";
  const parentLower = parentVal.toLowerCase();
  const parentTokens = extractNormalizedValueTokens(parentVal);
  const op = (dep.operator || "equals").toLowerCase();

  if (op === "notempty" || op === "is_not_empty") {
    return parentVal.length > 0;
  }

  if (op === "isempty" || op === "is_empty") {
    return parentVal.length === 0;
  }

  if (op === "in") {
    if (Array.isArray(dep.value)) {
      return dep.value.some((item) => {
        const itemStr = typeof item === "string" ? item.trim().toLowerCase() : String(item).trim().toLowerCase();
        return itemStr === parentLower || parentTokens.includes(itemStr);
      });
    }
    return false;
  }

  const expectedStr =
    typeof dep.value === "string"
      ? dep.value.trim().toLowerCase()
      : dep.value !== null && dep.value !== undefined
      ? String(dep.value).trim().toLowerCase()
      : "";

  if (op === "notequals" || op === "not_equals") {
    return parentLower !== expectedStr && !parentTokens.includes(expectedStr);
  }

  if (op === "contains") {
    return expectedStr.length > 0 && parentLower.includes(expectedStr);
  }

  // Default: equals (supports single-select dropdown/radio AND multi-select checkbox comma/JSON tokens)
  return parentLower === expectedStr || (expectedStr.length > 0 && parentTokens.includes(expectedStr));
}

function toStringArray(val: unknown): string[] {
  if (typeof val === "string" && val.trim().length > 0) {
    return [val.trim()];
  }
  if (Array.isArray(val)) {
    return val
      .filter((item): item is string => typeof item === "string" && item.trim().length > 0)
      .map((item) => item.trim());
  }
  return [];
}

export function matchesVariantRule(v: string, context: FormEvaluationContext): boolean {
  const normalizeAlphaNum = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
  const vUpper = v.toUpperCase().trim();
  const normV = normalizeAlphaNum(v);
  if (!normV || vUpper === "__NONE__") return false;

  const vType = (context.variantType || "").toUpperCase().trim();
  const vId = (context.variantId || "").trim();
  const vDesc = (context.variantDescription || "").toUpperCase().trim();
  const vName = (context.variantName || "").toUpperCase().trim();
  const vCombined = vDesc && vType ? `${vDesc} (${vType})` : vDesc || vType;
  const normCombined = normalizeAlphaNum(vCombined);
  const normType = normalizeAlphaNum(vType);
  const normDesc = normalizeAlphaNum(vDesc);
  const normName = normalizeAlphaNum(vName);
  const normId = normalizeAlphaNum(vId);

  // 1. Direct ID match
  if (vId.length > 0 && (v === vId || normV === normId)) {
    return true;
  }

  // 2. Direct exact normalized match
  if (
    (normCombined.length > 0 && normV === normCombined) ||
    (normName.length > 0 && normV === normName) ||
    (normDesc.length > 0 && normV === normDesc) ||
    (normType.length > 0 && normV === normType)
  ) {
    return true;
  }

  // 3. Parentheses handling: e.g. v = "Commercial Broadcast (New)" or "Radio Operator Certificates (ROC) (New)"
  if (v.includes("(")) {
    const vParenMatch = v.match(/\(([^()]+)\)\s*$/) ?? v.match(/\(([^)]+)\)/);
    const parenContent = vParenMatch ? normalizeAlphaNum(vParenMatch[1]) : "";
    const baseContent = normalizeAlphaNum(v.replace(/\([^()]*\)\s*$/, ""));

    const baseMatches =
      baseContent.length >= 3 &&
      ((normDesc.length >= 3 && (normDesc.includes(baseContent) || baseContent.includes(normDesc))) ||
        (normName.length >= 3 && (normName.includes(baseContent) || baseContent.includes(normName))) ||
        (normCombined.length >= 3 && (normCombined.includes(baseContent) || baseContent.includes(normCombined))));

    const isNaParen = parenContent === "na";
    const parenMatches =
      (parenContent.length > 0 && normType.length > 0 && parenContent === normType) ||
      (isNaParen && (normType.length === 0 || normType === "na")) ||
      (normType.length === 0 && parenContent.length > 0);

    if (baseMatches && parenMatches) {
      return true;
    }
    if (parenContent.length > 0 && normType.length > 0 && parenContent !== normType) {
      return false;
    }
  }

  // 4. Containment match for non-parenthesized rules (e.g. v = "Commercial Broadcast")
  // Prevent short application-type words like "new" from falsely matching "renewal" via substring containment!
  const DISTINCT_VARIANT_TYPES = new Set([
    "new",
    "renewal",
    "modification",
    "duplicate",
    "reissuance",
    "transfer",
    "upgrade",
    "storage",
    "purchase",
    "possess",
  ]);
  const isDistinctTypeWord = (tok: string): boolean => DISTINCT_VARIANT_TYPES.has(tok);

  if (normV.length >= 4 && !isDistinctTypeWord(normV)) {
    const canContain = (candidate: string): boolean => {
      if (candidate.length < 4 || isDistinctTypeWord(candidate)) return false;
      return candidate.includes(normV) || normV.includes(candidate);
    };
    if (canContain(normDesc) || canContain(normName) || canContain(normCombined)) {
      return true;
    }
  } else if (isDistinctTypeWord(normV)) {
    const wordRe = new RegExp(`\\b${normV}\\b`, "i");
    if (
      (vDesc.length > 0 && wordRe.test(vDesc)) ||
      (vName.length > 0 && wordRe.test(vName)) ||
      (vCombined.length > 0 && wordRe.test(vCombined))
    ) {
      return true;
    }
  }

  return false;
}

function buildActiveVariantContexts(context: FormEvaluationContext): FormEvaluationContext[] {
  const contexts: FormEvaluationContext[] = [context];
  const primaryTypeLower = (context.variantType || "").toLowerCase().trim();

  if (
    (Boolean(context.includeModification) || Boolean(context.secondaryVariantId)) &&
    primaryTypeLower !== "modification"
  ) {
    const secType = context.secondaryVariantType || "Modification";
    const secName = context.secondaryVariantName || secType;
    const secDesc = context.secondaryVariantDescription || secName;
    contexts.push({
      ...context,
      variantId: context.secondaryVariantId || context.variantId,
      variantType: secType,
      applicationType: secType,
      variantName: secName,
      variantDescription: secDesc,
    });
  }

  if (Boolean(context.includeDuplicate) && primaryTypeLower !== "duplicate") {
    contexts.push({
      ...context,
      variantId: undefined,
      variantType: "Duplicate",
      applicationType: "Duplicate",
      variantName: "Duplicate",
      variantDescription: "Duplicate",
    });
  }

  return contexts;
}

export function evaluateContextOnlyVisibility(
  condition: string | null | undefined,
  context: FormEvaluationContext
): boolean {
  if (!condition || !condition.trim()) return true;

  const activeContexts = buildActiveVariantContexts(context);

  try {
    const trimmed = condition.trim();

    // 1. JSON Rule Syntax
    if (trimmed.startsWith("{")) {
      const rule: unknown = JSON.parse(trimmed);
      if (!isRecord(rule)) return true;

      // Service Match (For forms shared across multiple services)
      const services = toStringArray(rule.services);
      if (services.length > 0) {
        const sTitle = (context.serviceTitle || "").toLowerCase().trim();
        const sName = (context.serviceName || "").toLowerCase().trim();
        const sCode = (context.serviceCode || "").toLowerCase().trim();
        const matchesService = services.some((s) => {
          const sLower = s.toLowerCase().trim();
          return (
            sLower === sTitle ||
            sLower === sName ||
            sLower === sCode ||
            (sTitle.length > 0 && sTitle.includes(sLower)) ||
            (sLower.length > 0 && sLower.includes(sTitle))
          );
        });
        if (!matchesService) return false;
      }

      // Service Code Match
      const serviceCodes = toStringArray(rule.serviceCodes);
      if (serviceCodes.length > 0) {
        const sCode = (context.serviceCode || "").toLowerCase().trim();
        const matchesCode = serviceCodes.some(
          (c) => c.toLowerCase().trim() === sCode
        );
        if (!matchesCode) return false;
      }

      // Application Type & Variant Description Match (union across combined primary + secondary contexts)
      const appTypes = [
        ...toStringArray(rule.applicationTypes),
        ...toStringArray(rule.variantDescription),
      ];
      if (appTypes.length > 0) {
        const matchesAppType = activeContexts.some((ctx) => {
          const appType = (ctx.applicationType || "").toLowerCase().trim();
          const vType = (ctx.variantType || "").toLowerCase().trim();
          const vDesc = (ctx.variantDescription || "").toLowerCase().trim();
          const vName = (ctx.variantName || "").toLowerCase().trim();
          return appTypes.some((t) => {
            const tLower = t.toLowerCase().trim();
            return (
              tLower === appType ||
              tLower === vType ||
              tLower === vDesc ||
              tLower === vName ||
              (vDesc.length > 0 && vDesc.includes(tLower)) ||
              (vName.length > 0 && vName.includes(tLower)) ||
              (appType.length > 0 && appType.includes(tLower))
            );
          });
        });
        if (!matchesAppType) return false;
      }

      // Positive Variant Match (union across combined primary + secondary contexts)
      const variants = [
        ...toStringArray(rule.variants),
        ...toStringArray(rule.variantType),
      ];
      if (variants.length > 0) {
        const matches = activeContexts.some((ctx) =>
          variants.some((v) => matchesVariantRule(v, ctx))
        );
        if (!matches) return false;
      }

      // Negative Variant Match (excluded only when ALL active combined variants are excluded)
      const excludedVariants = toStringArray(rule.excludedVariants);
      if (excludedVariants.length > 0) {
        const isExcluded = activeContexts.every((ctx) =>
          excludedVariants.some(
            (v) => v.trim().toUpperCase() === "ALL" || matchesVariantRule(v, ctx)
          )
        );
        if (isExcluded) return false;
      }

      // Element Codes & Names Match
      const elements = toStringArray(rule.elements);
      if (elements.length > 0) {
        const elemCodes = (context.elementCodes || []).map((c) => c.toLowerCase());
        const elemNames = (context.elementNames || []).map((n) => n.toLowerCase());
        const matches = elements.some((elem) => {
          const elemLower = elem.toLowerCase();
          return (
            elemCodes.includes(elemLower) ||
            elemCodes.some((c) => c.includes(elemLower) || elemLower.includes(c)) ||
            elemNames.some((n) => n.includes(elemLower) || elemLower.includes(n))
          );
        });
        if (!matches) return false;
      }

      // Applicant Type Match (array or single)
      const applicantTypes = toStringArray(rule.applicantTypes);
      if (applicantTypes.length > 0) {
        if (context.applicantType && !applicantTypes.includes(context.applicantType)) {
          return false;
        }
      } else if (
        typeof rule.applicantType === "string" &&
        rule.applicantType.trim().length > 0 &&
        context.applicantType &&
        rule.applicantType.trim().toLowerCase() !== context.applicantType.toLowerCase()
      ) {
        return false;
      }

      return true;
    }

    // 2. Simple Semicolon Delimited Rule Syntax (e.g. "variant:NEW,MODIFICATION")
    const parts = trimmed.split(";").map((p) => p.trim());
    for (const part of parts) {
      if (part.startsWith("variant:")) {
        const allowed = part.replace("variant:", "").split(",").map((v) => v.trim().toUpperCase());
        const matchesAnyContext = activeContexts.some((ctx) =>
          allowed.includes((ctx.variantType || "").toUpperCase())
        );
        if (!matchesAnyContext) return false;
      }
      if (part.startsWith("applicantType:")) {
        const allowed = part.replace("applicantType:", "").trim().toLowerCase();
        if (allowed !== (context.applicantType || "individual").toLowerCase()) return false;
      }
    }
    return true;
  } catch {
    return true;
  }
}

export function evaluateVisibilityCondition(
  condition: string | null | undefined,
  context: FormEvaluationContext
): boolean {
  if (!condition || !condition.trim()) return true;
  if (!evaluateContextOnlyVisibility(condition, context)) return false;

  try {
    const trimmed = condition.trim();

    if (trimmed.startsWith("{")) {
      const rule: unknown = JSON.parse(trimmed);
      if (!isRecord(rule)) return true;

      // Dynamic Inter-field Dependencies (`fieldDependencies`, `dependsOn`, or top-level `field`)
      const rawDeps = rule.fieldDependencies ?? rule.dependsOn;
      if (rawDeps) {
        const depList = Array.isArray(rawDeps) ? rawDeps : [rawDeps];
        const validDeps: SingleDependencyRule[] = [];
        for (const depItem of depList) {
          if (isRecord(depItem)) {
            const fId =
              typeof depItem.fieldId === "string"
                ? depItem.fieldId.trim()
                : typeof depItem.field === "string"
                ? depItem.field.trim()
                : undefined;
            const fKey = typeof depItem.fieldKey === "string" ? depItem.fieldKey.trim() : undefined;
            const fLabel = typeof depItem.fieldLabel === "string" ? depItem.fieldLabel.trim() : undefined;
            if ((fId && fId.length > 0) || (fKey && fKey.length > 0) || (fLabel && fLabel.length > 0)) {
              validDeps.push({
                fieldId: fId,
                fieldKey: fKey,
                fieldLabel: fLabel,
                operator: typeof depItem.operator === "string" ? depItem.operator : undefined,
                value: depItem.value,
              });
            }
          }
        }
        if (validDeps.length > 0) {
          const vals = context.formValues ?? {};
          const rawCombinator =
            typeof rule.combinator === "string" ? rule.combinator.trim().toUpperCase() : "";
          if (rawCombinator === "OR") {
            const anyMatch = validDeps.some((singleDep) => checkSingleDependency(singleDep, vals));
            if (!anyMatch) return false;
          } else if (rawCombinator === "AND") {
            for (const singleDep of validDeps) {
              if (!checkSingleDependency(singleDep, vals)) return false;
            }
          } else {
            // Unspecified combinator: group multiple `equals` rules targeting the SAME parent field with OR
            // while AND-ing across distinct fields/operators.
            const sameFieldEqualsGroups = new Map<string, SingleDependencyRule[]>();
            const standaloneDeps: SingleDependencyRule[] = [];
            for (const singleDep of validDeps) {
              const targetKey = (
                singleDep.fieldKey ||
                singleDep.fieldId ||
                singleDep.fieldLabel ||
                ""
              )
                .trim()
                .toLowerCase();
              const opLower = (singleDep.operator || "equals").trim().toLowerCase();
              if (targetKey && opLower === "equals") {
                const group = sameFieldEqualsGroups.get(targetKey) ?? [];
                group.push(singleDep);
                sameFieldEqualsGroups.set(targetKey, group);
              } else {
                standaloneDeps.push(singleDep);
              }
            }
            for (const group of sameFieldEqualsGroups.values()) {
              if (!group.some((singleDep) => checkSingleDependency(singleDep, vals))) {
                return false;
              }
            }
            for (const singleDep of standaloneDeps) {
              if (!checkSingleDependency(singleDep, vals)) return false;
            }
          }
        }
      } else if (
        (typeof rule.fieldKey === "string" && rule.fieldKey.trim().length > 0) ||
        (typeof rule.field === "string" && rule.field.trim().length > 0)
      ) {
        if (!context.formValues) return false;
        const singleDep: SingleDependencyRule = {
          fieldKey: typeof rule.fieldKey === "string" ? rule.fieldKey.trim() : undefined,
          fieldId: typeof rule.field === "string" ? rule.field.trim() : undefined,
          fieldLabel: typeof rule.fieldLabel === "string" ? rule.fieldLabel.trim() : undefined,
          operator: typeof rule.operator === "string" ? rule.operator : "equals",
          value: rule.value,
        };
        if (!checkSingleDependency(singleDep, context.formValues)) return false;
      }

      return true;
    }

    return true;
  } catch {
    return true;
  }
}

export function extractFieldConditions(field: FieldDto, section?: FormSectionDto): string[] {
  const conditions: string[] = [];
  const normalizeCond = (c: unknown): string | null => {
    if (typeof c === "string" && c.trim().length > 0) {
      return c.trim();
    }
    if (isRecord(c) && Object.keys(c).length > 0) {
      return JSON.stringify(c);
    }
    return null;
  };
  const addCond = (c: unknown): boolean => {
    const norm = normalizeCond(c);
    if (!norm) return false;
    if (!conditions.includes(norm)) {
      conditions.push(norm);
    }
    return true;
  };

  // Parse field.validationRules once for legacy fallbacks only when authoritative DTO conditions are absent
  let parsedFieldRules: Record<string, unknown> | null = null;
  if (typeof field.validationRules === "string" && field.validationRules.trim().length > 0) {
    try {
      let parsed: unknown = JSON.parse(field.validationRules.trim());
      if (typeof parsed === "string" && parsed.trim().startsWith("{")) {
        parsed = JSON.parse(parsed.trim());
      }
      if (isRecord(parsed)) {
        parsedFieldRules = parsed;
      }
    } catch {
      // ignore non-JSON validationRules
    }
  }

  // 1. Authoritative section condition precedence:
  //    section.visibilityCondition -> section.metadataJson.visibilityCondition -> legacy field.validationRules.sectionVisibilityCondition
  let hasAuthoritativeSectionCond = false;
  if (section?.visibilityCondition && addCond(section.visibilityCondition)) {
    hasAuthoritativeSectionCond = true;
  } else if (section?.metadataJson) {
    const metaObj = parseJsonObjectSafe(section.metadataJson);
    if (metaObj) {
      if (addCond(metaObj["visibilityCondition"]) || addCond(metaObj["sectionVisibilityCondition"])) {
        hasAuthoritativeSectionCond = true;
      }
    }
  }

  // 2. Authoritative field condition precedence:
  //    field.visibilityCondition -> legacy field.validationRules.condition / visibilityCondition
  //    Never AND stale embedded validationRules copies on top of an authoritative field.visibilityCondition.
  const hasAuthoritativeFieldCond = Boolean(field.visibilityCondition && addCond(field.visibilityCondition));

  // Only fall back to legacy field.validationRules.sectionVisibilityCondition when neither the section
  // nor the field carries an authoritative DTO visibilityCondition (and section wasn't explicitly cleared to null).
  const sectionExplicitlyHasNoCond =
    section !== undefined && (section.visibilityCondition === null || section.metadataJson !== undefined);
  if (!hasAuthoritativeSectionCond && !hasAuthoritativeFieldCond && !sectionExplicitlyHasNoCond && parsedFieldRules) {
    addCond(parsedFieldRules["sectionVisibilityCondition"]);
  }

  if (!hasAuthoritativeFieldCond && parsedFieldRules) {
    if (!addCond(parsedFieldRules["condition"])) {
      addCond(parsedFieldRules["visibilityCondition"]);
    }
  }

  return conditions;
}

export function isFieldContextVisible(
  field: FieldDto,
  section: FormSectionDto | undefined,
  context: FormEvaluationContext
): boolean {
  const conditions = extractFieldConditions(field, section);
  for (const cond of conditions) {
    if (!evaluateContextOnlyVisibility(cond, context)) {
      return false;
    }
  }
  return true;
}

export function isFieldRowVisible(
  field: FieldDto,
  section: FormSectionDto | undefined,
  context: FormEvaluationContext
): boolean {
  const conditions = extractFieldConditions(field, section);
  for (const cond of conditions) {
    if (!evaluateVisibilityCondition(cond, context)) {
      return false;
    }
  }
  return true;
}

export function extractFieldDependencyRules(
  field: FieldDto,
  section?: FormSectionDto
): SingleDependencyRule[] {
  const conditions = extractFieldConditions(field, section);
  const deps: SingleDependencyRule[] = [];

  for (const cond of conditions) {
    if (!cond.startsWith("{")) continue;
    try {
      const rule: unknown = JSON.parse(cond);
      if (!isRecord(rule)) continue;

      const rawDeps = rule.fieldDependencies ?? rule.dependsOn;
      if (rawDeps) {
        const depList = Array.isArray(rawDeps) ? rawDeps : [rawDeps];
        for (const depItem of depList) {
          if (isRecord(depItem)) {
            const fId =
              typeof depItem.fieldId === "string"
                ? depItem.fieldId.trim()
                : typeof depItem.field === "string"
                ? depItem.field.trim()
                : undefined;
            const fKey = typeof depItem.fieldKey === "string" ? depItem.fieldKey.trim() : undefined;
            const fLabel = typeof depItem.fieldLabel === "string" ? depItem.fieldLabel.trim() : undefined;
            if ((fId && fId.length > 0) || (fKey && fKey.length > 0) || (fLabel && fLabel.length > 0)) {
              deps.push({
                fieldId: fId,
                fieldKey: fKey,
                fieldLabel: fLabel,
                operator: typeof depItem.operator === "string" ? depItem.operator : "equals",
                value: depItem.value,
              });
            }
          }
        }
      } else if (
        (typeof rule.fieldKey === "string" && rule.fieldKey.trim().length > 0) ||
        (typeof rule.field === "string" && rule.field.trim().length > 0)
      ) {
        deps.push({
          fieldKey: typeof rule.fieldKey === "string" ? rule.fieldKey.trim() : undefined,
          fieldId: typeof rule.field === "string" ? rule.field.trim() : undefined,
          fieldLabel: typeof rule.fieldLabel === "string" ? rule.fieldLabel.trim() : undefined,
          operator: typeof rule.operator === "string" ? rule.operator : "equals",
          value: rule.value,
        });
      }
    } catch {
      // ignore
    }
  }

  return deps;
}

export function hasExplicitVariantCondition(
  field: FieldDto,
  section?: FormSectionDto
): boolean {
  const conditions = extractFieldConditions(field, section);
  for (const cond of conditions) {
    if (cond.startsWith("{")) {
      try {
        const rule: unknown = JSON.parse(cond);
        if (isRecord(rule)) {
          const variants = [
            ...toStringArray(rule.variants),
            ...toStringArray(rule.variantType),
            ...toStringArray(rule.applicationTypes),
            ...toStringArray(rule.variantDescription),
          ];
          if (variants.length > 0) return true;
        }
      } catch {
        // ignore
      }
    } else if (cond.includes("variant:")) {
      return true;
    }
  }
  return false;
}

export function resolveFieldForContext(
  field: FieldDto,
  context: FormEvaluationContext
): FieldDto {
  if (!field.validationRules || typeof field.validationRules !== "string") {
    return field;
  }
  try {
    let parsed: unknown = JSON.parse(field.validationRules.trim());
    if (typeof parsed === "string" && parsed.trim().startsWith("{")) {
      parsed = JSON.parse(parsed.trim());
    }
    if (!isRecord(parsed) || !isRecord(parsed["variantOverrides"])) {
      return field;
    }

    let matchedOverride: Record<string, unknown> | undefined;
    for (const [key, entry] of Object.entries(parsed["variantOverrides"])) {
      if (matchesVariantRule(key, context) && isRecord(entry)) {
        matchedOverride = entry;
        break;
      }
    }

    if (!matchedOverride) return field;

    const updatedRulesObj: Record<string, unknown> = { ...parsed };
    if (typeof matchedOverride["placeholder"] === "string") {
      updatedRulesObj["placeholder"] = matchedOverride["placeholder"];
    }
    if (typeof matchedOverride["helpText"] === "string") {
      updatedRulesObj["helpText"] = matchedOverride["helpText"];
    }
    if (Array.isArray(matchedOverride["options"])) {
      updatedRulesObj["options"] = matchedOverride["options"];
    }
    if (isRecord(matchedOverride["accessPolicy"])) {
      updatedRulesObj["accessPolicy"] = matchedOverride["accessPolicy"];
    }
    if (Array.isArray(matchedOverride["repeaterColumns"])) {
      updatedRulesObj["repeaterColumns"] = matchedOverride["repeaterColumns"];
    }
    if (typeof matchedOverride["addButtonLabel"] === "string") {
      updatedRulesObj["addButtonLabel"] = matchedOverride["addButtonLabel"];
    }
    if (typeof matchedOverride["minRows"] === "number") {
      updatedRulesObj["minRows"] = matchedOverride["minRows"];
    }
    if (typeof matchedOverride["maxRows"] === "number") {
      updatedRulesObj["maxRows"] = matchedOverride["maxRows"];
    }

    const nextField: FieldDto = {
      ...field,
      label:
        typeof matchedOverride["label"] === "string" && matchedOverride["label"].trim().length > 0
          ? matchedOverride["label"]
          : field.label,
      fieldType:
        typeof matchedOverride["type"] === "string" && matchedOverride["type"].trim().length > 0
          ? matchedOverride["type"]
          : field.fieldType,
      type:
        typeof matchedOverride["type"] === "string" && matchedOverride["type"].trim().length > 0
          ? matchedOverride["type"]
          : field.type,
      isRequired:
        typeof matchedOverride["required"] === "boolean"
          ? matchedOverride["required"]
          : field.isRequired,
      placeholder:
        typeof matchedOverride["placeholder"] === "string"
          ? matchedOverride["placeholder"]
          : field.placeholder,
      validationRules: JSON.stringify(updatedRulesObj),
    };
    return nextField;
  } catch {
    return field;
  }
}

function parseJsonObjectSafe(raw: unknown): Record<string, unknown> | null {
  if (isRecord(raw)) return raw;
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed.startsWith("{")) return null;
  try {
    let parsed: unknown = JSON.parse(trimmed);
    if (typeof parsed === "string" && parsed.trim().startsWith("{")) {
      parsed = JSON.parse(parsed.trim());
    }
    return isRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function parseAccessPolicyFromUnknown(raw: unknown): FieldAccessPolicy | undefined {
  if (!isRecord(raw)) return undefined;
  const modeRaw = typeof raw["mode"] === "string" ? raw["mode"].trim().toLowerCase() : "";
  let mode: FieldAccessMode | undefined;
  if (modeRaw === "client_editable") mode = "client_editable";
  else if (modeRaw === "client_readonly") mode = "client_readonly";
  else if (modeRaw === "evaluator_only") mode = "evaluator_only";
  else if (modeRaw === "readonly_all") mode = "readonly_all";
  if (!mode) return undefined;

  return {
    mode,
    clientDisabledNotice:
      typeof raw["clientDisabledNotice"] === "string" && raw["clientDisabledNotice"].trim().length > 0
        ? raw["clientDisabledNotice"].trim()
        : undefined,
    requiredForEvaluator:
      typeof raw["requiredForEvaluator"] === "boolean" ? raw["requiredForEvaluator"] : undefined,
  };
}

export function extractSectionAccessPolicy(section?: FormSectionDto): FieldAccessPolicy | undefined {
  if (!section) return undefined;
  const metaObj = parseJsonObjectSafe(section.metadataJson);
  if (metaObj) {
    const fromMeta = parseAccessPolicyFromUnknown(metaObj["accessPolicy"]);
    if (fromMeta) return fromMeta;
  }
  const firstRules = parseJsonObjectSafe(section.fields?.[0]?.validationRules);
  if (firstRules) {
    return parseAccessPolicyFromUnknown(firstRules["sectionAccessPolicy"]);
  }
  return undefined;
}

export function extractFieldAccessPolicy(field: FieldDto): FieldAccessPolicy | undefined {
  const rulesObj = parseJsonObjectSafe(field.validationRules);
  if (!rulesObj) return undefined;
  return parseAccessPolicyFromUnknown(rulesObj["accessPolicy"]);
}

export function isSectionVisibleForRole(
  section: FormSectionDto,
  context: FormEvaluationContext,
  actorRole: "client" | "evaluator" = "client"
): boolean {
  const metaObj = parseJsonObjectSafe(section.metadataJson);
  const metaVis =
    typeof metaObj?.["visibilityCondition"] === "string"
      ? metaObj["visibilityCondition"]
      : isRecord(metaObj?.["visibilityCondition"])
      ? JSON.stringify(metaObj["visibilityCondition"])
      : undefined;
  const effectiveSecVis = section.visibilityCondition || metaVis;
  if (effectiveSecVis && !evaluateVisibilityCondition(effectiveSecVis, context)) {
    return false;
  }

  const secPolicy = extractSectionAccessPolicy(section);
  if (actorRole === "client" && secPolicy?.mode === "evaluator_only") {
    return false;
  }

  return true;
}

/**
 * Evaluates the effective visibility, disabled state, and required state for a field
 * by merging:
 * 1. Section & field visibility conditions (variants, services, elements, applicantType, AND/OR dependencies)
 * 2. Section & field accessPolicy (`client_editable`, `client_readonly`, `evaluator_only`, `readonly_all`)
 * 3. Conditional `behaviorRules` (`disable_on_client`, `evaluator_only`, `require_on_client`, `hide`)
 *
 * Guarantees that `client_readonly` and `evaluator_only` fields NEVER block Client submission validation!
 */
export function resolveEffectiveFieldPolicy(
  field: FieldDto,
  section: FormSectionDto | undefined,
  context: FormEvaluationContext,
  actorRole: "client" | "evaluator" = "client"
): EffectiveFieldState {
  if (section && !isSectionVisibleForRole(section, context, actorRole)) {
    return { visible: false, disabled: false, required: false, isEvaluatorManaged: false };
  }

  if (!isFieldRowVisible(field, section, context)) {
    return { visible: false, disabled: false, required: false, isEvaluatorManaged: false };
  }

  const secPolicy = extractSectionAccessPolicy(section);
  const fieldPolicy = extractFieldAccessPolicy(field);
  const effectivePolicy = fieldPolicy ?? secPolicy;

  let visible = true;
  let disabled = false;
  let required = Boolean(field.isRequired);
  let isEvaluatorManaged = false;
  let disabledNotice = effectivePolicy?.clientDisabledNotice;

  const mode = effectivePolicy?.mode ?? "client_editable";
  if (mode === "evaluator_only") {
    isEvaluatorManaged = true;
    if (actorRole === "client") {
      visible = false;
      required = false;
    } else {
      disabled = false;
      required = Boolean(effectivePolicy?.requiredForEvaluator ?? field.isRequired);
    }
  } else if (mode === "client_readonly") {
    isEvaluatorManaged = true;
    if (actorRole === "client") {
      disabled = true;
      required = false;
      disabledNotice = disabledNotice || "To be accomplished by NTC Evaluator";
    } else {
      disabled = false;
      required = Boolean(effectivePolicy?.requiredForEvaluator ?? field.isRequired);
    }
  } else if (mode === "readonly_all") {
    disabled = true;
    required = false;
  }

  // Evaluate conditional behaviorRules from section and field conditions
  const condStrings = extractFieldConditions(field, section);
  for (const condStr of condStrings) {
    const condObj = parseJsonObjectSafe(condStr);
    if (!condObj || !Array.isArray(condObj["behaviorRules"])) continue;

    for (const rawRule of condObj["behaviorRules"]) {
      if (!isRecord(rawRule)) continue;
      const action = typeof rawRule["action"] === "string" ? rawRule["action"].trim().toLowerCase() : "";
      if (!action) continue;

      const ruleVariants = toStringArray(rawRule["variants"]);
      const varMatched =
        ruleVariants.length === 0 || ruleVariants.some((tok) => matchesVariantRule(tok, context));

      const ruleAppTypes = toStringArray(rawRule["applicantTypes"]);
      const appTypeMatched =
        ruleAppTypes.length === 0 ||
        !context.applicantType ||
        ruleAppTypes.some((t) => t.toLowerCase() === context.applicantType?.toLowerCase());

      let depsMatched = true;
      const rawDeps = rawRule["fieldDependencies"];
      if (Array.isArray(rawDeps) && rawDeps.length > 0) {
        const parsedDeps: SingleDependencyRule[] = [];
        for (const depItem of rawDeps) {
          if (!isRecord(depItem)) continue;
          const fKey =
            typeof depItem["fieldKey"] === "string" && depItem["fieldKey"].trim().length > 0
              ? depItem["fieldKey"].trim()
              : undefined;
          const fId =
            typeof depItem["fieldId"] === "string"
              ? depItem["fieldId"].trim()
              : typeof depItem["field"] === "string"
              ? depItem["field"].trim()
              : undefined;
          const fLabel =
            typeof depItem["fieldLabel"] === "string" && depItem["fieldLabel"].trim().length > 0
              ? depItem["fieldLabel"].trim()
              : undefined;
          if ((fKey && fKey.length > 0) || (fId && fId.length > 0) || (fLabel && fLabel.length > 0)) {
            parsedDeps.push({
              fieldKey: fKey,
              fieldId: fId,
              fieldLabel: fLabel,
              operator: typeof depItem["operator"] === "string" ? depItem["operator"] : "equals",
              value: depItem["value"],
            });
          }
        }
        if (parsedDeps.length > 0) {
          if (!context.formValues) {
            depsMatched = false;
          } else {
            const ruleComb =
              typeof rawRule["combinator"] === "string" &&
              rawRule["combinator"].trim().toUpperCase() === "OR"
                ? "OR"
                : "AND";
            depsMatched =
              ruleComb === "OR"
                ? parsedDeps.some((d) => checkSingleDependency(d, context.formValues ?? {}))
                : parsedDeps.every((d) => checkSingleDependency(d, context.formValues ?? {}));
          }
        }
      }

      if (varMatched && appTypeMatched && depsMatched) {
        const noticeText =
          typeof rawRule["noticeText"] === "string" && rawRule["noticeText"].trim().length > 0
            ? rawRule["noticeText"].trim()
            : undefined;
        if (action === "hide") {
          visible = false;
          required = false;
        } else if (action === "evaluator_only") {
          isEvaluatorManaged = true;
          if (actorRole === "client") {
            visible = false;
            required = false;
          }
        } else if (action === "disable_on_client") {
          isEvaluatorManaged = true;
          if (actorRole === "client") {
            disabled = true;
            required = false;
            disabledNotice = noticeText || disabledNotice || "Locked on Client — Editable by NTC Evaluator";
          }
        } else if (action === "require_on_client" && actorRole === "client" && !disabled) {
          required = true;
        }
      }
    }
  }

  return { visible, disabled, required, isEvaluatorManaged, disabledNotice };
}

export function collectHiddenDependentFields(
  sections: FormSectionDto[],
  changedFieldId: string,
  nextValues: Record<string, string>,
  baseContext: FormEvaluationContext,
  changedFieldKey?: string
): Array<{ fieldId: string; label: string }> {
  const workingValues: Record<string, string> = { ...nextValues };
  const hiddenToClear: Array<{ fieldId: string; label: string }> = [];
  const clearedIds = new Set<string>();
  const changedLower = changedFieldId.trim().toLowerCase();
  const changedKeyLower = (changedFieldKey || "").trim().toLowerCase();

  for (let pass = 0; pass < 3; pass++) {
    let clearedThisPass = false;
    const evalCtx: FormEvaluationContext = { ...baseContext, formValues: workingValues };

    for (const sec of sections) {
      if (!sec) continue;
      for (const rawField of sec.fields || []) {
        if (!rawField) continue;
        const resolved = resolveFieldForContext(rawField, evalCtx);
        const fid = (resolved.fieldId || resolved.id || "").trim();
        const fKey = typeof resolved.fieldKey === "string" ? resolved.fieldKey.trim() : "";
        const fKeyLower = fKey.toLowerCase();
        if (
          !fid ||
          fid.toLowerCase() === changedLower ||
          (changedKeyLower.length > 0 && fKeyLower === changedKeyLower) ||
          clearedIds.has(fid.toLowerCase())
        ) {
          continue;
        }
        const existingVal =
          workingValues[fid] ??
          workingValues[fid.toLowerCase()] ??
          (fKey.length > 0 ? workingValues[fKey] ?? workingValues[fKeyLower] : undefined) ??
          "";
        if (existingVal.trim().length === 0) continue;

        const policy = resolveEffectiveFieldPolicy(resolved, sec, evalCtx, "client");
        if (!policy.visible) {
          delete workingValues[fid];
          delete workingValues[fid.toLowerCase()];
          if (fKey.length > 0) {
            delete workingValues[fKey];
            delete workingValues[fKeyLower];
          }
          clearedIds.add(fid.toLowerCase());
          hiddenToClear.push({ fieldId: fid, label: resolved.label || fid });
          clearedThisPass = true;
        }
      }
    }

    if (!clearedThisPass) break;
  }

  return hiddenToClear;
}

export function resolveSectionTitleForContext(
  section: FormSectionDto,
  context: FormEvaluationContext
): string {
  const baseTitle = section.title || "";
  const metaObj = parseJsonObjectSafe(section.metadataJson);
  if (metaObj && isRecord(metaObj["sectionVariantTitles"])) {
    for (const [key, val] of Object.entries(metaObj["sectionVariantTitles"])) {
      if (matchesVariantRule(key, context) && typeof val === "string" && val.trim().length > 0) {
        return val.trim();
      }
    }
  }

  const firstRules = section.fields?.[0]?.validationRules;
  if (!firstRules || typeof firstRules !== "string") {
    return baseTitle;
  }
  try {
    let parsed: unknown = JSON.parse(firstRules.trim());
    if (typeof parsed === "string" && parsed.trim().startsWith("{")) {
      parsed = JSON.parse(parsed.trim());
    }
    if (isRecord(parsed) && isRecord(parsed["sectionVariantTitles"])) {
      for (const [key, val] of Object.entries(parsed["sectionVariantTitles"])) {
        if (matchesVariantRule(key, context) && typeof val === "string" && val.trim().length > 0) {
          return val.trim();
        }
      }
    }
  } catch {
    // ignore
  }
  return baseTitle;
}

export function parseSectionRepeatConfigFromUnknown(raw: unknown): SectionRepeatConfig | undefined {
  if (!isRecord(raw) || raw["enabled"] !== true) return undefined;
  const minInstances =
    typeof raw["minInstances"] === "number" && Number.isFinite(raw["minInstances"]) && raw["minInstances"] >= 1
      ? Math.floor(raw["minInstances"])
      : 1;
  const maxInstances =
    typeof raw["maxInstances"] === "number" && Number.isFinite(raw["maxInstances"]) && raw["maxInstances"] >= minInstances
      ? Math.floor(raw["maxInstances"])
      : 20;
  const addButtonLabel =
    typeof raw["addButtonLabel"] === "string" && raw["addButtonLabel"].trim().length > 0
      ? raw["addButtonLabel"].trim()
      : undefined;

  return {
    enabled: true,
    minInstances,
    maxInstances,
    addButtonLabel,
  };
}

export function extractSectionRepeatConfig(section?: FormSectionDto): SectionRepeatConfig | undefined {
  if (!section) return undefined;
  const metaObj = parseJsonObjectSafe(section.metadataJson);
  if (metaObj) {
    const fromMeta = parseSectionRepeatConfigFromUnknown(metaObj["repeatConfig"]);
    if (fromMeta) return fromMeta;
  }
  const firstRules = parseJsonObjectSafe(section.fields?.[0]?.validationRules);
  if (firstRules) {
    return parseSectionRepeatConfigFromUnknown(firstRules["sectionRepeatConfig"]);
  }
  return undefined;
}

export function parseSectionInstanceValues(rawValue: string | undefined): string[] | null {
  if (!rawValue || typeof rawValue !== "string") return null;
  const trimmed = rawValue.trim();
  if (!trimmed.startsWith("{")) return null;
  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (isRecord(parsed) && Array.isArray(parsed["__sectionInstances"])) {
      return parsed["__sectionInstances"].map((item) =>
        typeof item === "string" ? item : item !== null && item !== undefined ? String(item) : ""
      );
    }
  } catch {
    return null;
  }
  return null;
}

export function serializeSectionInstanceValues(instances: string[]): string {
  return JSON.stringify({ __sectionInstances: instances });
}

export function getFieldInstanceValue(rawValue: string | undefined, instanceIndex: number): string {
  const arr = parseSectionInstanceValues(rawValue);
  if (arr !== null) {
    return arr[instanceIndex] ?? "";
  }
  return instanceIndex === 0 ? rawValue ?? "" : "";
}

export function setFieldInstanceValue(
  rawValue: string | undefined,
  instanceIndex: number,
  nextValue: string,
  totalInstances: number
): string {
  const existing = parseSectionInstanceValues(rawValue);
  const targetLen = Math.max(totalInstances, instanceIndex + 1, existing?.length ?? 1);
  const arr: string[] = Array.from({ length: targetLen }, (_, idx) => {
    if (existing !== null) return existing[idx] ?? "";
    return idx === 0 ? rawValue ?? "" : "";
  });
  arr[instanceIndex] = nextValue;
  return serializeSectionInstanceValues(arr);
}

export function appendSectionInstance(rawValue: string | undefined, currentCount: number): string {
  const existing = parseSectionInstanceValues(rawValue);
  const baseLen = Math.max(1, currentCount, existing?.length ?? 1);
  const arr: string[] = Array.from({ length: baseLen }, (_, idx) => {
    if (existing !== null) return existing[idx] ?? "";
    return idx === 0 ? rawValue ?? "" : "";
  });
  arr.push("");
  return serializeSectionInstanceValues(arr);
}

export function removeSectionInstance(
  rawValue: string | undefined,
  removeIndex: number,
  currentCount: number
): string {
  const existing = parseSectionInstanceValues(rawValue);
  const baseLen = Math.max(1, currentCount, existing?.length ?? 1);
  const arr: string[] = Array.from({ length: baseLen }, (_, idx) => {
    if (existing !== null) return existing[idx] ?? "";
    return idx === 0 ? rawValue ?? "" : "";
  });
  const next = arr.filter((_, idx) => idx !== removeIndex);
  return serializeSectionInstanceValues(next.length > 0 ? next : [""]);
}

function buildSectionLabelCounts(section: FormSectionDto): Map<string, number> {
  const counts = new Map<string, number>();
  for (const f of section.fields || []) {
    const lbl = (f.label || "").toLowerCase().trim();
    if (lbl.length > 0) {
      counts.set(lbl, (counts.get(lbl) ?? 0) + 1);
    }
  }
  return counts;
}

function lookupRawFieldValue(
  values: Record<string, string>,
  field: FieldDto,
  allowLabelFallback = true
): string | undefined {
  const fid = field.fieldId || field.id || "";
  if (fid && values[fid] !== undefined) return values[fid];
  if (fid && values[fid.toLowerCase()] !== undefined) return values[fid.toLowerCase()];
  if (field.id && values[field.id] !== undefined) return values[field.id];
  if (field.fieldId && values[field.fieldId] !== undefined) return values[field.fieldId];
  if (typeof field.fieldKey === "string" && field.fieldKey.trim().length > 0) {
    const fKey = field.fieldKey.trim();
    if (values[fKey] !== undefined) return values[fKey];
    if (values[fKey.toLowerCase()] !== undefined) return values[fKey.toLowerCase()];
  }
  if (allowLabelFallback && field.label) {
    if (values[field.label] !== undefined) return values[field.label];
    if (values[field.label.toLowerCase().trim()] !== undefined) {
      return values[field.label.toLowerCase().trim()];
    }
  }
  return undefined;
}

export function getRepeatableSectionInstanceCount(
  section: FormSectionDto,
  values: Record<string, string>,
  minInstances = 1
): number {
  const labelCounts = buildSectionLabelCounts(section);
  let maxLen = Math.max(1, minInstances);
  for (const field of section.fields || []) {
    const lblLower = (field.label || "").toLowerCase().trim();
    const isUniqueLabel = lblLower.length > 0 && labelCounts.get(lblLower) === 1;
    const raw = lookupRawFieldValue(values, field, isUniqueLabel);
    const parsed = parseSectionInstanceValues(raw);
    if (parsed !== null && parsed.length > maxLen) {
      maxLen = parsed.length;
    }
  }
  return maxLen;
}

/**
 * Projects global `values` into an instance-local map where every field inside `section`
 * exposes ONLY its value at `instanceIndex`, allowing intra-section conditional fields
 * (e.g. a dropdown inside a repeatable section) to operate independently per card!
 */
export function buildInstanceEvaluationValues(
  section: FormSectionDto,
  globalValues: Record<string, string>,
  instanceIndex: number
): Record<string, string> {
  const labelCounts = buildSectionLabelCounts(section);
  const next: Record<string, string> = { ...globalValues };
  for (const field of section.fields || []) {
    const lblLower = (field.label || "").toLowerCase().trim();
    const isUniqueLabel = lblLower.length > 0 && labelCounts.get(lblLower) === 1;
    const raw = lookupRawFieldValue(globalValues, field, isUniqueLabel);
    const instVal = getFieldInstanceValue(raw, instanceIndex);
    const fid = field.fieldId || field.id || "";
    if (fid) {
      next[fid] = instVal;
      next[fid.toLowerCase()] = instVal;
    }
    if (field.id) {
      next[field.id] = instVal;
      next[field.id.toLowerCase()] = instVal;
    }
    if (field.fieldId) {
      next[field.fieldId] = instVal;
      next[field.fieldId.toLowerCase()] = instVal;
    }
    if (typeof field.fieldKey === "string" && field.fieldKey.trim().length > 0) {
      const fKey = field.fieldKey.trim();
      next[fKey] = instVal;
      next[fKey.toLowerCase()] = instVal;
    }
    if (isUniqueLabel && field.label) {
      next[field.label] = instVal;
      next[lblLower] = instVal;
    }
  }
  return next;
}


