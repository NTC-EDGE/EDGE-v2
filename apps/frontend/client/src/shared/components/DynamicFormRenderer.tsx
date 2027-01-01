import React, { useState, useEffect } from "react";
import { View, Text, TouchableOpacity } from "react-native";
import { COLORS } from "@edge/ui";
import { DynamicFormField } from "./dynamic-form/DynamicFormField";
import { DynamicFormRendererProps, FormSectionDto, FieldDto } from "./dynamic-form/dynamicFormTypes";
import {
  parseOptions,
  parseValidationRulesMetadata,
  evaluateVisibilityCondition,
  isFieldRowVisible,
  isSectionVisibleForRole,
  resolveEffectiveFieldPolicy,
  extractSectionAccessPolicy,
  extractSectionRepeatConfig,
  getRepeatableSectionInstanceCount,
  getFieldInstanceValue,
  setFieldInstanceValue,
  appendSectionInstance,
  removeSectionInstance,
  buildInstanceEvaluationValues,
  collectHiddenDependentFields,
  resolveFieldForContext,
  resolveSectionTitleForContext,
  FormEvaluationContext,
  buildFormVariantFlags,
} from "./dynamic-form/dynamicFormUtils";
import {
  DEFAULT_AMATEUR_PURCHASE_PARTICULARS_COLUMNS,
  DEFAULT_AMATEUR_SELL_TRANSFER_PARTICULARS_COLUMNS,
  DEFAULT_AMATEUR_EQUIPMENT_REPEATER_COLUMNS,
} from "./form-repeater/formRepeaterColumns";
import { useLocationData } from "./dynamic-form/useLocationData";
import { dynamicFormStyles as styles } from "./dynamic-form/DynamicFormRenderer.styles";
import { FormGrid } from "./FormGrid";
import { SPAM_COMPLAINT_NATURES, TELCO_COMPLAINT_NATURES } from "./NatureOfComplaintCheckboxGroup";
import { PERMIT_DETAILS_SERVICE_OPTIONS, resolvePermitTypes } from "./dynamic-form/dynamicFormConstants";
import { usePermitServicesQuery } from "../../auth/Services/permits/hooks/usePermitServicesQuery";

