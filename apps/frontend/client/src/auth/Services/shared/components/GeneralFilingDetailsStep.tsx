import React, { useEffect, useMemo } from "react";
import { View, Text, ActivityIndicator, TouchableOpacity, StyleSheet, TextInput } from "react-native";
import { COLORS, TYPOGRAPHY, Icon } from "@edge/ui";
import { NTCService } from "../../data/servicesData";
import { GeneralApplicantData } from "../hooks/useGeneralServiceWizard";
import { DynamicFormRenderer, FormDto } from "../../../../shared/components/DynamicFormRenderer";
import { Select } from "../../../../shared/components/Select";
import { FormGrid, FormCol } from "../../../../shared/components/FormGrid";
import { ApplicantInformationFormSection } from "./applicant-info/ApplicantInformationFormSection";
import { FormSignatureInput } from "../../../../shared/components/FormSignatureInput";
import { useServiceForm } from "../hooks/useServiceForm";
import { getApplicantDisplayName, isServiceVariantIndividual } from "../helpers/applicantDisplayHelper";
import {
  evaluateVisibilityCondition,
  isFieldContextVisible,
  isFieldRowVisible,
  isSectionVisibleForRole,
  resolveEffectiveFieldPolicy,
  resolveFieldForContext,
  FormEvaluationContext,
  parseOptions,
  parseValidationRulesMetadata,
} from "../../../../shared/components/dynamic-form/dynamicFormUtils";
import { synthesizeAllApplicantFieldValues } from "../helpers/applicantFieldSynthesizer";
import { initialCopyOfPermitData } from "../../permits";
import { PERMIT_DETAILS_SERVICE_OPTIONS } from "../../../../shared/components/dynamic-form/dynamicFormConstants";

