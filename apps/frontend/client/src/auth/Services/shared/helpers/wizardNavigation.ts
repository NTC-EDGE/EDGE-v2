import { Alert } from "react-native";
import { isSpreadsheetPayloadString, parseSpreadsheetPayload } from "@edge/api";
import { NTCService } from "../../data/servicesData";
import {
  GeneralApplicantData,
  ExamScheduleItem,
} from "../types/generalApplicantTypes";
import {
  isGeneralApplicantComplete,
  isRequirementMandatory,
  isRequirementUploaded,
  ServiceRequirementItem,
} from "./applicantValidationHelper";
import type {
  ServiceVariantInfo,
  ServiceVariantElementInfo,
} from "../hooks/useGeneralServiceWizard";
import { validateContactNumber, validateEmailAddress } from "../../../../shared/helpers/fieldValidators";
import {
  FIELD_ID_FULL_NAME,
  FIELD_ID_BIRTH_DATE,
  FIELD_ID_ADDRESS,
  FIELD_ID_CONTACT_NO,
  FIELD_ID_EMAIL,
  FIELD_ID_REGION,
  FIELD_ID_PROVINCE,
  FIELD_ID_CITY,
  FIELD_ID_BARANGAY,
  FIELD_ID_STREET,
  FIELD_ID_ZIP_CODE,
  FIELD_ID_SEX,
  FIELD_ID_CIVIL_STATUS,
  FIELD_ID_NATIONALITY,
  FIELD_ID_SIGNATURE,
  FIELD_ID_INVOICE_NUMBER,
  FIELD_ID_SCHOOL_NAME,
  FIELD_ID_COURSE_DEGREE,
  FIELD_ID_YEAR_GRAD,
} from "../../../../shared/constants/fieldIds";
import {
  synthesizeAllApplicantFieldValues,
  resolveFriendlyFieldLabel,
} from "./applicantFieldSynthesizer";
import { isScheduleOpenForFiling, formatFriendlyDate } from "../components/ExamScheduleCard";
import { isServiceVariantIndividual } from "./applicantDisplayHelper";

interface NavigationContext {
  step: number;
  setStep: (step: number | ((p: number) => number)) => void;
  selectedRegionId: string;
  selectedOfficeId: string;
  isExamService?: boolean;
  schedules?: Array<{
    id: string;
    scheduledDate: string;
    startApplication?: string | null;
    endApplication?: string | null;
    applicationDeadline?: string | null;
    [key: string]: unknown;
  }>;
  selectedScheduleId?: string | null;
  appMode: "SINGLE" | "BULK" | "";
  activeApplicant: GeneralApplicantData;
  applicants: GeneralApplicantData[];
  currentApplicantIndex: number;
  setCurrentApplicantIndex: (idx: number) => void;
  service: NTCService;
  variants?: ServiceVariantInfo[];
  variantElements?: ServiceVariantElementInfo[];
  variantRequirements?: Array<ServiceRequirementItem | string>;
  setIsConfirmModalOpen: (open: boolean) => void;
  onClose?: () => void;
  /** IDs of fields marked isRequired in the active dynamic form (empty when no dynamic form). */
  dynamicRequiredFieldIds?: string[];
  /** Map of field ID -> human-readable field label from the active dynamic form schema. */
  dynamicFieldLabels?: Record<string, string>;
  setFormErrors?: (errors: Record<string, string>) => void;
}

export function getRequiredDocumentKeys(service: NTCService, variantRequirements?: Array<ServiceRequirementItem | string>): string[] {
  const reqs =
    variantRequirements && variantRequirements.length > 0
      ? variantRequirements
      : service.requirements && service.requirements.length > 0
      ? service.requirements
      : [];

  return reqs
    .map((req, idx) => {
      const isMandatory = isRequirementMandatory(req);
      if (!isMandatory) return null;
      if (typeof req === "object" && req !== null && req.id) {
        return `req-${req.id}`;
      }
      return `req-${idx}`;
    })
    .filter((k): k is string => k !== null);
}