export type { DynamicFormRendererProps, FormDto, FormSectionDto, FieldDto } from "./dynamic-form/dynamicFormTypes";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const DynamicFormRenderer: React.FC<DynamicFormRendererProps> = ({
  form,
  values = {},
  onChange,
  onStructuredNameChange,
  structuredNameData,
  applicantName,
  applicantType = "individual",
  serviceCategory,
  serviceTitle,
  selectedVariantId,
  secondaryVariantId,
  includeModification = false,
  includeDuplicate = false,
  variants = [],
  variantElements = [],
  selectedElementId,
  errors = {},
  hideSections = [],
  isBulk = false,
  appMode = "SINGLE",
}) => {
  const [selectedRegionId, setSelectedRegionId] = useState<string | undefined>();
  const [selectedProvinceId, setSelectedProvinceId] = useState<string | undefined>();
  const [selectedMunicipalityId, setSelectedMunicipalityId] = useState<string | undefined>();
  const { regions, provinces, municipalities, barangays } = useLocationData(selectedRegionId, selectedProvinceId, selectedMunicipalityId);

  // Auto-sync location IDs from existing values on load
  useEffect(() => {
    const rawRVal = values?.["region"] ?? values?.["Region"] ?? "";
    const rVal = typeof rawRVal === "string" ? rawRVal : "";
    if (rVal && regions.length > 0 && !selectedRegionId) {
      const match = regions.find((r) => r.name.toLowerCase() === rVal.toLowerCase() || r.id === rVal);
      if (match) setSelectedRegionId(match.id);
    }
  }, [values, regions, selectedRegionId]);

  useEffect(() => {
    const rawPVal = values?.["province"] ?? values?.["Province"] ?? "";
    const pVal = typeof rawPVal === "string" ? rawPVal : "";
    if (pVal && provinces.length > 0 && !selectedProvinceId) {
      const match = provinces.find((p) => p.name.toLowerCase() === pVal.toLowerCase() || p.id === pVal);
      if (match) setSelectedProvinceId(match.id);
    }
  }, [values, provinces, selectedProvinceId]);

  useEffect(() => {
    const rawCVal = values?.["city"] ?? values?.["City"] ?? values?.["cityMunicipality"] ?? values?.["city_municipality"] ?? "";
    const cVal = typeof rawCVal === "string" ? rawCVal : "";
    if (cVal && municipalities.length > 0 && !selectedMunicipalityId) {
      const match = municipalities.find((m) => m.name.toLowerCase() === cVal.toLowerCase() || m.id === cVal);
      if (match) setSelectedMunicipalityId(match.id);
    }
  }, [values, municipalities, selectedMunicipalityId]);

  const matchedVariant = variants.find((v) => String(v.id) === String(selectedVariantId));
  const matchedSecondaryVariant = secondaryVariantId
    ? variants.find((v) => String(v.id) === String(secondaryVariantId))
    : undefined;
  const matchedElement = variantElements.find((e) => String(e.id) === String(selectedElementId));

  const varDesc = (matchedVariant?.description || matchedVariant?.name || matchedVariant?.type || "").toLowerCase();
  const varId = String(selectedVariantId || "").toLowerCase();
  const isUnblocking = varDesc.includes("unblock") || varId.includes("402");
  const isBlocking = (varDesc.includes("block") || varId.includes("401")) && !isUnblocking;
  const isBlockingOrUnblocking = isBlocking || isUnblocking;
  const isSpamComplaint = (varDesc.includes("spam") || varDesc.includes("scam") || varDesc.includes("threat") || varId.includes("403")) && !varDesc.includes("tape");
  const isTelcoComplaint = (varDesc.includes("telecommunications") || varDesc.includes("broadcast service") || varDesc.includes("provider") || varId.includes("404")) && !varDesc.includes("tape") && !isSpamComplaint;
  const isTapePreservation = varDesc.includes("tape") || varDesc.includes("preservation") || varId.includes("405");

  const flags = buildFormVariantFlags(
    serviceCategory,
    serviceTitle,
    selectedVariantId,
    variants,
    variantElements,
    applicantType,
    includeModification
  );

  const isPermitService =
    flags.isPermitService ||
    Boolean(serviceCategory && serviceCategory.toLowerCase().includes("permit")) ||
    Boolean(serviceTitle && serviceTitle.toLowerCase().includes("permit"));

  const sTitle = (serviceTitle || "").toLowerCase();
  const sCat = (serviceCategory || "").toLowerCase();
  const isCopyOfPermit =
    Boolean(
      (sTitle.includes("copy") && sTitle.includes("permit")) ||
      (sCat.includes("permit") && sTitle.includes("copy")) ||
      sTitle.includes("copy of permit")
    );

  const { serviceOptions: dynamicPermitServices, getTypesForService } = usePermitServicesQuery(isCopyOfPermit);

  const schemaHasActionRequested = React.useMemo(() => {
    const secs = form?.sections || [];
    return secs.some((s) =>
      (s.fields || []).some((f) => {
        const fid = (f.fieldId || f.id || "").toLowerCase().trim();
        const lbl = (f.label || "").toLowerCase().trim();
        return (
          fid === "action_requested" ||
          fid === "fd000000-0000-0000-0000-000000000307" ||
          lbl.includes("action requested")
        );
      })
    );
  }, [form?.sections]);

  const schemaHasCopyOfPermitFields = React.useMemo(() => {
    const secs = form?.sections || [];
    return secs.some((s) =>
      (s.fields || []).some((f) => {
        const fid = (f.fieldId || f.id || "").toLowerCase().trim();
        const lbl = (f.label || "").toLowerCase().trim();
        return (
          fid === "detailsservice" ||
          fid === "details_service" ||
          fid === "fd000000-0000-0000-0000-000000000244" ||
          lbl === "detailsservice" ||
          lbl === "details service"
        );
      })
    );
  }, [form?.sections]);

  useEffect(() => {
    if (!isBlockingOrUnblocking || !schemaHasActionRequested) return;
    const targetVal = isUnblocking ? "UNBLOCK GSM Handset" : "BLOCK GSM Handset";
    const currentVal = (values && values["action_requested"]) || (values && values["Action Requested"]) || (values && values["fd000000-0000-0000-0000-000000000307"]) || "";
    if (currentVal !== targetVal) {
      onChange("action_requested", "Action Requested", targetVal);
    }
  }, [isBlockingOrUnblocking, schemaHasActionRequested, isUnblocking, values, onChange]);

  // Pre-initialize Copy of Permit default values only when those fields exist in the form schema
  useEffect(() => {
    if (!isCopyOfPermit || !schemaHasCopyOfPermitFields) return;
    const currentService =
      values?.["detailsService"] ||
      values?.["details_service"] ||
      values?.["DetailsService"] ||
      values?.["fd000000-0000-0000-0000-000000000244"];
    if (!currentService) {
      const defaultSvc = PERMIT_DETAILS_SERVICE_OPTIONS[0]?.value ?? "Permits in AMateur";
      const dynamicTypes = getTypesForService(defaultSvc);
      const availableTypes = dynamicTypes.length > 0 ? dynamicTypes : resolvePermitTypes(defaultSvc);
      const defaultType = availableTypes[0]?.value ?? "";
      onChange("detailsService", "DetailsService", defaultSvc);
      onChange("targetPermitType", "Type", defaultType);
      onChange("noOfCopies", "No. of Copies", "1");
    }
  }, [isCopyOfPermit, schemaHasCopyOfPermitFields, values, onChange, getTypesForService]);

  const resolvedElementCodes: string[] = [];
  if (matchedElement?.code) {
    resolvedElementCodes.push(matchedElement.code);
  } else {
    for (const elem of variantElements) {
      if (elem.code) {
        resolvedElementCodes.push(elem.code);
      }
    }
  }

  const resolvedElementNames: string[] = [];
  if (matchedElement?.name) {
    resolvedElementNames.push(matchedElement.name);
  } else if (matchedElement?.description) {
    resolvedElementNames.push(matchedElement.description);
  } else {
    for (const elem of variantElements) {
      if (elem.name) {
        resolvedElementNames.push(elem.name);
      } else if (elem.description) {
        resolvedElementNames.push(elem.description);
      }
    }
  }

  const effectiveVariantName =
    matchedVariant?.name ||
    (matchedVariant?.description && matchedVariant?.type
      ? `${matchedVariant.description} (${matchedVariant.type})`
      : matchedVariant?.description || matchedVariant?.type);

  const effectiveSecondaryVariantName =
    matchedSecondaryVariant?.name ||
    (matchedSecondaryVariant?.description && matchedSecondaryVariant?.type
      ? `${matchedSecondaryVariant.description} (${matchedSecondaryVariant.type})`
      : matchedSecondaryVariant?.description || matchedSecondaryVariant?.type);

  const evaluationContext: FormEvaluationContext = {
    serviceCategory,
    serviceTitle,
    serviceName: form?.serviceName || serviceTitle,
    serviceCode: form?.serviceCode,
    applicationType: matchedVariant?.type || effectiveVariantName,
    variantType: matchedVariant?.type ? String(matchedVariant.type) : undefined,
    variantId: selectedVariantId,
    variantName: effectiveVariantName,
    variantDescription: matchedVariant?.description || effectiveVariantName,
    secondaryVariantId,
    secondaryVariantType: matchedSecondaryVariant?.type ? String(matchedSecondaryVariant.type) : (includeModification ? "Modification" : undefined),
    secondaryVariantName: effectiveSecondaryVariantName,
    secondaryVariantDescription: matchedSecondaryVariant?.description || effectiveSecondaryVariantName,
    includeModification,
    includeDuplicate,
    elementCodes: resolvedElementCodes,
    elementNames: resolvedElementNames,
    applicantType,
    formValues: values,
  };

  const sections = form?.sections || [];

  const schemaLabelCounts = React.useMemo(() => {
    const counts = new Map<string, number>();
    for (const sec of sections) {
      for (const sf of sec.fields || []) {
        const lbl = (sf.label || "").toLowerCase().trim();
        if (lbl.length > 0) {
          counts.set(lbl, (counts.get(lbl) ?? 0) + 1);
        }
      }
    }
    return counts;
  }, [sections]);

  const isUniqueSchemaLabel = (label: string | undefined): boolean => {
    const lbl = (label || "").toLowerCase().trim();
    return lbl.length > 0 && schemaLabelCounts.get(lbl) === 1;
  };

  const hasSeparateOthersSpecField = sections.some((s) =>
    (s.fields || []).some((f) => {
      const id = (f.fieldId || f.id || "").toLowerCase();
      const lbl = (f.label || "").toLowerCase();
      return (
        id === "others_specification" ||
        id === "fd000000-0000-0000-0000-000000000328" ||
        lbl.includes("if others, please specify")
      );
    })
  );

  const renderFieldInstance = (
    field: FieldDto,
    fIdx: number,
    section: FormSectionDto,
    instanceCtx?: {
      index: number;
      totalCount: number;
      instanceValues: Record<string, string>;
      instanceEvalContext: FormEvaluationContext;
    }
  ) => {
    const rawTargetId = field.fieldId || field.id || `field-${fIdx}`;
    const fIdLower = rawTargetId.toLowerCase();
    const labelLower = (field.label || "").toLowerCase().trim();
    const rawType = (field.fieldType || field.type || "").toLowerCase();
    const validationMeta = parseValidationRulesMetadata(field);

    const isActionRequestedField =
      fIdLower === "action_requested" ||
      fIdLower === "fd000000-0000-0000-0000-000000000307" ||
      labelLower.includes("action requested");
    const isDetailsServiceField =
      fIdLower === "detailsservice" ||
      fIdLower === "details_service" ||
      fIdLower === "fd000000-0000-0000-0000-000000000244" ||
      labelLower === "detailsservice" ||
      labelLower === "details service";
    const isPermitTypeField =
      isCopyOfPermit &&
      (fIdLower === "targetpermittype" ||
        fIdLower === "target_permit_type" ||
        fIdLower === "fd000000-0000-0000-0000-000000000245" ||
        labelLower === "type" ||
        labelLower.includes("permit type"));
    const isExplicitSelect =
      rawType === "dropdown" ||
      rawType === "select" ||
      rawType === "radio";
    const isNatureOfComplaintField =
      !isExplicitSelect &&
      (fIdLower === "complaint_types" ||
        fIdLower === "fd000000-0000-0000-0000-000000000327" ||
        labelLower === "nature of complaint" ||
        labelLower.includes("nature of complaint") ||
        labelLower.includes("complaint category"));
    const isOthersSpecificationField =
      fIdLower === "others_specification" ||
      fIdLower === "fd000000-0000-0000-0000-000000000328" ||
      labelLower.includes("if others, please specify");
    const isIncidentOthersField =
      fIdLower === "incident_others_specify" ||
      fIdLower === "fd000000-0000-0000-0000-000000000318" ||
      fIdLower === "fd000000-0000-0000-0000-000000000338" ||
      (labelLower === "please specify" && isBlockingOrUnblocking);
    const isIncidentTypeField =
      fIdLower === "loss_reason" ||
      fIdLower === "fd000000-0000-0000-0000-000000000313" ||
      labelLower === "incident type" ||
      labelLower.includes("incident type");
    const isUnblockingDetailsField =
      fIdLower === "unblocking_details" ||
      fIdLower === "fd000000-0000-0000-0000-000000000321" ||
      (isUnblocking && labelLower === "details");
    const isTimeField =
      rawType === "time" ||
      fIdLower === "time_of_incident" ||
      fIdLower === "time_of_airing" ||
      fIdLower === "fd000000-0000-0000-0000-000000000329" ||
      fIdLower === "fd000000-0000-0000-0000-000000000335" ||
      labelLower.includes("time of incident") ||
      labelLower.includes("time of transaction") ||
      labelLower.includes("time of airing");
    const isSpreadsheetField =
      rawType === "spreadsheet" ||
      rawType === "bulk-table" ||
      rawType === "bulk_table" ||
      rawType === "excel";
    const isRepeaterField =
      !isSpreadsheetField &&
      (rawType === "repeater" ||
        rawType === "table" ||
        rawType === "repeatable" ||
        fIdLower.includes("equipmentdetails") ||
        fIdLower.includes("devicesdetails") ||
        fIdLower.includes("device_particulars") ||
        fIdLower.includes("sim_mobile_numbers") ||
        fIdLower.includes("attached_proof_documents") ||
        fIdLower === "fd000000-0000-0000-0000-000000000331" ||
        fIdLower === "fd000000-0000-0000-0000-000000000332" ||
        fIdLower === "fd000000-0000-0000-0000-000000000333" ||
        labelLower.includes("attached proof") ||
        labelLower.includes("device particulars") ||
        labelLower.includes("sim card / mobile numbers") ||
        Boolean(field.repeaterColumns && Array.isArray(field.repeaterColumns) && field.repeaterColumns.length > 0));

    const isBsdField = fIdLower.includes("bsd") || labelLower.includes("bsd no");
    const isVasRegField = fIdLower.includes("vasregistration") || fIdLower.includes("vasregno");
    const isIntendedUseField = !isExplicitSelect && (fIdLower.includes("intendeduse") || labelLower.includes("intended use"));
    const isVasServicesField = !isExplicitSelect && (fIdLower.includes("valueaddedservices") || labelLower.includes("value added service"));
    const parsedFieldOptions = parseOptions(field);
    const isSignature = !isExplicitSelect && (rawType === "signature" || labelLower.includes("signature"));
    const isCheckbox =
      !isExplicitSelect &&
      (rawType === "checkbox" ||
        rawType === "checkbox_group" ||
        rawType === "checkboxgroup" ||
        rawType.includes("checkbox") ||
        labelLower.includes("declare"));
    const isRadio =
      !isCheckbox &&
      (rawType === "radio" || rawType === "radio_group" || rawType.includes("radio"));
    const isDropdown =
      !isRadio &&
      (rawType === "dropdown" ||
        rawType === "select" ||
        rawType.includes("dropdown") ||
        rawType.includes("select") ||
        (parsedFieldOptions.length > 0 && !isCheckbox) ||
        isDetailsServiceField ||
        isPermitTypeField);
    const isDate = !isExplicitSelect && (rawType === "date" || labelLower.includes("date"));
    const isNumber =
      rawType === "number" ||
      labelLower.includes("power") ||
      labelLower.includes("watts") ||
      labelLower.includes("height") ||
      labelLower.includes("weight") ||
      labelLower.includes("gain") ||
      labelLower.includes("diameter");
    const isContactField = labelLower.includes("contact") || labelLower.includes("mobile") || rawType === "tel" || rawType === "phone";
    const isEmailField = labelLower.includes("email") || rawType === "email";

    let defaultSpan: 12 | 8 | 6 | 4 | 3 = 6;
    if (
      isActionRequestedField ||
      isNatureOfComplaintField ||
      isRepeaterField ||
      isSignature ||
      isCheckbox ||
      isRadio ||
      isBsdField ||
      isVasRegField ||
      isIntendedUseField ||
      isVasServicesField ||
      isUnblockingDetailsField ||
      rawType === "textarea" ||
      labelLower.includes("remarks") ||
      labelLower.includes("circumstances") ||
      labelLower.includes("service area") ||
      labelLower.includes("points of comm") ||
      labelLower.includes("exact location") ||
      labelLower.includes("network diagram") ||
      labelLower.includes("details and supporting")
    ) {
      defaultSpan = 12;
    }
    const span: 12 | 8 | 6 | 4 | 3 =
      isSpreadsheetField || isRepeaterField || isNatureOfComplaintField || isIntendedUseField || isVasServicesField || isSignature
        ? 12
        : validationMeta.cols === 1
        ? 6
        : validationMeta.cols === 2
        ? 12
        : defaultSpan;

    const activeValues = instanceCtx ? instanceCtx.instanceValues : values;
    const activeEvalContext = instanceCtx ? instanceCtx.instanceEvalContext : evaluationContext;
    const fKeyTrimmed = typeof field.fieldKey === "string" ? field.fieldKey.trim() : "";
    const fKeyLower = fKeyTrimmed.toLowerCase();
    const isLabelUnique = isUniqueSchemaLabel(field.label);
    const rawStoredVal =
      (values && values[rawTargetId]) ||
      (values && values[fIdLower]) ||
      (values && field.id && (values[field.id] || values[field.id.toLowerCase()])) ||
      (values && field.fieldId && (values[field.fieldId] || values[field.fieldId.toLowerCase()])) ||
      (values && fKeyTrimmed.length > 0 && (values[fKeyTrimmed] || values[fKeyLower])) ||
      (isLabelUnique
        ? values && field.label && (values[field.label] || values[labelLower])
        : undefined) ||
      "";
    let val = instanceCtx
      ? getFieldInstanceValue(rawStoredVal, instanceCtx.index)
      : rawStoredVal ||
        (isOthersSpecificationField ? values?.["others_specification"] || "" : "") ||
        (isIncidentOthersField ? values?.["incident_others_specify"] || "" : "") ||
        "";
    if (isActionRequestedField && isBlockingOrUnblocking && !val) {
      val = isUnblocking ? "UNBLOCK GSM Handset" : "BLOCK GSM Handset";
    }

    const emitValueChange = (fId: string, fLbl: string, newValue: string) => {
      if (instanceCtx) {
        const storedForField =
          values?.[fId] ??
          values?.[fId.toLowerCase()] ??
          (isUniqueSchemaLabel(fLbl) ? values?.[fLbl] : undefined) ??
          "";
        const encoded = setFieldInstanceValue(
          storedForField,
          instanceCtx.index,
          newValue,
          instanceCtx.totalCount
        );
        onChange(fId, fLbl, encoded);
        return;
      }
      onChange(fId, fLbl, newValue);
    };

    let dropdownOptions: Array<{ label: string; value: string }> = [];
    if (parsedFieldOptions.length > 0) {
      // 1. Highest priority: options explicitly configured by admin in Form Builder
      dropdownOptions = parsedFieldOptions;
    } else if (isDetailsServiceField) {
      dropdownOptions = dynamicPermitServices.length > 0 ? dynamicPermitServices : PERMIT_DETAILS_SERVICE_OPTIONS;
    } else if (isPermitTypeField) {
      const currentDetailsService =
        activeValues?.["detailsService"] ||
        activeValues?.["details_service"] ||
        activeValues?.["DetailsService"] ||
        activeValues?.["fd000000-0000-0000-0000-000000000244"] ||
        (dynamicPermitServices.length > 0 ? dynamicPermitServices[0]?.value : undefined) ||
        PERMIT_DETAILS_SERVICE_OPTIONS[0]?.value ||
        "Permits in AMateur";
      const dynamicTypes = getTypesForService(currentDetailsService);
      dropdownOptions = dynamicTypes.length > 0 ? dynamicTypes : resolvePermitTypes(currentDetailsService);
    } else if (labelLower === "region" || fIdLower === "region" || fIdLower.includes("region")) {
      dropdownOptions = regions.map((r: { id: string; name: string }) => ({ label: r.name, value: r.name }));
    } else if (labelLower === "province" || fIdLower === "province" || fIdLower.includes("province")) {
      dropdownOptions = provinces.map((p: { id: string; name: string }) => ({ label: p.name, value: p.name }));
    } else if (labelLower.includes("city") || labelLower.includes("municipality") || fIdLower === "city" || fIdLower.includes("city") || fIdLower.includes("municipality")) {
      dropdownOptions = municipalities.map((m: { id: string; name: string }) => ({ label: m.name, value: m.name }));
    } else if (labelLower === "barangay" || fIdLower === "barangay" || fIdLower.includes("barangay")) {
      dropdownOptions = barangays.map((b: { id: string; name: string }) => ({ label: b.name, value: b.name }));
    } else if (isNatureOfComplaintField) {
      const fallbackNatures = isSpamComplaint
        ? SPAM_COMPLAINT_NATURES
        : isTelcoComplaint
        ? TELCO_COMPLAINT_NATURES
        : [];
      dropdownOptions = fallbackNatures.map((n) => ({ label: n, value: n }));
    }

    const effectivePolicy = resolveEffectiveFieldPolicy(field, section, activeEvalContext, "client");
    const isFieldRequired = effectivePolicy.required;
    const isFieldDisabled = effectivePolicy.disabled || (isActionRequestedField && isBlockingOrUnblocking);

    const isAmateurPurchaseParticulars =
      (flags.isAmateurPurchasePossessVariant || flags.isAmateurPurchaseVariant) &&
      (fIdLower.includes("particular") ||
        labelLower.includes("particular") ||
        rawTargetId === "fd000000-0000-0000-0000-000000000340");

    const isAmateurSellTransferParticulars =
      flags.isAmateurSellTransfer &&
      (fIdLower.includes("particular") ||
        labelLower.includes("particular") ||
        rawTargetId === "fd000000-0000-0000-0000-000000000340");

    const isAmateurVanityParticulars =
      flags.isVanity &&
      (fIdLower.includes("particular") ||
        labelLower.includes("particular") ||
        rawTargetId === "fd000000-0000-0000-0000-000000000340");

    const hasSchemaRepeaterColumns = (() => {
      if (Array.isArray(field.repeaterColumns) && field.repeaterColumns.length > 0) {
        return true;
      }
      if (typeof field.validationRules === "string" && field.validationRules.trim().startsWith("{")) {
        try {
          const parsedRules: unknown = JSON.parse(field.validationRules.trim());
          if (typeof parsedRules === "object" && parsedRules !== null && !Array.isArray(parsedRules)) {
            const cols = Reflect.get(parsedRules, "repeaterColumns") ?? Reflect.get(parsedRules, "columns");
            if (Array.isArray(cols) && cols.length > 0) return true;
          }
        } catch {
          // ignore
        }
      }
      return false;
    })();

    const baseCustomRepeaterColumns = hasSchemaRepeaterColumns
      ? undefined
      : isAmateurPurchaseParticulars
      ? DEFAULT_AMATEUR_PURCHASE_PARTICULARS_COLUMNS
      : isAmateurSellTransferParticulars
      ? DEFAULT_AMATEUR_SELL_TRANSFER_PARTICULARS_COLUMNS
      : isAmateurVanityParticulars
      ? DEFAULT_AMATEUR_EQUIPMENT_REPEATER_COLUMNS
      : undefined;

    const customRepeaterColumns =
      baseCustomRepeaterColumns && parsedFieldOptions.length > 0
        ? baseCustomRepeaterColumns.map((col) =>
            col.key === "stationClass" || col.key === "classOfStation"
              ? { ...col, options: parsedFieldOptions }
              : col
          )
        : baseCustomRepeaterColumns;

    const customAddButtonLabel =
      isAmateurPurchaseParticulars || isAmateurSellTransferParticulars
        ? "Add Station / Class Particulars"
        : isAmateurVanityParticulars
        ? "Add Equipment"
        : undefined;

    const resolvedPlaceholder =
      validationMeta.placeholder ||
      field.placeholder ||
      (isDropdown ? `Select ${field.label}...` : `Enter ${field.label}...`);

    return (
      <DynamicFormField
        key={instanceCtx ? `${rawTargetId}__inst_${instanceCtx.index}` : rawTargetId}
        field={field}
        targetId={rawTargetId}
        instanceFieldKey={instanceCtx ? `${rawTargetId}__inst_${instanceCtx.index}` : undefined}
        val={val || validationMeta.defaultValue || ""}
        disabled={isFieldDisabled}
        isEvaluatorManaged={effectivePolicy.isEvaluatorManaged}
        disabledNotice={effectivePolicy.disabledNotice}
        err={
          (instanceCtx ? errors?.[`${rawTargetId}__inst_${instanceCtx.index}`] : undefined) ||
          errors?.[rawTargetId] ||
          (isLabelUnique ? errors?.[field.label] : undefined) ||
          (field.id !== undefined ? errors?.[field.id] : undefined) ||
          (field.fieldId !== undefined ? errors?.[field.fieldId] : undefined) ||
          (isIncidentOthersField ? errors?.["incident_others_specify"] : undefined) ||
          (isOthersSpecificationField ? errors?.["others_specification"] : undefined)
        }
        displayLabel={field.label}
        isRequired={isFieldRequired}
        span={span}
        dropdownOptions={dropdownOptions}
        placeholder={resolvedPlaceholder}
        helpText={validationMeta.helpText}
        maxLength={validationMeta.maxLength}
        isNameField={false}
        isSpreadsheetField={isSpreadsheetField}
        isRepeaterField={isRepeaterField}
        isBsdField={isBsdField}
        isVasRegField={isVasRegField}
        isIntendedUseField={isIntendedUseField}
        isVasServicesField={isVasServicesField}
        isNatureOfComplaintField={isNatureOfComplaintField}
        hideInlineOthersSpecify={hasSeparateOthersSpecField}
        isTimeField={isTimeField}
        othersSpecifyValue={(values && values["others_specification"]) || (values && values["If Others, Please Specify"]) || ""}
        onOthersSpecifyChange={(text) => onChange("others_specification", "If Others, Please Specify", text)}
        isSignature={isSignature}
        isCheckbox={isCheckbox}
        isRadio={isRadio}
        isDropdown={isDropdown}
        isDate={isDate}
        isNumber={isNumber}
        isContactField={isContactField}
        isEmailField={isEmailField}
        isNonIndividualEntity={applicantType === "company"}
        isAmateurPermitService={isPermitService}
        isIndividualVar={applicantType === "individual"}
        showCallSign={!isPermitService}
        structuredNameData={structuredNameData}
        applicantName={applicantName}
        isBulk={isBulk}
        appMode={appMode}
        customRepeaterColumns={customRepeaterColumns}
        customAddButtonLabel={customAddButtonLabel}
        onChange={(fId, fLbl, newValue) => {
          emitValueChange(fId, fLbl, newValue);
          if (!instanceCtx && isOthersSpecificationField && fId !== "others_specification") {
            onChange("others_specification", fLbl, newValue);
          }
          if (!instanceCtx && isIncidentOthersField && fId !== "incident_others_specify") {
            onChange("incident_others_specify", fLbl, newValue);
          }
          if (isCheckbox || isRadio || isDropdown) {
            const nextVals: Record<string, string> = {
              ...activeValues,
              [fId]: newValue,
              [fId.toLowerCase()]: newValue,
              ...(isUniqueSchemaLabel(fLbl) ? { [fLbl]: newValue, [fLbl.toLowerCase()]: newValue } : {}),
              ...(fKeyTrimmed.length > 0 ? { [fKeyTrimmed]: newValue, [fKeyLower]: newValue } : {}),
            };
            const scopeSections = instanceCtx ? [section] : sections;
            const staleFields = collectHiddenDependentFields(
              scopeSections,
              fId,
              nextVals,
              activeEvalContext,
              fKeyTrimmed || undefined
            );
            for (const stale of staleFields) {
              emitValueChange(stale.fieldId, stale.label, "");
            }
          }
        }}
        onStructuredNameChange={onStructuredNameChange}
        onDropdownChange={(v) => {
          const clearStaleDependents = () => {
            const nextVals: Record<string, string> = {
              ...activeValues,
              [rawTargetId]: v,
              [fIdLower]: v,
              ...(isLabelUnique ? { [field.label]: v, [labelLower]: v } : {}),
              ...(fKeyTrimmed.length > 0 ? { [fKeyTrimmed]: v, [fKeyLower]: v } : {}),
            };
            const scopeSections = instanceCtx ? [section] : sections;
            const staleFields = collectHiddenDependentFields(
              scopeSections,
              rawTargetId,
              nextVals,
              activeEvalContext,
              fKeyTrimmed || undefined
            );
            for (const stale of staleFields) {
              emitValueChange(stale.fieldId, stale.label, "");
            }
          };
          if (isDetailsServiceField) {
            emitValueChange(rawTargetId, field.label, v);
            const availableTypes = getTypesForService(v);
            const firstType = availableTypes[0]?.value || "";
            onChange("targetPermitType", "Type", firstType);
            clearStaleDependents();
            return;
          }
          if (isPermitTypeField) {
            emitValueChange(rawTargetId, field.label, v);
            clearStaleDependents();
            return;
          }
          emitValueChange(rawTargetId, field.label, v);
          clearStaleDependents();
          if (isIncidentTypeField && v !== "Others") {
            onChange("incident_others_specify", "Please specify", "");
            onChange("fd000000-0000-0000-0000-000000000338", "Please specify", "");
          }
          if (labelLower === "region" || fIdLower === "region" || fIdLower.includes("region")) {
            const found = regions.find((r: { id: string; name: string }) => r.name.toLowerCase() === v.toLowerCase() || r.id === v);
            setSelectedRegionId(found?.id);
            setSelectedProvinceId(undefined);
            setSelectedMunicipalityId(undefined);
          } else if (labelLower === "province" || fIdLower === "province" || fIdLower.includes("province")) {
            const found = provinces.find((p: { id: string; name: string }) => p.name.toLowerCase() === v.toLowerCase() || p.id === v);
            setSelectedProvinceId(found?.id);
            setSelectedMunicipalityId(undefined);
          } else if (labelLower.includes("city") || labelLower.includes("municipality") || fIdLower === "city" || fIdLower.includes("city") || fIdLower.includes("municipality")) {
            const found = municipalities.find((m: { id: string; name: string }) => m.name.toLowerCase() === v.toLowerCase() || m.id === v);
            setSelectedMunicipalityId(found?.id);
          }
        }}
      />
    );
  };

  const isPersonalInfoSection = (sec: FormSectionDto): boolean => {
    const k = (sec.key || sec.id || "").trim().toLowerCase();
    const t = (sec.title || "").trim().toLowerCase();
    return (
      k === "applicant" ||
      k === "applicantperson" ||
      k === "applicantparticulars" ||
      k === "applicantaddress" ||
      k === "applicantcontact" ||
      k === "applicant_information" ||
      t === "applicant particulars" ||
      t === "applicant details" ||
      t === "applicant information"
    );
  };

  const isStandardPersonalProfileField = (field: FieldDto): boolean => {
    const idLower = (field.fieldId || field.id || "").trim().toLowerCase();
    const lblLower = (field.label || "").trim().toLowerCase();
    if (!lblLower && !idLower) return true;

    const standardExactOrSubstrings = [
      "first name",
      "firstname",
      "middle name",
      "middlename",
      "last name",
      "lastname",
      "suffix",
      "full name",
      "fullname",
      "applicant name",
      "applicantname",
      "name of applicant",
      "company name",
      "companyname",
      "business name",
      "businessname",
      "registered business",
      "representative",
      "designation",
      "position",
      "sec / dti",
      "dti / sec",
      "dtisec",
      "birth",
      "date of birth",
      "dob",
      "sex",
      "gender",
      "civil status",
      "civilstatus",
      "marital",
      "nationality",
      "citizenship",
      "contact no",
      "contact number",
      "contactnumber",
      "mobile",
      "telephone",
      "phone",
      "email",
      "region",
      "province",
      "city",
      "municipality",
      "barangay",
      "street",
      "unit no",
      "unit number",
      "building name",
      "bldg",
      "address",
      "zip",
      "postal",
      "signature",
      "declaration",
    ];

    return standardExactOrSubstrings.some(
      (kw) => lblLower === kw || lblLower.includes(kw) || idLower === kw || idLower.includes(kw)
    );
  };

  const visibleSections = sections.filter((sec) => {
    if (!sec) return false;
    const k = (sec.key || sec.id || "").trim().toLowerCase();
    const t = (sec.title || "").trim().toLowerCase();
    if (hideSections.includes(k) || hideSections.includes(t)) return false;

    if (!isSectionVisibleForRole(sec, evaluationContext, "client")) {
      return false;
    }

    if (isPersonalInfoSection(sec)) {
      const hasCustomFields = (sec.fields || []).some((f) => {
        if (isStandardPersonalProfileField(f)) return false;
        const resolved = resolveFieldForContext(f, evaluationContext);
        return resolveEffectiveFieldPolicy(resolved, sec, evaluationContext, "client").visible;
      });
      if (!hasCustomFields) {
        return false;
      }
    }

    return true;
  });

  return (
    <View style={styles.container}>
      {visibleSections.map((section, sIdx) => {
        const isPersonalSec = isPersonalInfoSection(section);
        const sectionPolicy = extractSectionAccessPolicy(section);
        const repeatCfg = extractSectionRepeatConfig(section);
        const rawFields = (section.fields || []).filter(
          (f) => !isPersonalSec || !isStandardPersonalProfileField(f)
        );

        // True Repeatable Form Section: renders N full numbered section cards with independent values!
        if (repeatCfg?.enabled) {
          const minInst = Math.max(1, repeatCfg.minInstances ?? 1);
          const maxInst = Math.max(minInst, repeatCfg.maxInstances ?? 20);
          const instanceCount = getRepeatableSectionInstanceCount(section, values, minInst);
          const sectionDisplayNum = sIdx + 1;
          const displaySectionTitle = resolveSectionTitleForContext(section, evaluationContext);
          const addButtonLabel = repeatCfg.addButtonLabel?.trim() || `Add New ${displaySectionTitle}`;

          const handleAddInstance = () => {
            if (instanceCount >= maxInst) return;
            for (const rawField of rawFields) {
              const fid = rawField.fieldId || rawField.id || "";
              if (!fid) continue;
              const existingRaw =
                values?.[fid] ??
                values?.[fid.toLowerCase()] ??
                (isUniqueSchemaLabel(rawField.label) ? values?.[rawField.label] : undefined) ??
                "";
              onChange(fid, rawField.label, appendSectionInstance(existingRaw, instanceCount));
            }
          };

          const handleRemoveInstance = (removeIdx: number) => {
            if (instanceCount <= minInst) return;
            for (const rawField of rawFields) {
              const fid = rawField.fieldId || rawField.id || "";
              if (!fid) continue;
              const existingRaw =
                values?.[fid] ??
                values?.[fid.toLowerCase()] ??
                (isUniqueSchemaLabel(rawField.label) ? values?.[rawField.label] : undefined) ??
                "";
              onChange(fid, rawField.label, removeSectionInstance(existingRaw, removeIdx, instanceCount));
            }
          };

          return (
            <View key={section.id || section.key || `section-${sIdx}`} style={{ gap: 16 }}>
              {Array.from({ length: instanceCount }, (_, instIdx) => {
                const instValues = buildInstanceEvaluationValues(section, values, instIdx);
                const instEvalCtx: FormEvaluationContext = {
                  ...evaluationContext,
                  formValues: instValues,
                };
                const instCandidates = rawFields
                  .map((f) => resolveFieldForContext(f, instEvalCtx))
                  .filter((f) => resolveEffectiveFieldPolicy(f, section, instEvalCtx, "client").visible);

                const dedupedInst = new Map<string, FieldDto>();
                instCandidates.forEach((f, idx) => {
                  const fid = (f.fieldId || f.id || "").trim().toLowerCase();
                  dedupedInst.set(fid.length > 0 ? fid : `idx-${idx}`, f);
                });
                const visibleInstFields = Array.from(dedupedInst.values());

                const clonedSectionTitle = `${displaySectionTitle} #${instIdx + 1}`;

                return (
                  <View
                    key={`${section.id || section.key || sIdx}-inst-${instIdx}`}
                    style={styles.sectionCard}
                  >
                    <View style={styles.sectionHeaderRow}>
                      <View style={styles.sectionTitleRow}>
                        <View style={styles.iconCircle}>
                          <Text style={styles.iconCircleText}>
                            {instanceCount > 1 ? `${sectionDisplayNum}.${instIdx + 1}` : sectionDisplayNum}
                          </Text>
                        </View>
                        <View style={{ flex: 1 }}>
                          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
                            <Text style={styles.sectionTitle}>{clonedSectionTitle}</Text>
                            {instanceCount > minInst && sectionPolicy?.mode !== "client_readonly" ? (
                              <TouchableOpacity
                                onPress={() => handleRemoveInstance(instIdx)}
                                activeOpacity={0.75}
                                style={{
                                  paddingHorizontal: 10,
                                  paddingVertical: 5,
                                  borderRadius: 8,
                                  backgroundColor: "#FEF2F2",
                                  borderWidth: 1,
                                  borderColor: "#FECACA",
                                }}
                              >
                                <Text style={{ fontSize: 11.5, fontWeight: "700", color: "#DC2626" }}>
                                  Remove
                                </Text>
                              </TouchableOpacity>
                            ) : null}
                          </View>
                          {section.description ? (
                            <Text style={styles.sectionBadgeText}>{section.description}</Text>
                          ) : null}
                        </View>
                      </View>
                    </View>

                    <FormGrid>
                      {visibleInstFields.map((field, fIdx) =>
                        renderFieldInstance(field, fIdx, section, {
                          index: instIdx,
                          totalCount: instanceCount,
                          instanceValues: instValues,
                          instanceEvalContext: instEvalCtx,
                        })
                      )}
                    </FormGrid>
                  </View>
                );
              })}

              {instanceCount < maxInst && sectionPolicy?.mode !== "client_readonly" ? (
                <TouchableOpacity
                  onPress={handleAddInstance}
                  activeOpacity={0.8}
                  style={{
                    alignSelf: "flex-start",
                    paddingHorizontal: 16,
                    paddingVertical: 11,
                    borderRadius: 10,
                    backgroundColor: COLORS.brand.primary,
                  }}
                >
                  <Text style={{ fontSize: 13.5, fontWeight: "700", color: "#FFFFFF" }}>
                    + {addButtonLabel}
                  </Text>
                </TouchableOpacity>
              ) : null}
            </View>
          );
        }

        const candidateFields = rawFields
          .map((f) => resolveFieldForContext(f, evaluationContext))
          .filter((f) => resolveEffectiveFieldPolicy(f, section, evaluationContext, "client").visible);

        // Deduplicate strictly by FieldId so distinct admin-created fields sharing a label/type are never dropped
        const dedupedById = new Map<string, FieldDto>();
        candidateFields.forEach((f, idx) => {
          const fid = (f.fieldId || f.id || "").trim().toLowerCase();
          const mapKey = fid.length > 0 ? fid : `idx-${idx}`;
          dedupedById.set(mapKey, f);
        });
        const visibleFields = Array.from(dedupedById.values());

        if (visibleFields.length === 0) {
          // If all fields in this section are conditionally hidden for the current variant, hide the section
          if (rawFields.length > 0) {
            return null;
          }

          const sectionDisplayNum = sIdx + 1;
          const displaySectionTitle = resolveSectionTitleForContext(section, evaluationContext);
          const displaySectionDesc = section.description;

          return (
            <View key={section.id || section.key || `section-${sIdx}`} style={styles.sectionCard}>
              <View style={styles.sectionHeaderRow}>
                <View style={styles.sectionTitleRow}>
                  <View style={styles.iconCircle}>
                    <Text style={styles.iconCircleText}>{sectionDisplayNum}</Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.sectionTitle}>{displaySectionTitle}</Text>
                    {displaySectionDesc ? (
                      <Text style={styles.sectionBadgeText}>{displaySectionDesc}</Text>
                    ) : null}
                  </View>
                </View>
              </View>

              <View style={styles.emptySectionNotice}>
                <Text style={styles.emptySectionNoticeTitle}>
                  Empty Section (0 Fields Configured)
                </Text>
                <Text style={styles.emptySectionNoticeText}>
                  This section has no fields in the form template. To keep what the form builder sees synchronized, this section is displayed so administrators can either add fields to it or delete it in the Admin Form Builder.
                </Text>
              </View>
            </View>
          );
        }

        const sectionDisplayNum = sIdx + 1;
        const displaySectionTitle = resolveSectionTitleForContext(section, evaluationContext);
        const displaySectionDesc = section.description;

        return (
          <View key={section.id || section.key || `section-${sIdx}`} style={styles.sectionCard}>
            <View style={styles.sectionHeaderRow}>
              <View style={styles.sectionTitleRow}>
                <View style={styles.iconCircle}>
                  <Text style={styles.iconCircleText}>{sectionDisplayNum}</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
                    <Text style={styles.sectionTitle}>{displaySectionTitle}</Text>
                    {sectionPolicy?.mode === "client_readonly" && (
                      <View style={{ backgroundColor: "#EFF6FF", borderWidth: 1, borderColor: "#BFDBFE", borderRadius: 6, paddingHorizontal: 8, paddingVertical: 2 }}>
                        <Text style={{ fontSize: 10.5, fontWeight: "700", color: "#1D4ED8" }}>
                          FOR NTC OFFICIAL USE · EVALUATOR ONLY
                        </Text>
                      </View>
                    )}
                  </View>
                  {displaySectionDesc ? (
                    <Text style={styles.sectionBadgeText}>{displaySectionDesc}</Text>
                  ) : null}
                </View>
              </View>
            </View>

            <FormGrid>
              {visibleFields.map((field, fIdx) => renderFieldInstance(field, fIdx, section))}
            </FormGrid>
          </View>
        );
      })}
    </View>
  );
};