interface GeneralFilingDetailsStepProps {
  service: NTCService;
  activeApplicant: GeneralApplicantData;
  updateActiveApplicant: (
    fields: Partial<GeneralApplicantData> | ((prevApp: GeneralApplicantData) => Partial<GeneralApplicantData>)
  ) => void;
  appMode?: "SINGLE" | "BULK";
  applicants?: GeneralApplicantData[];
  currentApplicantIndex?: number;
  setCurrentApplicantIndex?: (idx: number) => void;
  onRequiredFieldsChange?: (fieldIds: string[], fieldLabels?: Record<string, string>) => void;
  errors?: Record<string, string>;
  variants?: Array<{ id: string; type?: string; name?: string; description?: string; isIndividual?: boolean; [key: string]: unknown }>;
  variantElements?: Array<{ id: string; code?: string; description?: string; [key: string]: unknown }>;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function GeneralFilingDetailsStep({
  service,
  activeApplicant,
  updateActiveApplicant,
  appMode = "SINGLE",
  applicants = [],
  currentApplicantIndex = 0,
  setCurrentApplicantIndex,
  onRequiredFieldsChange,
  errors = {},
  variants = [],
  variantElements = [],
}: GeneralFilingDetailsStepProps) {
  const { form, loading } = useServiceForm(service.id, activeApplicant.selectedVariantId);

  const isExamService =
    (service.category || "").toLowerCase().includes("exam") ||
    (service.title || "").toLowerCase().includes("exam") ||
    (service.title || "").toLowerCase().includes("admission") ||
    (service.title || "").toLowerCase().includes("operator examination");

  const sTitle = (service.title || "").toLowerCase();
  const sCat = (service.category || "").toLowerCase();
  const sCode = (service.code || "").toLowerCase();
  const isCopyOfPermit =
    Boolean(
      (sTitle.includes("copy") && sTitle.includes("permit")) ||
      (sCat.includes("permit") && sTitle.includes("copy")) ||
      sCode.includes("copy_permit") ||
      sCode.includes("copy-permit")
    );

  const effectiveForm: FormDto | null = form && form.sections && form.sections.length > 0 ? form : null;

  const { sexOptions, civilStatusOptions, suffixOptions, nationalityOptions } = useMemo(() => {
    if (!effectiveForm?.sections) {
      return {
        sexOptions: undefined,
        civilStatusOptions: undefined,
        suffixOptions: undefined,
        nationalityOptions: undefined,
      };
    }

    const matchedVariantItem = variants.find((v) => String(v.id) === String(activeApplicant.selectedVariantId));
    const effectiveVariantName =
      matchedVariantItem?.name ||
      (matchedVariantItem?.description && matchedVariantItem?.type
        ? `${matchedVariantItem.description} (${matchedVariantItem.type})`
        : matchedVariantItem?.description || matchedVariantItem?.type || activeApplicant.selectedVariantName);

    const ctx: FormEvaluationContext = {
      serviceCategory: service.category,
      serviceTitle: service.title,
      serviceName: effectiveForm.serviceName || service.title,
      serviceCode: effectiveForm.serviceCode || service.code,
      applicationType: matchedVariantItem?.type ? String(matchedVariantItem.type) : effectiveVariantName,
      variantType: matchedVariantItem?.type ? String(matchedVariantItem.type) : undefined,
      variantId: activeApplicant.selectedVariantId || effectiveForm.serviceVariantId,
      variantName: effectiveVariantName || effectiveForm.serviceVariantName,
      variantDescription: matchedVariantItem?.description || effectiveVariantName || effectiveForm.serviceVariantName,
      applicantType: activeApplicant.applicantType,
    };

    let sOpts: Array<{ label: string; value: string }> | undefined;
    let csOpts: Array<{ label: string; value: string }> | undefined;
    let sufOpts: Array<{ label: string; value: string }> | undefined;
    let natOpts: Array<{ label: string; value: string }> | undefined;

    let fallbackSOpts: Array<{ label: string; value: string }> | undefined;
    let fallbackCsOpts: Array<{ label: string; value: string }> | undefined;
    let fallbackSufOpts: Array<{ label: string; value: string }> | undefined;
    let fallbackNatOpts: Array<{ label: string; value: string }> | undefined;

    for (const sec of effectiveForm.sections) {
      for (const f of sec.fields || []) {
        const idLower = (f.fieldId || f.id || "").toLowerCase();
        const lblLower = (f.label || "").toLowerCase();
        const opts = parseOptions(f);
        if (opts.length === 0) continue;

        const isVisible = isFieldContextVisible(f, sec, ctx);
        if (idLower.includes("sex") || idLower.includes("gender") || lblLower === "sex" || lblLower === "gender") {
          fallbackSOpts = opts;
          if (isVisible) sOpts = opts;
        } else if (idLower.includes("civilstatus") || idLower.includes("civil_status") || lblLower.includes("civil status")) {
          fallbackCsOpts = opts;
          if (isVisible) csOpts = opts;
        } else if (idLower.includes("suffix") || lblLower.includes("suffix")) {
          fallbackSufOpts = opts;
          if (isVisible) sufOpts = opts;
        } else if (idLower.includes("nationality") || idLower.includes("citizenship") || lblLower.includes("nationality") || lblLower.includes("citizenship")) {
          fallbackNatOpts = opts;
          if (isVisible) natOpts = opts;
        }
      }
    }

    return {
      sexOptions: sOpts ?? fallbackSOpts,
      civilStatusOptions: csOpts ?? fallbackCsOpts,
      suffixOptions: sufOpts ?? fallbackSufOpts,
      nationalityOptions: natOpts ?? fallbackNatOpts,
    };
  }, [
    effectiveForm,
    variants,
    activeApplicant.selectedVariantId,
    activeApplicant.selectedVariantName,
    activeApplicant.applicantType,
    service.category,
    service.title,
    service.code,
  ]);

  const isBulk = appMode === "BULK";
  const showBulkCohortBanner = isBulk && applicants.length > 1;

  const schemaLabelCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const sec of effectiveForm?.sections || []) {
      for (const sf of sec.fields || []) {
        const lbl = (sf.label || "").toLowerCase().trim();
        if (lbl.length > 0) {
          counts.set(lbl, (counts.get(lbl) ?? 0) + 1);
        }
      }
    }
    return counts;
  }, [effectiveForm]);

  // Build key-value map for dynamic service fields from activeApplicant.formFieldValues and synthesized applicant properties
  const dynamicValuesRecord = useMemo(() => {
    const isLabelUnique = (lbl: string | undefined): boolean => {
      const norm = (lbl || "").toLowerCase().trim();
      if (norm.length === 0) return false;
      const count = schemaLabelCounts.get(norm);
      return count === undefined || count === 1;
    };

    const record: Record<string, string> = {};
    if (activeApplicant.formFieldValues && Array.isArray(activeApplicant.formFieldValues)) {
      activeApplicant.formFieldValues.forEach((fv) => {
        if (fv.fieldId && fv.value !== undefined && fv.value !== null) {
          record[fv.fieldId] = fv.value;
          record[fv.fieldId.toLowerCase().trim()] = fv.value;
        }
        if (fv.fieldLabel && fv.value !== undefined && fv.value !== null && isLabelUnique(fv.fieldLabel)) {
          const lblKey = fv.fieldLabel;
          const lblLower = fv.fieldLabel.toLowerCase().trim();
          // Never let a cleared/empty hidden branch field wipe out another field's non-empty value under the same label
          if (fv.value.trim().length > 0 || !record[lblKey]) {
            record[lblKey] = fv.value;
          }
          if (fv.value.trim().length > 0 || !record[lblLower]) {
            record[lblLower] = fv.value;
          }
        }
      });
    }

    const synthesized = synthesizeAllApplicantFieldValues(activeApplicant, effectiveForm);
    synthesized.forEach((fv) => {
      if (fv.fieldId && fv.value && !record[fv.fieldId]) {
        record[fv.fieldId] = fv.value;
        record[fv.fieldId.toLowerCase().trim()] = fv.value;
      }
      if (fv.fieldLabel && fv.value && isLabelUnique(fv.fieldLabel) && !record[fv.fieldLabel]) {
        record[fv.fieldLabel] = fv.value;
        record[fv.fieldLabel.toLowerCase().trim()] = fv.value;
      }
    });

    const schemaFields = (effectiveForm?.sections || []).flatMap((s) => s.fields || []);
    // Mirror field values under each schema field's deterministic fieldKey so fieldKey-based rules resolve cleanly
    for (const sf of schemaFields) {
      if (typeof sf.fieldKey !== "string" || sf.fieldKey.trim().length === 0) continue;
      const fKey = sf.fieldKey.trim();
      const fid = (sf.fieldId || sf.id || "").trim();
      const valById = fid ? record[fid] ?? record[fid.toLowerCase()] : undefined;
      const lblLower = (sf.label || "").toLowerCase().trim();
      const allowLblFallback = lblLower.length > 0 && schemaLabelCounts.get(lblLower) === 1;
      const val =
        valById !== undefined
          ? valById
          : allowLblFallback && sf.label
          ? record[sf.label] ?? record[lblLower]
          : undefined;
      if (val !== undefined) {
        record[fKey] = val;
        record[fKey.toLowerCase()] = val;
      }
    }
    const hasSchemaField = (guid: string, keywords: string[]) =>
      schemaFields.some((f) => {
        const fid = (f.fieldId || f.id || "").toLowerCase().trim();
        const lbl = (f.label || "").toLowerCase().trim();
        return fid === guid || keywords.some((kw) => fid.includes(kw) || lbl.includes(kw));
      });

    const schoolVal = activeApplicant.schoolName || activeApplicant.schoolAttended;
    if (
      schoolVal &&
      hasSchemaField("fd000000-0000-0000-0000-000000000061", ["school", "university"]) &&
      !record["fd000000-0000-0000-0000-000000000061"] &&
      !record["schoolName"]
    ) {
      record["fd000000-0000-0000-0000-000000000061"] = schoolVal;
      record["schoolName"] = schoolVal;
      record["School / University Attended"] = schoolVal;
    }
    const courseVal = activeApplicant.courseDegree || activeApplicant.courseTaken;
    if (
      courseVal &&
      hasSchemaField("fd000000-0000-0000-0000-000000000062", ["course", "degree"]) &&
      !record["fd000000-0000-0000-0000-000000000062"] &&
      !record["courseDegree"]
    ) {
      record["fd000000-0000-0000-0000-000000000062"] = courseVal;
      record["courseDegree"] = courseVal;
      record["Course / Degree Program"] = courseVal;
    }
    if (
      activeApplicant.yearGraduated &&
      hasSchemaField("fd000000-0000-0000-0000-000000000063", ["year graduated", "yeargraduated"]) &&
      !record["fd000000-0000-0000-0000-000000000063"] &&
      !record["yearGraduated"]
    ) {
      record["fd000000-0000-0000-0000-000000000063"] = activeApplicant.yearGraduated;
      record["yearGraduated"] = activeApplicant.yearGraduated;
      record["Year Graduated"] = activeApplicant.yearGraduated;
    }

    return record;
  }, [activeApplicant, effectiveForm, schemaLabelCounts]);

  useEffect(() => {
    if (!effectiveForm || !effectiveForm.sections || effectiveForm.sections.length === 0) {
      onRequiredFieldsChange?.([], {});
      return;
    }

    const matchedVariantItem = variants.find((v) => String(v.id) === String(activeApplicant.selectedVariantId));
    const matchedSecondaryVariantItem = activeApplicant.secondaryServiceVariantId
      ? variants.find((v) => String(v.id) === String(activeApplicant.secondaryServiceVariantId))
      : undefined;
    const matchedElementItem = variantElements.find((e) => String(e.id) === String(activeApplicant.selectedElementId));

    const effectiveVariantName =
      matchedVariantItem?.name ||
      (matchedVariantItem?.description && matchedVariantItem?.type
        ? `${matchedVariantItem.description} (${matchedVariantItem.type})`
        : matchedVariantItem?.description || matchedVariantItem?.type);

    const effectiveSecondaryVariantName =
      matchedSecondaryVariantItem?.name ||
      (matchedSecondaryVariantItem?.description && matchedSecondaryVariantItem?.type
        ? `${matchedSecondaryVariantItem.description} (${matchedSecondaryVariantItem.type})`
        : matchedSecondaryVariantItem?.description || matchedSecondaryVariantItem?.type || activeApplicant.secondaryServiceVariantName);

    const evaluationContext: FormEvaluationContext = {
      serviceCategory: service.category,
      serviceTitle: service.title,
      serviceName: effectiveForm.serviceName || service.title,
      serviceCode: effectiveForm.serviceCode || service.code,
      applicationType: matchedVariantItem?.type ? String(matchedVariantItem.type) : effectiveVariantName,
      variantType: matchedVariantItem?.type ? String(matchedVariantItem.type) : undefined,
      variantId: activeApplicant.selectedVariantId,
      variantName: effectiveVariantName,
      variantDescription: matchedVariantItem?.description || effectiveVariantName,
      secondaryVariantId: activeApplicant.secondaryServiceVariantId,
      secondaryVariantType: matchedSecondaryVariantItem?.type
        ? String(matchedSecondaryVariantItem.type)
        : activeApplicant.includeModification
          ? "Modification"
          : undefined,
      secondaryVariantName: effectiveSecondaryVariantName,
      secondaryVariantDescription: matchedSecondaryVariantItem?.description || effectiveSecondaryVariantName,
      includeModification: Boolean(activeApplicant.includeModification),
      includeDuplicate: Boolean(activeApplicant.includeDuplicate),
      elementCodes: matchedElementItem?.code
        ? [matchedElementItem.code]
        : variantElements
            .map((e) => (typeof e.code === "string" ? e.code : undefined))
            .filter((c): c is string => Boolean(c)),
      elementNames: matchedElementItem?.description
        ? [matchedElementItem.description]
        : variantElements
            .map((e) => (typeof e.description === "string" ? e.description : undefined))
            .filter((d): d is string => Boolean(d)),
      applicantType: activeApplicant.applicantType,
      formValues: dynamicValuesRecord,
    };

    const requiredFieldIds: string[] = [];
    const fieldLabels: Record<string, string> = {};
    const autoSyncedEntries: Array<{ fieldId: string; fieldLabel: string; value: string }> = [];

    effectiveForm.sections.forEach((sec) => {
      if (!sec) return;
      const k = (sec.key || sec.id || "").trim().toLowerCase();
      const t = (sec.title || "").trim().toLowerCase();

      // Personal Information is kept separately in ApplicantInformationFormSection.
      const isPersonalInfoSec =
        k === "applicant" ||
        k === "applicantperson" ||
        k === "applicantparticulars" ||
        k === "applicantaddress" ||
        k === "applicantcontact" ||
        k === "applicant_information" ||
        t === "applicant particulars" ||
        t === "applicant details" ||
        t === "applicant information";

      if (isPersonalInfoSec) {
        return;
      }

      if (!evaluateVisibilityCondition(sec.visibilityCondition, evaluationContext)) {
        return;
      }

      const isSectionVisibleToClient = isSectionVisibleForRole(sec, evaluationContext, "client");

      (sec.fields || []).forEach((rawField) => {
        if (!rawField) return;
        const field = resolveFieldForContext(rawField, evaluationContext);
        const rawTargetId = field.fieldId || field.id;
        if (rawTargetId && field.label) {
          fieldLabels[rawTargetId] = field.label;
          fieldLabels[rawTargetId.toLowerCase().trim()] = field.label;
        }
        if (field.id && field.label) {
          fieldLabels[field.id] = field.label;
          fieldLabels[field.id.toLowerCase().trim()] = field.label;
        }
        if (field.fieldId && field.label) {
          fieldLabels[field.fieldId] = field.label;
          fieldLabels[field.fieldId.toLowerCase().trim()] = field.label;
        }

        const effectivePolicy = resolveEffectiveFieldPolicy(field, sec, evaluationContext, "client");
        const fieldMeta = parseValidationRulesMetadata(field);
        const schemaDefaultVal = fieldMeta.defaultValue?.trim() || "";

        if (rawTargetId && field.label) {
          const idLower = rawTargetId.toLowerCase().trim();
          const lblLower = field.label.toLowerCase().trim();
          const isUniqueLbl = lblLower.length > 0 && schemaLabelCounts.get(lblLower) === 1;
          const fKey = typeof field.fieldKey === "string" ? field.fieldKey.trim() : "";
          const existingVal =
            dynamicValuesRecord[rawTargetId] ||
            dynamicValuesRecord[idLower] ||
            (fKey.length > 0 ? dynamicValuesRecord[fKey] || dynamicValuesRecord[fKey.toLowerCase()] : undefined) ||
            (isUniqueLbl ? dynamicValuesRecord[field.label] || dynamicValuesRecord[lblLower] : undefined);

          if (existingVal && existingVal.trim().length > 0 && isSectionVisibleToClient && effectivePolicy.visible && !effectivePolicy.disabled) {
            autoSyncedEntries.push({
              fieldId: rawTargetId,
              fieldLabel: field.label,
              value: existingVal.trim(),
            });
          } else if ((!existingVal || existingVal.trim().length === 0) && schemaDefaultVal.length > 0) {
            // Seed configured Standard Value (for client_editable, client_readonly, and evaluator_only fields)
            if (evaluateVisibilityCondition(field.visibilityCondition, evaluationContext)) {
              autoSyncedEntries.push({
                fieldId: rawTargetId,
                fieldLabel: field.label,
                value: schemaDefaultVal,
              });
            }
          }
        }

        if (!isSectionVisibleToClient || !effectivePolicy.visible) {
          return;
        }

        if (!effectivePolicy.required) return;

        if (rawTargetId) {
          requiredFieldIds.push(rawTargetId);
        }
      });
    });

    onRequiredFieldsChange?.(requiredFieldIds, fieldLabels);

    if (autoSyncedEntries.length > 0) {
      const currentArr = activeApplicant.formFieldValues || [];
      const missingEntries = autoSyncedEntries.filter(
        (entry) =>
          !currentArr.some(
            (existing) =>
              (existing.fieldId || "").toLowerCase().trim() === entry.fieldId.toLowerCase().trim() &&
              (existing.value || "").trim() === entry.value
          )
      );
      if (missingEntries.length > 0) {
        updateActiveApplicant((prevApp) => {
          const prevArr = prevApp.formFieldValues || [];
          const nextArr = [...prevArr];
          for (const entry of autoSyncedEntries) {
            const entryIdLower = entry.fieldId.toLowerCase().trim();
            const entryIsUuid = UUID_REGEX.test(entryIdLower);
            const entryLblLower = entry.fieldLabel.toLowerCase().trim();
            const entryHasUniqueLbl = entryLblLower.length > 0 && schemaLabelCounts.get(entryLblLower) === 1;
            const idx = nextArr.findIndex((item) => {
              const itemIdLower = (item.fieldId || "").toLowerCase().trim();
              if (itemIdLower === entryIdLower) return true;
              if (entryIsUuid && UUID_REGEX.test(itemIdLower)) return false;
              if (!entryHasUniqueLbl) return false;
              return (item.fieldLabel || "").toLowerCase().trim() === entryLblLower;
            });
            if (idx === -1) {
              nextArr.push(entry);
            } else if (!nextArr[idx].value || nextArr[idx].value.trim() === "") {
              nextArr[idx] = entry;
            }
          }
          if (nextArr.length === prevArr.length && nextArr.every((v, i) => v === prevArr[i])) {
            return {};
          }
          return { formFieldValues: nextArr };
        });
      }
    }
  }, [
    effectiveForm,
    activeApplicant.selectedVariantId,
    activeApplicant.secondaryServiceVariantId,
    activeApplicant.secondaryServiceVariantName,
    activeApplicant.includeModification,
    activeApplicant.includeDuplicate,
    activeApplicant.selectedElementId,
    activeApplicant.applicantType,
    onRequiredFieldsChange,
    variants,
    variantElements,
    dynamicValuesRecord,
  ]);

  const handleDynamicFieldChange = (fieldId: string, fieldLabel: string, value: string) => {
    updateActiveApplicant((prevApp) => {
      const currentArr = prevApp.formFieldValues || [];
      const fIdLower = fieldId.toLowerCase().trim();
      const lblLower = fieldLabel.toLowerCase().trim();
      const labelCountInSchema = lblLower.length > 0 ? schemaLabelCounts.get(lblLower) : undefined;
      const allowLabelMatch = labelCountInSchema === undefined || labelCountInSchema === 1;

      const isMatchingField = (item: { fieldId: string; fieldLabel: string }) => {
        const itemFId = (item.fieldId || '').toLowerCase().trim();
        const itemLbl = (item.fieldLabel || '').toLowerCase().trim();
        if (itemFId === fIdLower) return true;

        // Distinct Form Builder fields (both having UUID fieldIds) OR fields sharing a duplicate label
        // must NEVER overwrite each other solely because they share the same label.
        const bothAreDistinctUuids = UUID_REGEX.test(itemFId) && UUID_REGEX.test(fIdLower);
        if (!bothAreDistinctUuids && allowLabelMatch && lblLower.length > 0 && itemLbl === lblLower) return true;

        const isPermitServiceAlias =
          (fIdLower.includes('detailsservice') || fIdLower.includes('details_service') || fIdLower === 'fd000000-0000-0000-0000-000000000244') &&
          (itemFId.includes('detailsservice') || itemFId.includes('details_service') || itemFId === 'fd000000-0000-0000-0000-000000000244' || itemLbl.includes('detailsservice'));
        if (isPermitServiceAlias) return true;

        const isPermitTypeAlias =
          (fIdLower.includes('targetpermittype') || fIdLower.includes('target_permit_type') || fIdLower === 'fd000000-0000-0000-0000-000000000245') &&
          (itemFId.includes('targetpermittype') || itemFId.includes('target_permit_type') || itemFId === 'fd000000-0000-0000-0000-000000000245' || itemLbl === 'type');
        if (isPermitTypeAlias) return true;

        const isCopiesAlias =
          (fIdLower.includes('copies') || fIdLower === 'fd000000-0000-0000-0000-000000000243') &&
          (itemFId.includes('copies') || itemFId === 'fd000000-0000-0000-0000-000000000243' || itemLbl.includes('copies'));
        if (isCopiesAlias) return true;

        const isPermitNoAlias =
          (fIdLower.includes('permitno') || fIdLower.includes('permit_no') || fIdLower === 'fd000000-0000-0000-0000-000000000246') &&
          (itemFId.includes('permitno') || itemFId.includes('permit_no') || itemFId === 'fd000000-0000-0000-0000-000000000246' || itemLbl.includes('permit no'));
        if (isPermitNoAlias) return true;

        return false;
      };

      const filtered = currentArr.filter((item) => !isMatchingField(item));
      const nextArr = [...filtered, { fieldId, fieldLabel, value }];

      const isCopyOfPermitService = isCopyOfPermit;

      let nextCopyOfPermit = prevApp.copyOfPermitData;
      if (isCopyOfPermitService) {
        nextCopyOfPermit = {
          ...(prevApp.copyOfPermitData || initialCopyOfPermitData(prevApp.id)),
        };
        const fIdLower = fieldId.toLowerCase();
        const lblLower = fieldLabel.toLowerCase();
        if (fIdLower.includes("detailsservice") || fIdLower.includes("details_service") || lblLower.includes("detailsservice")) {
          nextCopyOfPermit.detailsService = value;
        } else if (fIdLower.includes("targetpermittype") || fIdLower.includes("target_permit_type") || lblLower === "type") {
          nextCopyOfPermit.targetPermitType = value;
        } else if (fIdLower.includes("permitno") || fIdLower.includes("permit_no") || lblLower.includes("permit no")) {
          nextCopyOfPermit.permitNo = value;
        } else if (fIdLower.includes("copies") || lblLower.includes("copies")) {
          nextCopyOfPermit.numberOfCopies = value;
        } else if (fIdLower.includes("circumstances") || lblLower.includes("circumstances")) {
          nextCopyOfPermit.circumstances = value;
        }
      }

      const educationalUpdates: Partial<GeneralApplicantData> = {};
      if (fIdLower.includes("0061") || lblLower.includes("school") || lblLower.includes("university")) {
        educationalUpdates.schoolName = value;
      } else if (fIdLower.includes("0062") || lblLower.includes("course") || lblLower.includes("degree")) {
        educationalUpdates.courseDegree = value;
      } else if (fIdLower.includes("0063") || (lblLower.includes("year") && lblLower.includes("grad"))) {
        educationalUpdates.yearGraduated = value;
      }

      return {
        formFieldValues: nextArr,
        ...(nextCopyOfPermit ? { copyOfPermitData: nextCopyOfPermit } : {}),
        ...educationalUpdates,
      };
    });
  };

  // Auto-set and lock "Action Requested" for NTC 1-24 Blocking / Unblocking service requests
  useEffect(() => {
    if (!activeApplicant.selectedVariantId) return;
    const matchedVariantItem = variants.find((v) => String(v.id) === String(activeApplicant.selectedVariantId));
    const desc = (matchedVariantItem?.description || matchedVariantItem?.name || matchedVariantItem?.type || activeApplicant.selectedVariantName || "").toLowerCase();
    const varId = String(activeApplicant.selectedVariantId).toLowerCase();
    const isUnblocking = desc.includes("unblock") || varId.includes("402");
    const isBlocking = (desc.includes("block") || varId.includes("401")) && !isUnblocking;

    if (isBlocking || isUnblocking) {
      const targetVal = isUnblocking ? "UNBLOCK GSM Handset" : "BLOCK GSM Handset";
      let schemaFieldId: string | null = null;
      if (form?.sections) {
        for (const s of form.sections) {
          const fld = s.fields?.find(
            (f) =>
              (f.label || "").toLowerCase().includes("action requested") ||
              (f.fieldId || f.id) === "action_requested" ||
              (f.fieldId || f.id) === "fd000000-0000-0000-0000-000000000307"
          );
          if (fld) {
            schemaFieldId = fld.fieldId || fld.id || "fd000000-0000-0000-0000-000000000307";
            break;
          }
        }
      }
      if (!schemaFieldId) return;

      const currentValByGuid = dynamicValuesRecord[schemaFieldId];
      if (currentValByGuid !== targetVal) {
        updateActiveApplicant((prevApp) => {
          const currentArr = prevApp.formFieldValues || [];
          const filtered = currentArr.filter(
            (item) => item.fieldId !== schemaFieldId && item.fieldId !== "action_requested" && item.fieldId !== "fd000000-0000-0000-0000-000000000307" && (item.fieldLabel || "").toLowerCase() !== "action requested"
          );
          return {
            formFieldValues: [
              ...filtered,
              { fieldId: schemaFieldId, fieldLabel: "Action Requested", value: targetVal },
            ],
          };
        });
      }
    }
  }, [activeApplicant.selectedVariantId, activeApplicant.selectedVariantName, variants, form, dynamicValuesRecord, updateActiveApplicant]);

  const isIndividualApp = isServiceVariantIndividual(
    service,
    variants,
    activeApplicant.selectedVariantId,
    activeApplicant.selectedVariantName
  );
  const allowCompany = !isIndividualApp && !isExamService;
  const allowIndividual = isIndividualApp || isExamService;

  // Enforce applicantType based on the service variant / application type:
  // If the variant is for an Individual (or Exam), applicantType MUST be "individual" so the form asks for First Name, Middle Name, Last Name, etc.
  // If the variant is for a Company, applicantType MUST be "company".
  useEffect(() => {
    if (allowIndividual && !allowCompany) {
      if (activeApplicant.applicantType !== "individual") {
        updateActiveApplicant({ applicantType: "individual" });
      }
    } else if (allowCompany && !allowIndividual) {
      if (activeApplicant.applicantType !== "company") {
        updateActiveApplicant({ applicantType: "company" });
      }
    }
  }, [allowIndividual, allowCompany, activeApplicant.applicantType, updateActiveApplicant]);

  const renderBulkCohortBanner = () => {
    if (!showBulkCohortBanner) return null;

    return (
      <View style={styles.bulkBanner}>
        <View style={styles.bulkHeaderRow}>
          <View style={styles.bulkTitleContainer}>
            <Icon name="users" size={18} color={COLORS.brand[700]} />
            <Text style={styles.bulkBannerTitle}>
              Bulk Roster Applicant {currentApplicantIndex + 1} of {applicants.length}
            </Text>
          </View>
          <Text style={styles.applicantBadge}>
            {getApplicantDisplayName(activeApplicant, currentApplicantIndex + 1, {
              isIndividualApplication: allowIndividual,
            })}
          </Text>
        </View>

        {setCurrentApplicantIndex && (
          <View style={styles.carouselRow}>
            {applicants.map((app, idx) => {
              const isSelected = idx === currentApplicantIndex;
              const displayName = getApplicantDisplayName(app, idx + 1, {
                isIndividualApplication: allowIndividual,
              });
              return (
                <TouchableOpacity
                  key={`applicant-tab-${app.id || idx}`}
                  style={[styles.carouselTab, isSelected && styles.carouselTabSelected]}
                  onPress={() => setCurrentApplicantIndex(idx)}
                  activeOpacity={0.7}
                >
                  <Text style={[styles.carouselTabText, isSelected && styles.carouselTabTextSelected]}>
                    #{idx + 1} {displayName}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        )}
      </View>
    );
  };

  // Check whether the Form Builder schema already renders visible Modification Reason or Circumstances fields
  // so we never duplicate Form Builder fields and only render a fallback when the form lacks them.
  const { schemaHasVisibleModReason, schemaHasVisibleCircumstances } = useMemo(() => {
    if (!effectiveForm?.sections) {
      return { schemaHasVisibleModReason: false, schemaHasVisibleCircumstances: false };
    }
    const matchedVariantItem = variants.find((v) => String(v.id) === String(activeApplicant.selectedVariantId));
    const matchedSecondaryVariantItem = activeApplicant.secondaryServiceVariantId
      ? variants.find((v) => String(v.id) === String(activeApplicant.secondaryServiceVariantId))
      : undefined;
    const effectiveVariantName =
      matchedVariantItem?.name ||
      (matchedVariantItem?.description && matchedVariantItem?.type
        ? `${matchedVariantItem.description} (${matchedVariantItem.type})`
        : matchedVariantItem?.description || matchedVariantItem?.type);
    const effectiveSecondaryName =
      matchedSecondaryVariantItem?.name ||
      matchedSecondaryVariantItem?.description ||
      matchedSecondaryVariantItem?.type ||
      activeApplicant.secondaryServiceVariantName;
    const ctx: FormEvaluationContext = {
      serviceCategory: service.category,
      serviceTitle: service.title,
      serviceName: effectiveForm.serviceName || service.title,
      serviceCode: effectiveForm.serviceCode || service.code,
      applicationType: matchedVariantItem?.type ? String(matchedVariantItem.type) : effectiveVariantName,
      variantType: matchedVariantItem?.type ? String(matchedVariantItem.type) : undefined,
      variantId: activeApplicant.selectedVariantId,
      variantName: effectiveVariantName,
      variantDescription: matchedVariantItem?.description || effectiveVariantName,
      secondaryVariantId: activeApplicant.secondaryServiceVariantId,
      secondaryVariantType: matchedSecondaryVariantItem?.type
        ? String(matchedSecondaryVariantItem.type)
        : activeApplicant.includeModification
          ? "Modification"
          : undefined,
      secondaryVariantName: effectiveSecondaryName,
      secondaryVariantDescription: matchedSecondaryVariantItem?.description || effectiveSecondaryName,
      includeModification: Boolean(activeApplicant.includeModification),
      includeDuplicate: Boolean(activeApplicant.includeDuplicate),
      applicantType: activeApplicant.applicantType,
      formValues: dynamicValuesRecord,
    };

    let hasMod = false;
    let hasCirc = false;
    for (const sec of effectiveForm.sections) {
      if (!isSectionVisibleForRole(sec, ctx, "client") || !evaluateVisibilityCondition(sec.visibilityCondition, ctx)) {
        continue;
      }
      for (const rawField of sec.fields || []) {
        const policy = resolveEffectiveFieldPolicy(rawField, sec, ctx, "client");
        if (!policy.visible) continue;
        const fid = (rawField.fieldId || rawField.id || "").toLowerCase();
        const lbl = (rawField.label || "").toLowerCase();
        if (fid.includes("modification") || lbl.includes("modification due") || lbl.includes("reason for modification") || lbl.includes("modification reason")) {
          hasMod = true;
        }
        if (fid.includes("circumstance") || lbl.includes("circumstances")) {
          hasCirc = true;
        }
      }
    }
    return { schemaHasVisibleModReason: hasMod, schemaHasVisibleCircumstances: hasCirc };
  }, [
    effectiveForm,
    variants,
    activeApplicant.selectedVariantId,
    activeApplicant.secondaryServiceVariantId,
    activeApplicant.secondaryServiceVariantName,
    activeApplicant.includeModification,
    activeApplicant.includeDuplicate,
    activeApplicant.applicantType,
    service.category,
    service.title,
    service.code,
    dynamicValuesRecord,
  ]);

  const showFallbackModReason =
    Boolean(activeApplicant.includeModification && activeApplicant.secondaryServiceVariantId) &&
    !schemaHasVisibleModReason;
  const showFallbackCircumstances =
    Boolean(activeApplicant.includeDuplicate) && !schemaHasVisibleCircumstances;

  return (
    <View style={styles.container}>
      {renderBulkCohortBanner()}

      {/* 0. Per-Applicant Exam Type & Element Selector (Bulk Exam Exemption: Row 44 & Row 52) */}
      {isBulk && isExamService && variants.length > 0 && (
        <View style={styles.signatureCard}>
          <View style={styles.signatureHeaderRow}>
            <View style={styles.iconCircle}>
              <Icon name="award" size={14} color={COLORS.brand[700]} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.signatureHeading}>
                Exam Type &amp; Element — Applicant #{currentApplicantIndex + 1}
              </Text>
              <Text style={styles.signatureSubtext}>
                Each applicant in a bulk exam filing can take a different exam type and element.
              </Text>
            </View>
          </View>
          <FormGrid>
            <FormCol span={variantElements.length > 0 ? 6 : 12}>
              <Select
                label="Exam Type / Category"
                required
                placeholder="Select exam type..."
                options={variants.map((v) => {
                  const desc = typeof v.description === "string" ? v.description.trim() : "";
                  const name = typeof v.name === "string" ? v.name.trim() : "";
                  const type = typeof v.type === "string" ? v.type.trim() : "";
                  const label =
                    name.length > 0
                      ? name
                      : desc.length > 0 && type.length > 0 && type.toUpperCase() !== "NA"
                        ? `${desc} (${type})`
                        : desc || type || String(v.id);
                  return { label, value: String(v.id) };
                })}
                value={activeApplicant.selectedVariantId ? String(activeApplicant.selectedVariantId) : ""}
                onValueChange={(nextVariantId) => {
                  const matchedVar = variants.find((v) => String(v.id) === nextVariantId);
                  const desc = typeof matchedVar?.description === "string" ? matchedVar.description.trim() : "";
                  const name = typeof matchedVar?.name === "string" ? matchedVar.name.trim() : "";
                  const type = typeof matchedVar?.type === "string" ? matchedVar.type.trim() : "";
                  const nextName =
                    name.length > 0
                      ? name
                      : desc.length > 0 && type.length > 0 && type.toUpperCase() !== "NA"
                        ? `${desc} (${type})`
                        : desc || type || "";
                  updateActiveApplicant({
                    selectedVariantId: nextVariantId,
                    selectedVariantName: nextName,
                    selectedElementId: undefined,
                  });
                }}
              />
            </FormCol>
            {variantElements.length > 0 && (
              <FormCol span={6}>
                <Select
                  label="Exam Element"
                  required
                  placeholder="Select exam element..."
                  options={variantElements.map((el) => {
                    const code = typeof el.code === "string" ? el.code.trim() : "";
                    const desc = typeof el.description === "string" ? el.description.trim() : "";
                    const label =
                      code.length > 0 && desc.length > 0
                        ? `${code} — ${desc}`
                        : code || desc || String(el.id);
                    return { label, value: String(el.id) };
                  })}
                  value={activeApplicant.selectedElementId ? String(activeApplicant.selectedElementId) : ""}
                  onValueChange={(nextElementId) => {
                    updateActiveApplicant({ selectedElementId: nextElementId });
                    handleDynamicFieldChange(
                      "fd000000-0000-0000-0000-000000000060",
                      "Selected Exam Elements",
                      nextElementId
                    );
                  }}
                />
              </FormCol>
            )}
          </FormGrid>
        </View>
      )}

      {/* 1. Standardized Applicant Details Section */}
      <ApplicantInformationFormSection
        applicant={activeApplicant}
        onChange={(partial) => updateActiveApplicant(partial)}
        allowCompany={allowCompany}
        allowIndividual={allowIndividual}
        isExamService={isExamService}
        includeSignature={false}
        isBulk={isBulk}
        appMode={appMode}
        errors={errors}
        title={isBulk ? `Applicant #${currentApplicantIndex + 1} Information` : "Applicant Details"}
        sexOptions={sexOptions}
        civilStatusOptions={civilStatusOptions}
        suffixOptions={suffixOptions}
        nationalityOptions={nationalityOptions}
      />

      {/* 2. Dynamic Service Specifications Section (100% Schema-Driven from Form Builder) */}
      {loading ? (
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="small" color={COLORS.brand[700]} />
          <Text style={styles.loadingText}>Loading dynamic service specifications...</Text>
        </View>
      ) : effectiveForm && effectiveForm.sections && effectiveForm.sections.length > 0 ? (
        <DynamicFormRenderer
          key={`dynamic-form-${activeApplicant.id || currentApplicantIndex}`}
          form={effectiveForm}
          values={dynamicValuesRecord}
          onChange={handleDynamicFieldChange}
          applicantName={getApplicantDisplayName(activeApplicant, undefined, {
            isIndividualApplication: allowIndividual,
          })}
          applicantType={allowIndividual ? "individual" : activeApplicant.applicantType}
          serviceCategory={service.category}
          serviceTitle={service.title}
          selectedVariantId={activeApplicant.selectedVariantId}
          secondaryVariantId={activeApplicant.secondaryServiceVariantId}
          includeModification={Boolean(activeApplicant.includeModification)}
          includeDuplicate={Boolean(activeApplicant.includeDuplicate)}
          selectedElementId={activeApplicant.selectedElementId}
          variants={variants}
          variantElements={variantElements}
          errors={errors}
          appMode={appMode}
          isBulk={isBulk}
        />
      ) : null}

      {/* 2b. Combined Application Fallback Particulars (only rendered if not already defined by the Form Builder schema) */}
      {(showFallbackModReason || showFallbackCircumstances) && (
        <View style={styles.signatureCard}>
          <View style={styles.signatureHeaderRow}>
            <View style={styles.iconCircle}>
              <Icon name="layers" size={14} color={COLORS.brand[700]} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.signatureHeading}>Combined Application Particulars</Text>
              <Text style={styles.signatureSubtext}>
                Provide additional particulars for your combined request(s) so they appear accurately on your official NTC application form(s).
              </Text>
            </View>
          </View>

          {showFallbackModReason && (
            <View style={{ gap: 6 }}>
              <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 13, fontWeight: "600", color: COLORS.neutral[800] }}>
                Modification Reason / Particulars
              </Text>
              <TextInput
                value={
                  activeApplicant.combinationModificationReason ||
                  dynamicValuesRecord["fd000000-0000-0000-0000-000000000204"] ||
                  dynamicValuesRecord["modificationdueto"] ||
                  dynamicValuesRecord["modificationreason"] ||
                  ""
                }
                onChangeText={(text) => {
                  updateActiveApplicant({ combinationModificationReason: text });
                  handleDynamicFieldChange(
                    "fd000000-0000-0000-0000-000000000204",
                    "Modification Due To",
                    text
                  );
                }}
                placeholder="e.g., Change of address, update of radio equipment/serial number, or change of name"
                placeholderTextColor={COLORS.neutral[400]}
                multiline
                numberOfLines={2}
                style={{
                  borderWidth: 1,
                  borderColor: COLORS.neutral[300],
                  borderRadius: 8,
                  paddingHorizontal: 12,
                  paddingVertical: 10,
                  fontFamily: TYPOGRAPHY.fonts.primary,
                  fontSize: 13,
                  color: COLORS.neutral[900],
                  backgroundColor: COLORS.neutral.white,
                  minHeight: 64,
                  textAlignVertical: "top",
                }}
              />
            </View>
          )}

          {showFallbackCircumstances && (
            <View style={{ gap: 6 }}>
              <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 13, fontWeight: "600", color: COLORS.neutral[800] }}>
                Circumstances of Loss or Mutilation (for Affidavit of Loss &amp; Companion NTC 1-21)
              </Text>
              <TextInput
                value={
                  activeApplicant.combinationCircumstancesOfLoss ||
                  dynamicValuesRecord["fd000000-0000-0000-0000-000000000037"] ||
                  dynamicValuesRecord["circumstancesofloss"] ||
                  dynamicValuesRecord["circumstances"] ||
                  ""
                }
                onChangeText={(text) => {
                  updateActiveApplicant({ combinationCircumstancesOfLoss: text });
                  handleDynamicFieldChange(
                    "fd000000-0000-0000-0000-000000000037",
                    "Circumstances of Loss or Mutilation",
                    text
                  );
                }}
                placeholder="Briefly explain how the previous certificate/license/permit was lost, damaged, or mutilated"
                placeholderTextColor={COLORS.neutral[400]}
                multiline
                numberOfLines={2}
                style={{
                  borderWidth: 1,
                  borderColor: COLORS.neutral[300],
                  borderRadius: 8,
                  paddingHorizontal: 12,
                  paddingVertical: 10,
                  fontFamily: TYPOGRAPHY.fonts.primary,
                  fontSize: 13,
                  color: COLORS.neutral[900],
                  backgroundColor: COLORS.neutral.white,
                  minHeight: 64,
                  textAlignVertical: "top",
                }}
              />
            </View>
          )}
        </View>
      )}

      {/* 3. Acknowledgement & Digital Signature (Standardized at the end of the form) */}
      <View style={styles.signatureCard}>
        <View style={styles.signatureHeaderRow}>
          <View style={styles.iconCircle}>
            <Text style={styles.iconCircleText}>✓</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.signatureHeading}>Acknowledgement & Digital Signature</Text>
            <Text style={styles.signatureSubtext}>
              Please affix or upload your digital signature below. By signing, you certify that all information submitted in this application is true, correct, and complete.
            </Text>
          </View>
        </View>
        <FormSignatureInput
          key={`signature-${activeApplicant.id || currentApplicantIndex}-${isBulk ? "bulk" : "single"}`}
          label="Applicant / Authorized Representative Signature"
          isRequired={true}
          value={activeApplicant.signatureUrl || ""}
          onChange={(sigUrl) => updateActiveApplicant({ signatureUrl: sigUrl })}
          applicantName={getApplicantDisplayName(activeApplicant, undefined, {
            isIndividualApplication: allowIndividual,
          })}
          isBulk={isBulk}
          appMode={appMode}
          error={errors["signatureUrl"] || errors["signature"]}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: 16,
  },
  bulkBanner: {
    backgroundColor: COLORS.brand.light,
    borderWidth: 1,
    borderColor: COLORS.neutral[200],
    borderRadius: 10,
    padding: 14,
    marginBottom: 16,
    gap: 10,
  },
  bulkHeaderRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 8,
  },
  bulkTitleContainer: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  bulkBannerTitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 14,
    fontWeight: "700",
    color: COLORS.brand[900],
  },
  applicantBadge: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    fontWeight: "600",
    color: COLORS.brand[900],
    backgroundColor: COLORS.neutral[100],
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  carouselRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  carouselTab: {
    paddingVertical: 5,
    paddingHorizontal: 10,
    borderRadius: 6,
    backgroundColor: COLORS.neutral.white,
    borderWidth: 1,
    borderColor: COLORS.neutral[200],
  },
  carouselTabSelected: {
    backgroundColor: COLORS.brand[700],
    borderColor: COLORS.brand[800],
  },
  carouselTabText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    fontWeight: "500",
    color: COLORS.neutral[700],
  },
  carouselTabTextSelected: {
    fontWeight: "700",
    color: COLORS.neutral.white,
  },
  loadingContainer: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    padding: 24,
  },
  signatureCard: {
    backgroundColor: COLORS.neutral.white,
    borderRadius: 12,
    padding: 16,
    borderWidth: 1,
    borderColor: COLORS.neutral[200],
    marginTop: 8,
    marginBottom: 20,
    shadowColor: COLORS.neutral[900],
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 3,
    elevation: 2,
    gap: 14,
  },
  signatureHeaderRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    flexWrap: "wrap",
    gap: 12,
  },
  iconCircle: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: COLORS.brand[50],
    borderWidth: 1,
    borderColor: COLORS.brand[200],
    alignItems: "center",
    justifyContent: "center",
  },
  iconCircleText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    fontWeight: "700",
    color: COLORS.brand[700],
  },
  signatureHeading: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 15,
    fontWeight: "700",
    color: COLORS.neutral[900],
  },
  signatureSubtext: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    color: COLORS.neutral[500],
    marginTop: 2,
  },
  loadingText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    color: COLORS.neutral[600],
  },
});