export function handleWizardNext({
  step,
  setStep,
  selectedRegionId,
  selectedOfficeId,
  isExamService = false,
  schedules = [],
  selectedScheduleId = null,
  appMode,
  activeApplicant,
  applicants,
  currentApplicantIndex,
  setCurrentApplicantIndex,
  service,
  variants,
  variantElements,
  variantRequirements,
  setIsConfirmModalOpen,
  dynamicRequiredFieldIds,
  dynamicFieldLabels,
  setFormErrors,
}: NavigationContext) {
  if (step === 1) {
    const step1Errors: Record<string, string> = {};
    if (!selectedRegionId) {
      step1Errors.selectedRegionId = "Please select an NTC Region.";
    }
    if (!selectedOfficeId) {
      step1Errors.selectedOfficeId = "Please select an NTC Field Office.";
    }
    if (isExamService) {
      if (schedules.length === 0) {
        Alert.alert(
          "No Available Schedule",
          "There are currently no active or upcoming examination schedules for the selected Region/Office. Examination filing requires an open schedule date. You may switch to another Regional Office or check back soon."
        );
        return;
      }
      const openSchedules = schedules.filter((s) => isScheduleOpenForFiling(s));
      if (openSchedules.length === 0) {
        const firstUpcoming = schedules.find((s) => Boolean(s.startApplication));
        const openDateText = firstUpcoming?.startApplication
          ? formatFriendlyDate(firstUpcoming.startApplication)
          : "the scheduled filing start date";
        const msg = `Application filing opens on ${openDateText}.`;
        step1Errors.selectedScheduleId = msg;
        setFormErrors?.(step1Errors);
        Alert.alert("Application Not Yet Open", msg);
        return;
      }
      const selectedSched = schedules.find((s) => s.id === selectedScheduleId);
      if (!selectedScheduleId || !selectedSched || !isScheduleOpenForFiling(selectedSched)) {
        step1Errors.selectedScheduleId = "Please select an open Exam Schedule date.";
      }
    }
    if (Object.keys(step1Errors).length > 0) {
      setFormErrors?.(step1Errors);
      Alert.alert("Required Fields Missing", "Please select all required fields highlighted in red before proceeding.");
      return;
    }
    setFormErrors?.({});
    setStep(2);
    return;
  }
  if (step === 2) {
    const step2Errors: Record<string, string> = {};

    const serviceTitle = (service.title || "").toLowerCase();
    const isCompanyCertService =
      serviceTitle.includes("tvro") ||
      serviceTitle.includes("catv") ||
      serviceTitle.includes("value-added") ||
      serviceTitle.includes("vas") ||
      serviceTitle.includes("rfid") ||
      serviceTitle.includes("srd") ||
      serviceTitle.includes("wdn") ||
      serviceTitle.includes("cpe") ||
      serviceTitle.includes("accreditation") ||
      serviceTitle.includes("commercial") ||
      serviceTitle.includes("club") ||
      (service.id !== undefined && (
        service.id.toLowerCase().includes("119") ||
        service.id.toLowerCase().includes("120") ||
        service.id.toLowerCase().includes("122") ||
        service.id.toLowerCase().includes("ntc_1_19") ||
        service.id.toLowerCase().includes("ntc_1_20") ||
        service.id.toLowerCase().includes("ntc_1_22")
      ));

    const matchedVariant = variants?.find((v) => String(v.id) === String(activeApplicant.selectedVariantId));
    const isIndividualVariant = isServiceVariantIndividual(
      service,
      variants,
      activeApplicant.selectedVariantId,
      activeApplicant.selectedVariantName
    );
    const isLiaisonFiling = activeApplicant.applicantType === "company" || appMode === "BULK";

    if (isLiaisonFiling) {
      if (isIndividualVariant && (!activeApplicant.companyName || activeApplicant.companyName.trim() === "")) {
        step2Errors.companyName = "Please enter the Company / Organization Name.";
      }
      if (
        (!activeApplicant.representativeFirstName || activeApplicant.representativeFirstName.trim() === "") &&
        (!activeApplicant.representativeLastName || activeApplicant.representativeLastName.trim() === "") &&
        (!activeApplicant.representativeName || activeApplicant.representativeName.trim() === "")
      ) {
        step2Errors.representativeFirstName = "Please enter the Authorized Representative First Name.";
        step2Errors.representativeLastName = "Please enter the Authorized Representative Last Name.";
      } else {
        if (!activeApplicant.representativeFirstName && !activeApplicant.representativeName) {
          step2Errors.representativeFirstName = "Please enter the Authorized Representative First Name.";
        }
        if (!activeApplicant.representativeLastName && !activeApplicant.representativeName) {
          step2Errors.representativeLastName = "Please enter the Authorized Representative Last Name.";
        }
      }

      const repContact = (
        activeApplicant.representativeContactNumber ??
        (appMode !== "BULK" ? activeApplicant.contactNo : "") ??
        ""
      ).trim();
      const repContactError = validateContactNumber(repContact);
      if (repContactError !== null) {
        step2Errors.representativeContactNumber =
          repContact === ""
            ? "Please enter the Authorized Representative Contact Number."
            : repContactError;
      }

      const repEmail = (
        activeApplicant.representativeEmail ??
        (appMode !== "BULK" ? activeApplicant.email : "") ??
        ""
      ).trim();
      const repEmailError = validateEmailAddress(repEmail);
      if (repEmailError !== null) {
        step2Errors.representativeEmail =
          repEmail === ""
            ? "Please enter the Authorized Representative Email Address."
            : repEmailError;
      }
    }

    if (variants && variants.length > 0 && (!activeApplicant.selectedVariantId || activeApplicant.selectedVariantId.trim() === "")) {
      step2Errors.selectedVariantId = "Please select an Application Variant / Service Type.";
    }
    const varDesc = (matchedVariant?.description || matchedVariant?.name || "").toLowerCase();
    const isLifetimeSupplementary = varDesc.includes("lifetime") || String(activeApplicant.selectedVariantId).endsWith("35");

    // Require selection of service variant element if the variant has available elements
    if (variantElements && variantElements.length > 0 && !isLifetimeSupplementary && (!activeApplicant.selectedElementId || activeApplicant.selectedElementId.trim() === "")) {
      step2Errors.selectedElementId = "Please select a Station Class / Radio Element.";
    }

    if (Object.keys(step2Errors).length > 0) {
      setFormErrors?.(step2Errors);
      const firstError = Object.values(step2Errors)[0];
      Alert.alert("Required Selection Missing", firstError || "Please fill in all required fields highlighted in red before proceeding.");
      return;
    }

    const currentMode = appMode || "SINGLE";
    if (!currentMode) {
      Alert.alert("Warning", "Please select an application mode.");
      return;
    }
    setFormErrors?.({});
    setStep(3);
    return;
  }
  if (step === 3) {
    const fieldErrors: Record<string, string> = {};

    // 1. Validate Standard Applicant Details (ApplicantInformationFormSection)
    const isCompany = activeApplicant.applicantType === "company";

    if (isCompany) {
      if (!activeApplicant.companyName || activeApplicant.companyName.trim() === "") {
        fieldErrors.companyName = "Registered Business / Company Name is required.";
      }
      if (!activeApplicant.representativeFirstName || activeApplicant.representativeFirstName.trim() === "") {
        fieldErrors.representativeFirstName = "Representative First Name is required.";
      }
      if (!activeApplicant.representativeLastName || activeApplicant.representativeLastName.trim() === "") {
        fieldErrors.representativeLastName = "Representative Last Name is required.";
      }
      if (!activeApplicant.representativePosition || activeApplicant.representativePosition.trim() === "") {
        fieldErrors.representativePosition = "Representative Position is required.";
      }
    } else {
      if (!activeApplicant.firstName || activeApplicant.firstName.trim() === "") {
        fieldErrors.firstName = "First Name is required.";
      }
      if (!activeApplicant.lastName || activeApplicant.lastName.trim() === "") {
        fieldErrors.lastName = "Last Name is required.";
      }
      if (!activeApplicant.birthMonth || activeApplicant.birthMonth.trim() === "") {
        fieldErrors.birthMonth = "Birth Month is required.";
      }
      if (!activeApplicant.birthDay || activeApplicant.birthDay.trim() === "") {
        fieldErrors.birthDay = "Birth Day is required.";
      }
      if (!activeApplicant.birthYear || activeApplicant.birthYear.trim() === "") {
        fieldErrors.birthYear = "Birth Year is required.";
      }
      if (!activeApplicant.sex || activeApplicant.sex.trim() === "") {
        fieldErrors.sex = "Sex is required.";
      }
      if (!activeApplicant.civilStatus || activeApplicant.civilStatus.trim() === "") {
        fieldErrors.civilStatus = "Civil Status is required.";
      }
    }

    const emailErr = validateEmailAddress(activeApplicant.email);
    if (emailErr) {
      fieldErrors.email = emailErr;
    }

    const contactErr = validateContactNumber(activeApplicant.contactNo);
    if (contactErr) {
      fieldErrors.contactNo = contactErr;
    }

    if (!activeApplicant.region || activeApplicant.region.trim() === "") {
      fieldErrors.region = "Region is required.";
    }
    if (!activeApplicant.province || activeApplicant.province.trim() === "") {
      fieldErrors.province = "Province is required.";
    }
    if (!activeApplicant.city || activeApplicant.city.trim() === "") {
      fieldErrors.city = "City / Municipality is required.";
    }
    if (!activeApplicant.barangay || activeApplicant.barangay.trim() === "") {
      fieldErrors.barangay = "Barangay is required.";
    }
    const streetAddr = (activeApplicant.street || activeApplicant.address || "").trim();
    if (streetAddr === "") {
      fieldErrors.street = "Street Address / Unit No. is required.";
      fieldErrors.address = "Street Address / Unit No. is required.";
    }

    if (!activeApplicant.signatureUrl || activeApplicant.signatureUrl.trim() === "") {
      fieldErrors.signatureUrl = "Digital Signature is required.";
      fieldErrors.signature = "Digital Signature is required.";
    }

    const hasDynamicForm =
      dynamicRequiredFieldIds !== undefined && dynamicRequiredFieldIds.length > 0;

    if (hasDynamicForm) {
      const fieldValues = activeApplicant.formFieldValues || [];
      const synthesizedValues = synthesizeAllApplicantFieldValues(activeApplicant);
      const filledMap = new Map<string, string>();
      const labelMap = new Map<string, string>();

      synthesizedValues.forEach((fv) => {
        if (fv.fieldId) {
          filledMap.set(fv.fieldId.toLowerCase().trim(), fv.value);
          if (fv.fieldLabel) labelMap.set(fv.fieldId.toLowerCase().trim(), fv.fieldLabel);
        }
        if (fv.fieldLabel) {
          filledMap.set(fv.fieldLabel.toLowerCase().trim(), fv.value);
          labelMap.set(fv.fieldLabel.toLowerCase().trim(), fv.fieldLabel);
        }
      });

      fieldValues.forEach((fv) => {
        if (fv.fieldId) {
          if (fv.value !== undefined && fv.value !== null && String(fv.value).trim() !== "") {
            filledMap.set(fv.fieldId.toLowerCase().trim(), fv.value);
          }
          if (fv.fieldLabel) labelMap.set(fv.fieldId.toLowerCase().trim(), fv.fieldLabel);
        }
        if (fv.fieldLabel) {
          if (fv.value !== undefined && fv.value !== null && String(fv.value).trim() !== "") {
            filledMap.set(fv.fieldLabel.toLowerCase().trim(), fv.value);
          }
          labelMap.set(fv.fieldLabel.toLowerCase().trim(), fv.fieldLabel);
        }
      });

      if (dynamicFieldLabels) {
        Object.entries(dynamicFieldLabels).forEach(([k, lbl]) => {
          if (k && lbl) {
            labelMap.set(k.toLowerCase().trim(), lbl);
          }
        });
      }

      // 1. Missing required fields check
      dynamicRequiredFieldIds.forEach((id) => {
        const idLower = (id || "").toLowerCase().trim();

        // Skip validation for declaration or payment fields in Step 3 (these are handled in Step 5 / confirmation)
        if (
          idLower.includes("declaration") ||
          idLower.includes("signature") ||
          idLower.includes("payment") ||
          idLower.includes("receipt") ||
          idLower === "fd000000-0000-0000-0000-000000000006" ||
          idLower === "fd000000-0000-0000-0000-000000000007" ||
          idLower === "fd000000-0000-0000-0000-000000000008" ||
          idLower === "fd000000-0000-0000-0000-000000000009"
        ) {
          return;
        }

        // Skip validation for official NTC assignment fields (BSD No, VAS Registration No)
        if (
          idLower.includes("vasregistration") ||
          idLower.includes("vas_reg") ||
          idLower === "fd000000-0000-0000-0000-000000000236" ||
          idLower.includes("bsd") ||
          idLower.includes("official")
        ) {
          return;
        }

        // Skip otherTradeName if knownByAnotherName is not "Yes"
        const isOtherTradeName =
          idLower === "othertradename" ||
          idLower === "other_trade_name" ||
          idLower === "fd000000-0000-0000-0000-000000000235" ||
          idLower === "please specify";
        if (isOtherTradeName) {
          const knownVal = (
            filledMap.get("knownbyanothername") ||
            filledMap.get("known_by_other_name") ||
            filledMap.get("known by other name") ||
            filledMap.get("fd000000-0000-0000-0000-000000000234") ||
            ""
          ).toLowerCase().trim();
          if (knownVal !== "yes") {
            return;
          }
        }

        // Skip others_specification if Nature of Complaint does not include "Others"
        const isOthersComplaintSpec =
          idLower === "others_specification" ||
          idLower === "othersspecification" ||
          idLower === "fd000000-0000-0000-0000-000000000328" ||
          idLower.includes("if others");
        if (isOthersComplaintSpec) {
          const complaintVal = (
            filledMap.get("complaint_types") ||
            filledMap.get("nature of complaint") ||
            filledMap.get("complaint category") ||
            filledMap.get("fd000000-0000-0000-0000-000000000327") ||
            ""
          ).toLowerCase();
          if (!complaintVal.includes("other")) {
            return;
          }
        }
        if (isOtherTradeName) {
          const knownVal = (
            filledMap.get("knownbyanothername") ||
            filledMap.get("known_by_other_name") ||
            filledMap.get("known by other name") ||
            filledMap.get("fd000000-0000-0000-0000-000000000234") ||
            ""
          ).toLowerCase().trim();
          if (knownVal !== "yes") {
            return;
          }
        }

        // Skip exam details validation for Amateur Certificates
        const isAmateurCertService = (service.category || "").toLowerCase().includes("certificate") && ((service.title || "").toLowerCase().includes("amateur") || (service.id || "").toLowerCase().includes("103") || (service.id || "").toLowerCase().includes("ntc_1_03"));
        const isExamField = idLower.includes("exam") || idLower.includes("seminar") || idLower.includes("rating");
        if (isAmateurCertService && isExamField) {
          return;
        }

        // Skip validation for representative fields in Step 3 (captured in Step 2)
        const isRepresentativeField =
          idLower === "fd000000-0000-0000-0000-000000000082" ||
          idLower === "fd000000-0000-0000-0000-000000000083" ||
          idLower === "representativename" ||
          idLower === "representativeposition" ||
          idLower.includes("representative");
        if (isRepresentativeField) {
          return;
        }

        // Skip legacy company details if not a corporate certificate service
        const isCompanyCertService =
          (service.category || "").toLowerCase().includes("certificate") &&
          ((service.title || "").toLowerCase().includes("tvro") ||
           (service.title || "").toLowerCase().includes("value-added") ||
           (service.title || "").toLowerCase().includes("vas") ||
           (service.title || "").toLowerCase().includes("rfid") ||
           (service.title || "").toLowerCase().includes("srd") ||
           (service.title || "").toLowerCase().includes("wdn") ||
           (service.id !== undefined && (
             service.id.toLowerCase().includes("119") ||
             service.id.toLowerCase().includes("120") ||
             service.id.toLowerCase().includes("122") ||
             service.id.toLowerCase().includes("ntc_1_19") ||
             service.id.toLowerCase().includes("ntc_1_20") ||
             service.id.toLowerCase().includes("ntc_1_22")
           )));

        // Skip DTI / SEC registration validation if empty (optional field on registration forms)
        const isDtiSecField =
          idLower === "fd000000-0000-0000-0000-000000000086" ||
          idLower === "dtisecregistration" ||
          idLower === "dti_sec_registration" ||
          idLower.includes("sec") ||
          idLower.includes("dti");
        if (isDtiSecField) {
          return;
        }

        if (!isCompanyCertService && activeApplicant.applicantType === "company") {
          const isLegacyCompanyField =
            idLower === "fd000000-0000-0000-0000-000000000081" ||
            idLower === "companyname" ||
            idLower.includes("company") ||
            idLower.includes("business name");
          if (isLegacyCompanyField) {
            return;
          }
        }

        // Skip app type and element selection (captured in Step 2)
        const isAppType =
          idLower.includes("type of application") ||
          idLower.includes("application type") ||
          idLower.includes("permit type") ||
          idLower.includes("license type") ||
          idLower.includes("certificate type") ||
          idLower.includes("type of certificate") ||
          idLower === "typeofcertificate" ||
          idLower === "type_of_application" ||
          idLower === "permittype" ||
          idLower === "applicationtype";
        if (isAppType) {
          return;
        }

        const isElem =
          idLower.includes("element") ||
          idLower.includes("class of station") ||
          idLower === "elements" ||
          idLower === "element";
        if (isElem) {
          return;
        }

        // Skip repeater individual subfields
        const isRepeaterSubField =
          idLower === "serialnumber" ||
          idLower === "serial_number" ||
          idLower === "serial number" ||
          idLower === "serialnumbers" ||
          idLower === "serial number(s)" ||
          idLower === "frequencyrange" ||
          idLower === "frequency_range" ||
          idLower === "frequency range" ||
          idLower === "poweroutput" ||
          idLower === "power_output" ||
          idLower === "power output" ||
          idLower === "make" ||
          idLower === "model" ||
          idLower === "type/model" ||
          idLower === "maketypeModel" ||
          idLower === "make / type / model" ||
          idLower === "deviceType" ||
          idLower === "device / equipment type" ||
          idLower === "imei_number" ||
          idLower === "imeinumber" ||
          idLower === "imei" ||
          idLower === "imei number" ||
          idLower === "imei number (15 digits)" ||
          idLower === "fd000000-0000-0000-0000-0000000308" ||
          idLower === "fd000000-0000-0000-0000-000000000084" ||
          idLower === "fd000000-0000-0000-0000-000000000085" ||
          idLower === "fd000000-0000-0000-0000-000000000087" ||
          idLower === "document_description" ||
          idLower === "document description" ||
          idLower === "attachment_file" ||
          idLower === "attachment" ||
          idLower === "attached document / file" ||
          idLower === "file_name";
        if (isRepeaterSubField) {
          return;
        }

        // Skip invoice validation for Dealers
        const isInvoiceId =
          idLower === FIELD_ID_INVOICE_NUMBER.toLowerCase() ||
          idLower === "invoicenumber" ||
          idLower === "invoiceno" ||
          idLower.includes("invoice");

        if (isInvoiceId) {
          const matchedVar = variants?.find((v) => String(v.id) === String(activeApplicant.selectedVariantId));
          const varDesc = (matchedVar?.description || matchedVar?.name || "").toLowerCase();
          const isNonDealerVariant = varDesc.includes("non-dealer") || varDesc.includes("non dealer") || String(activeApplicant.selectedVariantId).endsWith("23");
          const registrationTypeVal = (activeApplicant.formFieldValues?.find(fv => (fv.fieldLabel || "").toLowerCase().includes("registration type"))?.value || activeApplicant.deviceRegData?.registrationType || "").toLowerCase();
          const isNonDealerRegType = registrationTypeVal.includes("non");
          const isDealer = varDesc.includes("dealer") && !isNonDealerVariant;

          if (isDealer || (!isNonDealerVariant && !isNonDealerRegType)) {
            return;
          }
        }

        // Skip Source of Equipment fields (optional section)
        const isSourceOfEquipmentField =
          idLower === "dealername" ||
          idLower === "name of dealer" ||
          idLower === "authorizedsellerbuyer" ||
          idLower === "authorized seller/buyer" ||
          idLower === "authorized seller / buyer" ||
          idLower === "orinvoiceno" ||
          idLower === "or/invoice no," ||
          idLower === "or/invoice no." ||
          idLower === "or/invoice no" ||
          idLower === "permitrslno" ||
          idLower === "permit/rsl no." ||
          idLower === "permit/rsl no" ||
          idLower === "selleraddress" ||
          idLower === "seller address" ||
          idLower === "fd000000-0000-0000-0000-000000000120" ||
          idLower === "fd000000-0000-0000-0000-000000000121" ||
          idLower === "fd000000-0000-0000-0000-000000000122" ||
          idLower === "fd000000-0000-0000-0000-000000000123" ||
          idLower === "fd000000-0000-0000-0000-000000000124";
        if (isSourceOfEquipmentField) {
          return;
        }

        // Skip Intended Use fields (optional section)
        const isIntendedUseField =
          idLower === "intendeduse" ||
          idLower === "intendedusetype" ||
          idLower === "intended_use" ||
          idLower === "intended use" ||
          idLower === "intended use of equipment" ||
          idLower.includes("intended use") ||
          idLower === "fd000000-0000-0000-0000-000000000126" ||
          idLower === "fd000000-0000-0000-0000-000000000127";
        if (isIntendedUseField) {
          return;
        }

        const isCopyOfPermit =
          Boolean(
            ((service.title || "").toLowerCase().includes("copy") && (service.title || "").toLowerCase().includes("permit")) ||
            ((service.category || "").toLowerCase().includes("permit") && (service.title || "").toLowerCase().includes("copy")) ||
            (service.code || "").toLowerCase().includes("copy")
          );

        if (isCopyOfPermit) {
          const matchedVar = variants?.find((v) => String(v.id) === String(activeApplicant.selectedVariantId));
          const varDesc = (matchedVar?.description || matchedVar?.name || activeApplicant.selectedVariantName || "").toLowerCase();
          const isDuplicate = varDesc.includes("duplicate") || String(activeApplicant.selectedVariantId || "").toLowerCase().includes("151");

          // Skip obsolete legacy permit fields
          if (
            idLower === "stationclass" ||
            idLower === "callsign" ||
            idLower === "permitrslno" ||
            idLower.includes("station class") ||
            idLower.includes("call sign")
          ) {
            return;
          }

          // Skip Circumstances for Certified True Copy
          if (!isDuplicate && (idLower.includes("circumstances") || idLower === "fd000000-0000-0000-0000-000000000037")) {
            return;
          }

          // Skip No. of Copies for Duplicate Copy
          if (isDuplicate && (idLower.includes("copies") || idLower.includes("noofcopies") || idLower === "fd000000-0000-0000-0000-000000000243")) {
            return;
          }
        }

        const resolvedLabelForId = resolveFriendlyFieldLabel(id, labelMap, dynamicFieldLabels);
        const labelLower = resolvedLabelForId.toLowerCase().trim();

        let val = filledMap.get(idLower) || (labelLower ? filledMap.get(labelLower) : undefined);
        if (!val && (idLower === FIELD_ID_FULL_NAME.toLowerCase() || idLower === "fullname" || idLower === "name" || labelLower.includes("full name") || labelLower.includes("applicant name") || labelLower.includes("company name"))) {
          val =
            filledMap.get("applicant / company name") ||
            filledMap.get("applicant name") ||
            filledMap.get("company name") ||
            filledMap.get("business name") ||
            filledMap.get("applicant details") ||
            filledMap.get("applicant's details") ||
            filledMap.get("applicant / named individual details");
        }
        if (val === undefined || val === null || (typeof val === "string" && val.trim() === "")) {
          // Resolve fallback for Copy of Permits
          if (isCopyOfPermit) {
            const cp = activeApplicant.copyOfPermitData;
            if (idLower.includes("detailsservice") || idLower.includes("details_service") || idLower === "fd000000-0000-0000-0000-000000000244") {
              val = cp?.detailsService || "Permits in AMateur";
            } else if (idLower.includes("targetpermittype") || idLower.includes("target_permit_type") || idLower === "type" || idLower === "fd000000-0000-0000-0000-000000000245") {
              val = cp?.targetPermitType || "Amateur Radio Station Permit to Purchase";
            } else if (idLower.includes("permitno") || idLower.includes("permit_no") || idLower.includes("permit no") || idLower === "fd000000-0000-0000-0000-000000000246") {
              val = cp?.permitNo;
            } else if (idLower.includes("copies") || idLower.includes("noofcopies") || idLower === "fd000000-0000-0000-0000-000000000243") {
              val = cp?.numberOfCopies || "1";
            } else if (idLower.includes("circumstances") || idLower === "fd000000-0000-0000-0000-000000000037") {
              val = cp?.circumstances;
            }
          }

          // Resolve fallback for Action Requested (NTC 1-24 Blocking / Unblocking)
          if (
            idLower === "action_requested" ||
            idLower === "action requested" ||
            idLower === "fd000000-0000-0000-0000-000000000307" ||
            idLower.includes("action requested") ||
            labelLower.includes("action requested")
          ) {
            const matchedVariantItem = variants?.find((v) => String(v.id) === String(activeApplicant.selectedVariantId));
            const desc = (matchedVariantItem?.description || matchedVariantItem?.name || matchedVariantItem?.type || activeApplicant.selectedVariantName || "").toLowerCase();
            const varId = String(activeApplicant.selectedVariantId || "").toLowerCase();
            const isUnblocking = desc.includes("unblock") || varId.includes("402");
            const isBlocking = (desc.includes("block") || varId.includes("401")) && !isUnblocking;
            if (isBlocking || isUnblocking) {
              val = isUnblocking ? "UNBLOCK GSM Handset" : "BLOCK GSM Handset";
            }
          }

          // Resolve fallback from activeApplicant properties
          if (
            (idLower === FIELD_ID_FULL_NAME.toLowerCase() || idLower === "fullname" || idLower === "name" || idLower.includes("full name") || idLower.includes("applicant") || idLower.includes("company") || labelLower.includes("full name") || labelLower.includes("applicant name")) &&
            ((isCompany && activeApplicant.companyName) || activeApplicant.firstName || activeApplicant.lastName)
          ) {
            const indivName = [activeApplicant.firstName, activeApplicant.middleName, activeApplicant.lastName, activeApplicant.suffix].filter(Boolean).join(" ");
            val = isCompany ? (activeApplicant.companyName || indivName) : indivName;
          } else if (
            (idLower === FIELD_ID_CONTACT_NO.toLowerCase() || idLower === "contactno" || idLower.includes("contact") || idLower.includes("phone") || idLower.includes("mobile") || labelLower.includes("contact") || labelLower.includes("mobile")) &&
            activeApplicant.contactNo
          ) {
            val = activeApplicant.contactNo;
          } else if (
            (idLower === FIELD_ID_EMAIL.toLowerCase() || idLower === "email" || idLower.includes("email") || labelLower.includes("email")) &&
            activeApplicant.email
          ) {
            val = activeApplicant.email;
          } else if (
            (idLower === FIELD_ID_REGION.toLowerCase() || idLower === "region" || labelLower === "region") &&
            activeApplicant.region
          ) {
            val = activeApplicant.region;
          } else if (
            (idLower === FIELD_ID_PROVINCE.toLowerCase() || idLower === "province" || labelLower === "province") &&
            activeApplicant.province
          ) {
            val = activeApplicant.province;
          } else if (
            (idLower === FIELD_ID_CITY.toLowerCase() || idLower === "city" || idLower.includes("municipality") || labelLower.includes("city") || labelLower.includes("municipality")) &&
            activeApplicant.city
          ) {
            val = activeApplicant.city;
          } else if (
            (idLower === FIELD_ID_BARANGAY.toLowerCase() || idLower === "barangay" || labelLower === "barangay") &&
            activeApplicant.barangay
          ) {
            val = activeApplicant.barangay;
          } else if (
            (idLower === FIELD_ID_STREET.toLowerCase() ||
              idLower === FIELD_ID_ADDRESS.toLowerCase() ||
              idLower === "street" ||
              idLower === "address" ||
              ((idLower.includes("address") || idLower.includes("street")) &&
                !idLower.includes("email") &&
                !idLower.includes("exam") &&
                !idLower.includes("seminar") &&
                !idLower.includes("station") &&
                !idLower.includes("seller") &&
                !idLower.includes("dealer"))) &&
            (activeApplicant.address || activeApplicant.street)
          ) {
            val = activeApplicant.address || activeApplicant.street;
          } else if (
            (idLower === FIELD_ID_ZIP_CODE.toLowerCase() || idLower === "zipcode" || idLower.includes("zip") || idLower.includes("postal") || labelLower.includes("zip") || labelLower.includes("postal")) &&
            activeApplicant.zipCode
          ) {
            val = activeApplicant.zipCode;
          } else if (
            (idLower === FIELD_ID_BIRTH_DATE.toLowerCase() || idLower === "birthdate" || idLower.includes("birth") || idLower.includes("dob") || labelLower.includes("birth")) &&
            (activeApplicant.birthDate || activeApplicant.birthYear)
          ) {
            val = activeApplicant.birthDate || `${activeApplicant.birthMonth || "01"}/${activeApplicant.birthDay || "01"}/${activeApplicant.birthYear}`;
          } else if (
            (idLower === FIELD_ID_SEX.toLowerCase() || idLower === "sex" || idLower === "gender" || labelLower === "sex" || labelLower === "gender") &&
            activeApplicant.sex
          ) {
            val = activeApplicant.sex;
          } else if (
            (idLower === FIELD_ID_CIVIL_STATUS.toLowerCase() || idLower === "civilstatus" || idLower.includes("civil status") || labelLower.includes("civil status")) &&
            activeApplicant.civilStatus
          ) {
            val = activeApplicant.civilStatus;
          } else if (
            (idLower === FIELD_ID_NATIONALITY.toLowerCase() || idLower === "nationality" || idLower.includes("citizenship") || labelLower.includes("nationality") || labelLower.includes("citizenship")) &&
            activeApplicant.nationality
          ) {
            val = activeApplicant.nationality;
          } else if (
            (idLower === FIELD_ID_SCHOOL_NAME.toLowerCase() || idLower === "fd000000-0000-0000-0000-000000000006" || idLower === "schoolname" || idLower === "schoolattended" || idLower.includes("school") || labelLower.includes("school") || labelLower.includes("university")) &&
            (activeApplicant.schoolName || activeApplicant.schoolAttended)
          ) {
            val = activeApplicant.schoolName || activeApplicant.schoolAttended;
          } else if (
            (idLower === FIELD_ID_COURSE_DEGREE.toLowerCase() || idLower === "coursedegree" || idLower === "coursetaken" || idLower.includes("course") || idLower.includes("degree") || labelLower.includes("course") || labelLower.includes("degree")) &&
            (activeApplicant.courseDegree || activeApplicant.courseTaken)
          ) {
            val = activeApplicant.courseDegree || activeApplicant.courseTaken;
          } else if (
            (idLower === FIELD_ID_YEAR_GRAD.toLowerCase() || idLower === "yeargraduated" || idLower.includes("yeargrad") || labelLower.includes("year graduated") || labelLower.includes("graduat")) &&
            activeApplicant.yearGraduated
          ) {
            val = activeApplicant.yearGraduated;
          } else if (
            (idLower === "fd000000-0000-0000-0000-000000000081" || idLower === "companyname" || idLower.includes("company")) &&
            activeApplicant.companyName
          ) {
            val = activeApplicant.companyName;
          } else if (
            (idLower === "fd000000-0000-0000-0000-000000000082" || idLower === "representativename" || idLower.includes("representative")) &&
            activeApplicant.representativeName
          ) {
            val = activeApplicant.representativeName;
          } else if (
            (idLower === "fd000000-0000-0000-0000-000000000083" || idLower === "representativeposition" || idLower.includes("position") || idLower.includes("designation")) &&
            activeApplicant.representativePosition
          ) {
            val = activeApplicant.representativePosition;
          } else if (
            (idLower === "fd000000-0000-0000-0000-000000000086" || idLower === "dtisecregistration" || idLower.includes("sec") || idLower.includes("dti")) &&
            activeApplicant.dtiSecRegistration
          ) {
            val = activeApplicant.dtiSecRegistration;
          } else if (
            idLower === FIELD_ID_SIGNATURE.toLowerCase() ||
            idLower === "signature" ||
            idLower.includes("signature")
          ) {
            val = activeApplicant.signatureUrl;
          }
        }
        const trimmed = val !== undefined && val !== null ? (typeof val === "string" ? val.trim() : String(val)) : "";
        if (trimmed === "" || trimmed === "false") {
          const fieldLabel = resolveFriendlyFieldLabel(id, labelMap, dynamicFieldLabels);
          fieldErrors[id] = fieldLabel
            ? `${fieldLabel} is required and cannot be left blank.`
            : "This required field cannot be left blank.";
        } else if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
          try {
            const parsed: unknown = JSON.parse(trimmed);
            if (typeof parsed === "object" && parsed !== null && "__sectionInstances" in parsed) {
              const rawInstances: unknown = Reflect.get(parsed, "__sectionInstances");
              if (Array.isArray(rawInstances)) {
                const fieldLabel = resolveFriendlyFieldLabel(id, labelMap, dynamicFieldLabels);
                const missingIndices: number[] = [];
                rawInstances.forEach((entry: unknown, idx: number) => {
                  const entryStr = typeof entry === "string" ? entry.trim() : entry !== null && entry !== undefined ? String(entry).trim() : "";
                  let isEntryMissing = entryStr === "" || entryStr === "false";
                  if (!isEntryMissing && entryStr.startsWith("[") && entryStr.endsWith("]")) {
                    try {
                      const nestedArr: unknown = JSON.parse(entryStr);
                      if (Array.isArray(nestedArr)) {
                        const hasFilledRow = nestedArr.some((row: unknown) => {
                          if (typeof row === "object" && row !== null) {
                            return Object.values(row).some(
                              (v: unknown) => typeof v === "string" && v.trim().length > 0
                            );
                          }
                          return false;
                        });
                        if (!hasFilledRow) isEntryMissing = true;
                      }
                    } catch {
                      // Non-JSON string
                    }
                  }
                  if (isEntryMissing) {
                    missingIndices.push(idx);
                    fieldErrors[`${id}__inst_${idx}`] = fieldLabel
                      ? `${fieldLabel} (Entry #${idx + 1}) is required and cannot be left blank.`
                      : `Entry #${idx + 1} is required and cannot be left blank.`;
                  }
                });
                if (missingIndices.length > 0) {
                  const firstMissing = missingIndices[0] + 1;
                  fieldErrors[id] = fieldLabel
                    ? `${fieldLabel} (Entry #${firstMissing}) is required and cannot be left blank.`
                    : `Entry #${firstMissing} is required and cannot be left blank.`;
                }
              }
            }
          } catch {
            // Non-JSON string, treat as normal value
          }
        } else if (isSpreadsheetPayloadString(trimmed)) {
          const parsedSheet = parseSpreadsheetPayload(trimmed);
          if (parsedSheet === null || parsedSheet.rows.length === 0) {
            const fieldLabel = resolveFriendlyFieldLabel(id, labelMap, dynamicFieldLabels);
            fieldErrors[id] = fieldLabel
              ? `${fieldLabel} requires at least one row.`
              : "This spreadsheet requires at least one row.";
          }
        } else if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
          try {
            const parsed: unknown = JSON.parse(trimmed);
            if (Array.isArray(parsed)) {
              const hasFilledField = parsed.some((row: unknown) => {
                if (typeof row === "object" && row !== null) {
                  return Object.values(row).some(
                    (v: unknown) => typeof v === "string" && v.trim().length > 0
                  );
                }
                return false;
              });
              if (!hasFilledField) {
                const fieldLabel = resolveFriendlyFieldLabel(id, labelMap, dynamicFieldLabels);
                fieldErrors[id] = fieldLabel
                  ? `${fieldLabel} requires at least one entry.`
                  : "This table requires at least one entry.";
              }
            }
          } catch {
            // Non-JSON string, treat as normal value
          }
        }
      });

      // 2. Specific format validation for Contact Number and Email fields in dynamic form
      fieldValues.forEach((fv) => {
        const fId = (fv.fieldId || "").toLowerCase().trim();
        const fLbl = (fv.fieldLabel || "").toLowerCase().trim();
        const val = typeof fv.value === "string" ? fv.value.trim() : "";

        if (val.length > 0) {
          if (fId === FIELD_ID_CONTACT_NO.toLowerCase() || fLbl === "contact / mobile number" || fLbl === "contact number" || fLbl === "mobile number") {
            const err = validateContactNumber(val);
            if (err) fieldErrors[fv.fieldId] = err;
          } else if (fId === FIELD_ID_EMAIL.toLowerCase() || fLbl === "email address" || fLbl === "email") {
            const err = validateEmailAddress(val);
            if (err) fieldErrors[fv.fieldId] = err;
          }
        }
      });
    }

    if (Object.keys(fieldErrors).length > 0) {
      setFormErrors?.(fieldErrors);
      const firstError = Object.values(fieldErrors)[0];
      Alert.alert("Validation Error", firstError || "Please fill in all required fields marked in red correctly.");
      return;
    }
    setFormErrors?.({});

    if (appMode === "BULK" && currentApplicantIndex < applicants.length - 1) {
      setCurrentApplicantIndex(currentApplicantIndex + 1);
      return;
    }
    setStep(4);
    return;
  }
  if (step === 4) {
    const effectiveRequirements: Array<ServiceRequirementItem | string> =
      variantRequirements && variantRequirements.length > 0
        ? variantRequirements
        : service.requirements && service.requirements.length > 0
        ? service.requirements
        : [];

    const mandatoryList = effectiveRequirements
      .map((req, idx) => ({ req, idx }))
      .filter(({ req }) => isRequirementMandatory(req));

    if (mandatoryList.length === 0) {
      // Automatic: No mandatory attachments required for this service/variant!
      setStep(5);
      return;
    }

    const missingMandatory = mandatoryList.filter(
      ({ req, idx }) => !isRequirementUploaded(req, idx, activeApplicant.uploads)
    );

    if (missingMandatory.length > 0) {
      const step4Errors: Record<string, string> = {};
      const missingTitles = missingMandatory.map(({ req, idx }) => {
        const title = typeof req === "string" ? req.replace(/\*$/, "").trim() : (req.name || req.label || req.title || `Requirement #${idx + 1}`).replace(/\*$/, "").trim();
        const reqId = typeof req === "object" && req !== null && req.id ? String(req.id).trim() : "";
        const primaryKey = reqId ? `req-${reqId}` : `req-${idx}`;
        step4Errors[primaryKey] = `${title} is required.`;
        if (reqId) step4Errors[reqId] = `${title} is required.`;
        step4Errors[`req-${idx}`] = `${title} is required.`;
        step4Errors[title] = `${title} is required.`;
        return title;
      });

      setFormErrors?.(step4Errors);

      Alert.alert(
        "Mandatory Attachment(s) Required",
        `Please attach the following required document(s) before proceeding:\n\n• ${missingTitles.join("\n• ")}`
      );
      return;
    }

    setFormErrors?.({});
    setStep(5);
    return;
  }
  if (step === 5) {
    const isApplicantComplete = isGeneralApplicantComplete(activeApplicant, service, variantRequirements);
    if (!isApplicantComplete) {
      Alert.alert("Incomplete Application", "Please complete all required fields and document uploads before submitting.");
      return;
    }
    setIsConfirmModalOpen(true);
  }
}

export function handleWizardBack({
  step,
  setStep,
  appMode,
  currentApplicantIndex,
  setCurrentApplicantIndex,
  onClose,
}: Pick<NavigationContext, "step" | "setStep" | "appMode" | "currentApplicantIndex" | "setCurrentApplicantIndex" | "onClose">) {
  if (step === 1) {
    onClose?.();
    return;
  }
  if (step === 3) {
    if (appMode === "BULK" && currentApplicantIndex > 0) {
      setCurrentApplicantIndex(currentApplicantIndex - 1);
      return;
    }
    setStep(2);
    return;
  }
  setStep(step - 1);
}
