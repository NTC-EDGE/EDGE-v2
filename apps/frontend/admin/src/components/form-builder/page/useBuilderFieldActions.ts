import { useCallback, useEffect, useState, MutableRefObject } from "react";
import { FormSchema, FormField, FieldType, ServiceVariantToolbarItem } from "../types";
import { createDefaultField, isFormSchema } from "../utils/fieldDefaults";
import { parseFieldCondition } from "../utils/fieldParsers";
import {
  buildUsedFieldKeySet,
  cascadeFieldKeyRename,
  deriveUniqueFieldKey,
  findSectionKeyForField,
  isValidFieldKey,
} from "../utils/fieldKeyUtils";
import { reorderFieldsWithSections, duplicateFieldWithSection } from "../utils/fieldOperations";
import {
  insertMasterFieldIntoVariant,
  insertMasterSectionIntoVariant,
} from "../utils/masterFieldUtils";
import {
  convertFieldType,
  convertSectionToRepeater,
  createRepeatableSectionBlock,
  enableRepeatableFormSection,
  unpackRepeaterToSectionFields,
} from "../utils/fieldConversions";
import {
  addFieldForOption,
  addFieldInsideBranchSection,
  addSectionForOption,
  cascadeRenameOptionDependencies,
  handleOptionDeletionCascade,
  linkExistingItemToOption,
  unlinkItemFromOption,
} from "../utils/optionBranchUtils";
import { convertBackendFormToSchema } from "../utils/schemaFromBackend";
import {
  deleteFieldWithSection,
  deleteFieldOrSectionForVariant,
  resetVariantToBaseFields,
  isExclusiveToVariant,
  applyVariantPropertyOverride,
  extractSavedFieldIds,
  getBlockingVariantsForFieldDeletion,
  getBlockingVariantsForSectionDeletion,
  findMatchingVariant,
} from "../utils/variantConditionUtils";
import { ToastMessage } from "@/components/ui/toast-notification";
import { useFormBuilderService } from "@/services/formBuilderService";
import { useFeesService } from "@/services/feesService";
import { PendingNavState } from "./useFormSaveAndNavigation";

export interface BlockedDeletionNotice {
  targetId: string;
  itemTitle: string;
  itemKind: "section" | "field";
  usedByVariantNames: string[];
}

export interface PendingMasterDelete {
  fieldId: string;
  fieldLabel: string;
  isSection: boolean;
}

export function useBuilderFieldActions(params: {
  activeForm: FormSchema | null;
  setActiveForm: React.Dispatch<React.SetStateAction<FormSchema | null>>;
  setMasterBaseForm?: React.Dispatch<React.SetStateAction<FormSchema | null>>;
  setIsLoadingWorkspace?: React.Dispatch<React.SetStateAction<boolean>>;
  selectedFieldId: string | null;
  setSelectedFieldId: React.Dispatch<React.SetStateAction<string | null>>;
  selectedVariant: string;
  setSelectedVariant: React.Dispatch<React.SetStateAction<string>>;
  selectedVariantId?: string | null;
  setSelectedVariantId?: React.Dispatch<React.SetStateAction<string | null>>;
  setIsVariantEditMode: React.Dispatch<React.SetStateAction<boolean>>;
  setIsDirty: React.Dispatch<React.SetStateAction<boolean>>;
  setToast: React.Dispatch<React.SetStateAction<ToastMessage | null>>;
  allVariantNames: string[];
  currentFormVariants?: ServiceVariantToolbarItem[];
  originalFormRef: MutableRefObject<string | null>;
  masterBaseForm?: FormSchema | null;
  backendServiceVariants?: ServiceVariantToolbarItem[];
  formService?: ReturnType<typeof useFormBuilderService>;
  mutate?: () => Promise<unknown>;
  setPendingNav?: React.Dispatch<React.SetStateAction<PendingNavState>>;
  setIsUnsavedDialogOpen?: React.Dispatch<React.SetStateAction<boolean>>;
  setBlockedDeletion?: React.Dispatch<React.SetStateAction<BlockedDeletionNotice | null>>;
  isDirty?: boolean;
  globalFieldKeyMap?: ReadonlyMap<string, string>;
}) {
  const {
    activeForm,
    setActiveForm,
    setMasterBaseForm,
    setIsLoadingWorkspace,
    selectedFieldId,
    setSelectedFieldId,
    selectedVariant,
    setSelectedVariant,
    selectedVariantId,
    setSelectedVariantId,
    setIsVariantEditMode,
    setIsDirty,
    setToast,
    allVariantNames,
    currentFormVariants = [],
    originalFormRef,
    masterBaseForm,
    backendServiceVariants,
    formService,
    mutate,
    setPendingNav,
    setIsUnsavedDialogOpen,
    setBlockedDeletion,
    isDirty,
    globalFieldKeyMap,
  } = params;

  const { useFormFieldFeeRuleLinks } = useFeesService();
  const { data: formFeeLinks = [] } = useFormFieldFeeRuleLinks(
    activeForm?.serviceId ?? null,
    activeForm?.id ?? null,
    Boolean(activeForm?.serviceId || activeForm?.id)
  );

  const isDedicatedVariantLoaded = Boolean(
    selectedVariant && selectedVariant !== "ALL" && activeForm?.serviceVariantId
  );

  const [pendingMasterDelete, setPendingMasterDelete] = useState<PendingMasterDelete | null>(null);

  useEffect(() => {
    setPendingMasterDelete(null);
  }, [activeForm?.id, selectedVariant]);

  const executeSelectVariant = useCallback(
    async (variantName: string, variantId?: string | null) => {
      setSelectedFieldId(null);

      // 1. Switching back to "All Sections & Fields" ("ALL"): load fresh Master Base Form superset
      if (!variantName || variantName === "ALL") {
        setSelectedVariant("ALL");
        setSelectedVariantId?.(null);
        setIsVariantEditMode(false);

        const baseId = masterBaseForm?.id || activeForm?.baseFormId || activeForm?.id;
        if (baseId && formService?.getFormWorkspace) {
          setIsLoadingWorkspace?.(true);
          try {
            const wsRes = await formService.getFormWorkspace(baseId).catch(() => null);
            if (wsRes && wsRes.succeeded && wsRes.data) {
              const freshBase = convertBackendFormToSchema(wsRes.data.form);
              const mergedBase: FormSchema = {
                ...freshBase,
                name: freshBase.name || masterBaseForm?.name || "",
                description: freshBase.description || masterBaseForm?.description || "",
                serviceName: freshBase.serviceName || masterBaseForm?.serviceName,
                serviceCode: freshBase.serviceCode || masterBaseForm?.serviceCode,
              };
              setActiveForm(mergedBase);
              setMasterBaseForm?.(mergedBase);
              originalFormRef.current = JSON.stringify(mergedBase);
              setIsDirty(false);
              return;
            }
          } finally {
            setIsLoadingWorkspace?.(false);
          }
        }

        if (masterBaseForm) {
          setActiveForm(masterBaseForm);
          originalFormRef.current = JSON.stringify(masterBaseForm);
          setIsDirty(false);
        }
        return;
      }

      // 2. Clicking a specific Service Variant: resolve by exact ServiceVariant.Id (GUID) first,
      //    then make a dedicated API call to load ONLY its needed sections & fields!
      const matchedVariant = findMatchingVariant(backendServiceVariants, variantName, variantId);
      const resolvedName = matchedVariant?.name ?? variantName;
      const resolvedId = matchedVariant?.id ?? variantId ?? null;
      setSelectedVariant(resolvedName);
      setSelectedVariantId?.(resolvedId);
      setIsVariantEditMode(true);

      if (
        resolvedId &&
        !resolvedId.startsWith("var-") &&
        !resolvedId.startsWith("default-") &&
        formService?.getVariantForm
      ) {
        setIsLoadingWorkspace?.(true);
        try {
          const varRes = await formService.getVariantForm(resolvedId).catch(() => null);
          if (varRes && varRes.succeeded && varRes.data) {
            const variantSchema = convertBackendFormToSchema(varRes.data);
            const enrichedVariantSchema: FormSchema = {
              ...variantSchema,
              serviceName: variantSchema.serviceName || masterBaseForm?.serviceName || activeForm?.serviceName,
              serviceCode: variantSchema.serviceCode || masterBaseForm?.serviceCode || activeForm?.serviceCode,
              linkedServices: masterBaseForm?.linkedServices ?? activeForm?.linkedServices,
              linkedVariants: masterBaseForm?.linkedVariants ?? activeForm?.linkedVariants,
            };
            setActiveForm(enrichedVariantSchema);
            originalFormRef.current = JSON.stringify(enrichedVariantSchema);
            setIsDirty(false);
          }
        } finally {
          setIsLoadingWorkspace?.(false);
        }
      }
    },
    [
      activeForm,
      masterBaseForm,
      backendServiceVariants,
      formService,
      originalFormRef,
      setActiveForm,
      setMasterBaseForm,
      setIsLoadingWorkspace,
      setSelectedVariant,
      setSelectedVariantId,
      setIsVariantEditMode,
      setSelectedFieldId,
      setIsDirty,
    ]
  );

  const handleSelectVariant = useCallback(
    (v: string, variantId?: string) => {
      const sameVariant =
        v === "ALL"
          ? selectedVariant === "ALL"
          : Boolean(variantId && selectedVariantId)
          ? variantId?.toLowerCase() === selectedVariantId?.toLowerCase()
          : v === selectedVariant;
      if (sameVariant) return;
      if (isDirty && setPendingNav && setIsUnsavedDialogOpen) {
        setPendingNav({ type: "variant", variantName: v, variantId });
        setIsUnsavedDialogOpen(true);
        return;
      }
      void executeSelectVariant(v, variantId);
    },
    [selectedVariant, selectedVariantId, isDirty, setPendingNav, setIsUnsavedDialogOpen, executeSelectVariant]
  );

  const handleCustomizeVariant = useCallback(
    (v: string, variantId?: string) => {
      if (!activeForm || v === "ALL") return;
      void executeSelectVariant(v, variantId);
    },
    [activeForm, executeSelectVariant]
  );

  const handleResetFromBaseForm = useCallback(async () => {
    if (!activeForm || selectedVariant === "ALL") return;
    const matchedVariant = findMatchingVariant(backendServiceVariants, selectedVariant, selectedVariantId);
    if (
      matchedVariant?.id &&
      !matchedVariant.id.startsWith("var-") &&
      !matchedVariant.id.startsWith("default-") &&
      formService?.revertVariantForm
    ) {
      await formService.revertVariantForm(matchedVariant.id).catch(() => null);
      const baseId = masterBaseForm?.id || activeForm.baseFormId || activeForm.id;
      if (baseId && formService.getFormWorkspace) {
        const wsRes = await formService.getFormWorkspace(baseId).catch(() => null);
        if (wsRes && wsRes.succeeded && wsRes.data) {
          const freshBase = convertBackendFormToSchema(wsRes.data.form);
          setMasterBaseForm?.((prev) => ({
            ...freshBase,
            name: freshBase.name || prev?.name || "",
            description: freshBase.description || prev?.description || "",
            serviceName: freshBase.serviceName || prev?.serviceName,
            serviceCode: freshBase.serviceCode || prev?.serviceCode,
            customizedVariantIds: freshBase.customizedVariantIds,
          }));
        }
      } else {
        setMasterBaseForm?.((prev) =>
          prev
            ? {
                ...prev,
                customizedVariantIds: (prev.customizedVariantIds ?? []).filter(
                  (id) => id.toLowerCase() !== matchedVariant.id.toLowerCase()
                ),
              }
            : prev
        );
      }
      await mutate?.();
      await executeSelectVariant(selectedVariant, matchedVariant.id);
      setToast({
        message: `Reset "${selectedVariant}" back to the Base Form blueprint.`,
        type: "info",
      });
      return;
    }

    const sourceFields = (masterBaseForm ?? activeForm).fields;
    const restoredFields = resetVariantToBaseFields(sourceFields, selectedVariant, allVariantNames);
    const updated: FormSchema = { ...activeForm, fields: restoredFields, updatedAt: new Date().toISOString() };
    setActiveForm(updated);
    setIsDirty(true);
    setSelectedFieldId(null);
    setToast({
      message: `Restored Base Form sections and fields for "${selectedVariant}". Click Save Changes to persist.`,
      type: "info",
    });
  }, [
    activeForm,
    masterBaseForm,
    selectedVariant,
    selectedVariantId,
    allVariantNames,
    backendServiceVariants,
    formService,
    mutate,
    executeSelectVariant,
    setActiveForm,
    setMasterBaseForm,
    setIsDirty,
    setSelectedFieldId,
    setToast,
  ]);

  const handleRevertVariantToBase = useCallback(
    async (v: string, variantId?: string) => {
      if (!activeForm || v === "ALL") return;

      const matchedVariant = findMatchingVariant(
        backendServiceVariants,
        v,
        variantId ?? selectedVariantId
      );
      if (
        matchedVariant?.id &&
        !matchedVariant.id.startsWith("var-") &&
        !matchedVariant.id.startsWith("default-") &&
        formService?.revertVariantForm
      ) {
        try {
          const res = await formService.revertVariantForm(matchedVariant.id);
          if (res && res.succeeded) {
            await mutate?.();
            setToast({
              message: `Variant "${v}" reverted to Base Form template.`,
              type: "success",
            });
            await executeSelectVariant("ALL");
            return;
          }
        } catch {
          setToast({
            message: "Failed to revert variant form on backend.",
            type: "error",
          });
        }
      }

      const cleanedFields = resetVariantToBaseFields(activeForm.fields, v, allVariantNames);
      const updated: FormSchema = { ...activeForm, fields: cleanedFields, updatedAt: new Date().toISOString() };
      setActiveForm(updated);
      setMasterBaseForm?.(updated);
      setIsDirty(true);
      setSelectedVariant("ALL");
      setSelectedVariantId?.(null);
      setIsVariantEditMode(false);
    },
    [
      activeForm,
      allVariantNames,
      backendServiceVariants,
      selectedVariantId,
      formService,
      executeSelectVariant,
      setToast,
      mutate,
      setActiveForm,
      setMasterBaseForm,
      setSelectedVariant,
      setSelectedVariantId,
      setIsVariantEditMode,
      setIsDirty,
    ]
  );

  const handleUpdateForm = useCallback(
    (updates: Partial<FormSchema>) => {
      if (!activeForm) return;
      const next: FormSchema = { ...activeForm, ...updates, updatedAt: new Date().toISOString() };
      setActiveForm(next);
      if (!selectedVariant || selectedVariant === "ALL") {
        setMasterBaseForm?.(next);
      }
      setIsDirty(true);
    },
    [activeForm, selectedVariant, setActiveForm, setMasterBaseForm, setIsDirty]
  );

  const handleAddField = useCallback(
    (type: FieldType, atIndex?: number) => {
      if (!activeForm) return;
      const baseField = createDefaultField(type);
      const fields = [...activeForm.fields];
      let insertIndex = fields.length;
      if (atIndex !== undefined) {
        insertIndex = Math.max(0, Math.min(atIndex, fields.length));
      } else if (type !== "section-header" && selectedFieldId !== null) {
        const selectedIdx = fields.findIndex((f) => f.id === selectedFieldId);
        if (selectedIdx >= 0) {
          if (fields[selectedIdx]?.type === "section-header") {
            let sectionEndIdx = selectedIdx + 1;
            while (sectionEndIdx < fields.length && fields[sectionEndIdx]?.type !== "section-header") {
              sectionEndIdx++;
            }
            insertIndex = sectionEndIdx;
          } else {
            insertIndex = selectedIdx + 1;
          }
        }
      }

      let enclosingSectionKey: string | undefined;
      let enclosingSectionHeader: FormField | undefined;
      for (let i = insertIndex - 1; i >= 0; i--) {
        const candidate = fields[i];
        if (candidate?.type === "section-header") {
          enclosingSectionHeader = candidate;
          enclosingSectionKey = candidate.sectionKey || candidate.sectionTitle || candidate.label;
          break;
        }
      }

      const usedKeys = buildUsedFieldKeySet(fields, globalFieldKeyMap);
      const uniqueFieldKey =
        type === "section-header"
          ? undefined
          : deriveUniqueFieldKey(baseField.fieldKey || baseField.label, enclosingSectionKey, usedKeys);

      const isMasterView = !selectedVariant || selectedVariant === "ALL";
      const enclosingCond =
        enclosingSectionHeader?.condition ??
        (enclosingSectionHeader?.visibilityCondition
          ? parseFieldCondition(enclosingSectionHeader.visibilityCondition)
          : undefined);
      const enclosingVariants = enclosingCond?.variants ?? [];
      const enclosingIsMasterPoolOnly =
        enclosingVariants.length > 0 &&
        enclosingVariants.every((v) => v.trim().toUpperCase() === "__NONE__");
      const enclosingIsActiveBranchSection =
        type !== "section-header" &&
        Boolean(enclosingCond?.fieldDependencies && enclosingCond.fieldDependencies.length > 0) &&
        !enclosingIsMasterPoolOnly;

      const inheritedBranchVariants = enclosingIsActiveBranchSection
        ? enclosingVariants.filter((v) => v.trim().toUpperCase() !== "__NONE__")
        : [];

      const masterPoolOnlyCondition =
        isMasterView && type !== "divider" && !enclosingIsActiveBranchSection
          ? {
              condition: { variants: ["__NONE__"] },
              visibilityCondition: JSON.stringify({ variants: ["__NONE__"] }),
            }
          : enclosingIsActiveBranchSection && inheritedBranchVariants.length > 0
          ? {
              condition: { variants: inheritedBranchVariants },
              visibilityCondition: JSON.stringify({ variants: inheritedBranchVariants }),
            }
          : {};

      const newField: FormField =
        !isMasterView && !isDedicatedVariantLoaded
          ? {
              ...baseField,
              fieldKey: uniqueFieldKey,
              isPersisted: false,
              condition: { variants: [selectedVariant] },
              visibilityCondition: JSON.stringify({ variants: [selectedVariant] }),
            }
          : {
              ...baseField,
              fieldKey: uniqueFieldKey,
              isPersisted: false,
              ...masterPoolOnlyCondition,
            };

      fields.splice(insertIndex, 0, newField);
      const nextForm: FormSchema = { ...activeForm, fields, updatedAt: new Date().toISOString() };
      setActiveForm(nextForm);
      if (isMasterView) {
        setMasterBaseForm?.(nextForm);
      }
      setSelectedFieldId(newField.id);
      setIsDirty(true);
    },
    [
      activeForm,
      selectedFieldId,
      selectedVariant,
      isDedicatedVariantLoaded,
      globalFieldKeyMap,
      setActiveForm,
      setMasterBaseForm,
      setSelectedFieldId,
      setIsDirty,
    ]
  );

  const handleAddFieldFromMaster = useCallback(
    (masterFieldId: string) => {
      if (!activeForm || !masterBaseForm) return;
      const result = insertMasterFieldIntoVariant(
        activeForm.fields,
        masterBaseForm.fields,
        masterFieldId
      );
      if (result === null) return;

      const addedField = result.fields.find((f) => f.id === result.insertedFieldId);
      const nextForm: FormSchema = {
        ...activeForm,
        fields: result.fields,
        updatedAt: new Date().toISOString(),
      };
      setActiveForm(nextForm);
      setSelectedFieldId(result.insertedFieldId);
      setIsDirty(true);
      setToast({
        message: `Added "${addedField?.label || "field"}" from Master Fields.`,
        type: "success",
      });
    },
    [activeForm, masterBaseForm, setActiveForm, setSelectedFieldId, setIsDirty, setToast]
  );

  const handleAddSectionFromMaster = useCallback(
    (sectionHeaderId: string) => {
      if (!activeForm || !masterBaseForm) return;
      const result = insertMasterSectionIntoVariant(
        activeForm.fields,
        masterBaseForm.fields,
        sectionHeaderId
      );
      if (result === null) return;

      const nextForm: FormSchema = {
        ...activeForm,
        fields: result.fields,
        updatedAt: new Date().toISOString(),
      };
      setActiveForm(nextForm);
      setIsDirty(true);
      setToast({
        message: `Added ${result.insertedCount} field(s) from Master section.`,
        type: "success",
      });
    },
    [activeForm, masterBaseForm, setActiveForm, setIsDirty, setToast]
  );

  const handleAddRepeatableSection = useCallback(
    (atIndex?: number) => {
      if (!activeForm) return;
      const isMasterView = !selectedVariant || selectedVariant === "ALL";
      const effectiveVariant = isDedicatedVariantLoaded ? "ALL" : selectedVariant;
      const { headerField, starterFields } = createRepeatableSectionBlock({
        selectedVariant: effectiveVariant,
      });
      const usedKeys = buildUsedFieldKeySet(activeForm.fields, globalFieldKeyMap);
      const secKey = headerField.sectionKey || headerField.sectionTitle || headerField.label;
      const masterScope = isMasterView
        ? {
            condition: { variants: ["__NONE__"] },
            visibilityCondition: JSON.stringify({ variants: ["__NONE__"] }),
          }
        : {};
      const scopedHeader: FormField = {
        ...headerField,
        isPersisted: false,
        ...masterScope,
      };
      const uniqueStarterFields = starterFields.map((sf) => ({
        ...sf,
        fieldKey: deriveUniqueFieldKey(sf.fieldKey || sf.label, secKey, usedKeys),
        isPersisted: false,
        ...masterScope,
      }));
      const fields = [...activeForm.fields];
      if (atIndex !== undefined && atIndex >= 0 && atIndex <= fields.length) {
        fields.splice(atIndex, 0, scopedHeader, ...uniqueStarterFields);
      } else {
        fields.push(scopedHeader, ...uniqueStarterFields);
      }
      const nextForm: FormSchema = { ...activeForm, fields, updatedAt: new Date().toISOString() };
      setActiveForm(nextForm);
      if (isMasterView) {
        setMasterBaseForm?.(nextForm);
      }
      setSelectedFieldId(scopedHeader.id);
      setIsDirty(true);
      setToast({
        message: "Added Repeatable Form Section. Drag any fields into it — clients can add multiple instances with distinct values.",
        type: "success",
      });
    },
    [
      activeForm,
      selectedVariant,
      isDedicatedVariantLoaded,
      globalFieldKeyMap,
      setActiveForm,
      setMasterBaseForm,
      setSelectedFieldId,
      setIsDirty,
      setToast,
    ]
  );

  const handleReorderFields = useCallback(
    (fromIndex: number, toIndex: number) => {
      if (!activeForm) return;
      const nextForm: FormSchema = {
        ...activeForm,
        fields: reorderFieldsWithSections(activeForm.fields, fromIndex, toIndex),
        updatedAt: new Date().toISOString(),
      };
      setActiveForm(nextForm);
      if (!selectedVariant || selectedVariant === "ALL") {
        setMasterBaseForm?.(nextForm);
      }
      setIsDirty(true);
    },
    [activeForm, selectedVariant, setActiveForm, setMasterBaseForm, setIsDirty]
  );

  const handleDuplicateField = useCallback(
    (id: string) => {
      if (!activeForm) return;
      const isMasterView = !selectedVariant || selectedVariant === "ALL";
      const effectiveScope = isDedicatedVariantLoaded ? "ALL" : selectedVariant;
      const existingIds = new Set(activeForm.fields.map((f) => f.id));
      let nextFields = duplicateFieldWithSection(activeForm.fields, id, effectiveScope, globalFieldKeyMap);
      if (isMasterView) {
        // Newly duplicated standalone fields created in Master stay in the Master Pool (opt-in for services),
        // EXCEPT conditional branch fields/sections and child fields inside an active conditional branch
        // section — those preserve their active branch visibility so duplicated branches render on Client.
        const activeBranchChildIndices = new Set<number>();
        let insideActiveBranchSec = false;
        nextFields.forEach((item, idx) => {
          if (item.type === "section-header") {
            const hCond =
              item.condition ??
              (item.visibilityCondition ? parseFieldCondition(item.visibilityCondition) : undefined);
            const hVars = hCond?.variants ?? [];
            const hIsPoolOnly =
              hVars.length > 0 && hVars.every((v) => v.trim().toUpperCase() === "__NONE__");
            insideActiveBranchSec =
              Boolean(hCond?.fieldDependencies && hCond.fieldDependencies.length > 0) && !hIsPoolOnly;
            return;
          }
          if (insideActiveBranchSec) {
            activeBranchChildIndices.add(idx);
          }
        });

        nextFields = nextFields.map((f, idx) => {
          if (existingIds.has(f.id) || f.type === "divider") return f;
          const dupCond =
            f.condition ?? (f.visibilityCondition ? parseFieldCondition(f.visibilityCondition) : undefined);
          const hasBranchDeps = Boolean(dupCond?.fieldDependencies && dupCond.fieldDependencies.length > 0);
          const isInsideActiveBranch = activeBranchChildIndices.has(idx);

          if (hasBranchDeps || isInsideActiveBranch) {
            return {
              ...f,
              isPersisted: false,
            };
          }

          return {
            ...f,
            isPersisted: false,
            condition: { variants: ["__NONE__"] },
            visibilityCondition: JSON.stringify({ variants: ["__NONE__"] }),
          };
        });
      }
      const nextForm: FormSchema = {
        ...activeForm,
        fields: nextFields,
        updatedAt: new Date().toISOString(),
      };
      setActiveForm(nextForm);
      if (isMasterView) {
        setMasterBaseForm?.(nextForm);
      }
      setIsDirty(true);
    },
    [activeForm, selectedVariant, isDedicatedVariantLoaded, globalFieldKeyMap, setActiveForm, setMasterBaseForm, setIsDirty]
  );

  const applyDeleteFieldNow = useCallback(
    (id: string) => {
      if (!activeForm) return;
      const deletedItem = activeForm.fields.find((f) => f.id === id);
      const fields = isDedicatedVariantLoaded
        ? deleteFieldWithSection(activeForm.fields, id)
        : deleteFieldOrSectionForVariant(activeForm.fields, id, selectedVariant, allVariantNames);

      const remainingIds = new Set(fields.map((f) => f.id.toLowerCase()));
      const removedFields = activeForm.fields.filter((f) => !remainingIds.has(f.id.toLowerCase()));
      const removedFieldIds = removedFields.map((f) => f.id.toLowerCase());
      const removedFieldKeys = removedFields
        .map((f) => f.fieldKey?.trim().toLowerCase())
        .filter((k): k is string => Boolean(k));
      const impactedRuleIds = new Set(
        formFeeLinks
          .filter(
            (l) =>
              (l.fieldKey && removedFieldKeys.includes(l.fieldKey.trim().toLowerCase())) ||
              (l.fieldId && removedFieldIds.includes(l.fieldId.toLowerCase()))
          )
          .map((l) => l.ruleId)
      );

      if (selectedFieldId !== null && !fields.some((f) => f.id === selectedFieldId)) {
        setSelectedFieldId(null);
      }
      const nextForm: FormSchema = { ...activeForm, fields, updatedAt: new Date().toISOString() };
      setActiveForm(nextForm);
      if (!selectedVariant || selectedVariant === "ALL") {
        setMasterBaseForm?.(nextForm);
      }
      setIsDirty(true);
      const label =
        id === "default-section"
          ? "General Information"
          : deletedItem?.sectionTitle || deletedItem?.label || "item";
      if (impactedRuleIds.size > 0) {
        setToast({
          message: `Removed "${label}" — ${impactedRuleIds.size} fee rule(s) will be flagged for sync review after saving.`,
          type: "info",
        });
      } else if (selectedVariant && selectedVariant !== "ALL") {
        setToast({
          message: `Removed "${label}" from ${selectedVariant}. You can restore it anytime under Master Fields.`,
          type: "info",
        });
      }
    },
    [
      activeForm,
      formFeeLinks,
      selectedFieldId,
      selectedVariant,
      isDedicatedVariantLoaded,
      allVariantNames,
      setActiveForm,
      setMasterBaseForm,
      setSelectedFieldId,
      setIsDirty,
      setToast,
    ]
  );

  const handleDeleteField = useCallback(
    (id: string, bypassConfirm = false) => {
      if (!activeForm) return;

      const isMasterView = !selectedVariant || selectedVariant === "ALL";
      if (!bypassConfirm && isMasterView) {
        const savedFieldIds = extractSavedFieldIds(originalFormRef.current);
        const targetField = activeForm.fields.find((f) => f.id === id);
        const isSavedMasterItem = id === "default-section" || savedFieldIds.has(id);

        if (isSavedMasterItem && targetField?.type !== "divider") {
          setPendingMasterDelete({
            fieldId: id,
            fieldLabel:
              id === "default-section"
                ? "General Information"
                : targetField?.sectionTitle || targetField?.label || "Master Field",
            isSection: id === "default-section" || targetField?.type === "section-header",
          });
          return;
        }
      }

      applyDeleteFieldNow(id);
    },
    [activeForm, originalFormRef, selectedVariant, applyDeleteFieldNow]
  );

  const confirmPendingMasterDelete = useCallback(() => {
    if (pendingMasterDelete === null) return;
    const targetId = pendingMasterDelete.fieldId;
    setPendingMasterDelete(null);
    applyDeleteFieldNow(targetId);
  }, [pendingMasterDelete, applyDeleteFieldNow]);

  const cancelPendingMasterDelete = useCallback(() => {
    setPendingMasterDelete(null);
  }, []);

  const applyFieldUpdateNow = useCallback(
    (targetFieldId: string, fieldUpdates: Partial<FormField>) => {
      if (!activeForm) return;
      const targetIndex = activeForm.fields.findIndex((f) => f.id === targetFieldId);
      const targetField = targetIndex >= 0 ? activeForm.fields[targetIndex] : undefined;
      if (!targetField) return;

      const oldFieldKey = targetField.fieldKey?.trim().toLowerCase();

      const applyKeySyncAndCascade = (
        baseFields: FormField[],
        updates: Partial<FormField>
      ): FormField[] => {
        let effectiveUpdates = updates;
        let renamedTo: string | undefined;

        if (targetField.type !== "section-header") {
          if (typeof updates.fieldKey === "string") {
            const cleaned = updates.fieldKey.trim().toLowerCase();
            effectiveUpdates = { ...updates, fieldKey: cleaned };
            if (oldFieldKey && cleaned.length > 0 && cleaned !== oldFieldKey && isValidFieldKey(cleaned)) {
              renamedTo = cleaned;
            }
          } else if (
            typeof updates.label === "string" &&
            !targetField.isPersisted &&
            !targetField.isFieldKeyManual
          ) {
            const usedKeys = buildUsedFieldKeySet(baseFields, globalFieldKeyMap, targetField.id);
            const secKey = findSectionKeyForField(baseFields, targetField.id);
            const derived = deriveUniqueFieldKey(updates.label, secKey, usedKeys);
            effectiveUpdates = { ...updates, fieldKey: derived };
            if (oldFieldKey && derived !== oldFieldKey) {
              renamedTo = derived;
            }
          }
        }

        let updatedFields = baseFields.map((f) =>
          f.id === targetFieldId ? { ...f, ...effectiveUpdates } : f
        );
        if (oldFieldKey && renamedTo) {
          updatedFields = cascadeFieldKeyRename(updatedFields, oldFieldKey, renamedTo);
        }
        return updatedFields;
      };

      // When editing inside a dedicated variant schema loaded via API, update fields directly!
      if (isDedicatedVariantLoaded) {
        let normalizedUpdates = fieldUpdates;
        if (targetField.type === "section-header" && fieldUpdates.variantTitles?.[selectedVariant]) {
          const customTitle = fieldUpdates.variantTitles[selectedVariant];
          normalizedUpdates = { label: customTitle, sectionTitle: customTitle };
        }
        const fields = applyKeySyncAndCascade(activeForm.fields, normalizedUpdates);
        const nextForm: FormSchema = { ...activeForm, fields, updatedAt: new Date().toISOString() };
        setActiveForm(nextForm);
        setIsDirty(true);
        return;
      }

      if (selectedVariant !== "ALL" && targetField.type === "section-header") {
        if ("sectionTitle" in fieldUpdates || "label" in fieldUpdates || "variantTitles" in fieldUpdates) {
          const nextTitle =
            fieldUpdates.variantTitles?.[selectedVariant] ??
            fieldUpdates.sectionTitle ??
            fieldUpdates.label ??
            targetField.variantTitles?.[selectedVariant] ??
            targetField.sectionTitle ??
            targetField.label ??
            "";
          const nextVariantTitles: Record<string, string> = {
            ...(targetField.variantTitles ?? {}),
            [selectedVariant]: nextTitle,
          };
          const updatedField: FormField = { ...targetField, variantTitles: nextVariantTitles };
          const fields = activeForm.fields.map((f) => (f.id === targetFieldId ? updatedField : f));
          const nextForm: FormSchema = { ...activeForm, fields, updatedAt: new Date().toISOString() };
          setActiveForm(nextForm);
          setMasterBaseForm?.(nextForm);
          setIsDirty(true);
          return;
        }
      }

      const isConditionOrKeyUpdate =
        "condition" in fieldUpdates ||
        "visibilityCondition" in fieldUpdates ||
        "fieldKey" in fieldUpdates ||
        "isFieldKeyManual" in fieldUpdates;
      if (
        selectedVariant !== "ALL" &&
        !isConditionOrKeyUpdate &&
        targetField.type !== "section-header" &&
        !isExclusiveToVariant(targetField, selectedVariant)
      ) {
        const overriddenField = applyVariantPropertyOverride(targetField, selectedVariant, fieldUpdates);
        const fields = activeForm.fields.map((f) => (f.id === targetFieldId ? overriddenField : f));
        const nextForm: FormSchema = { ...activeForm, fields, updatedAt: new Date().toISOString() };
        setActiveForm(nextForm);
        setMasterBaseForm?.(nextForm);
        setIsDirty(true);
        return;
      }

      const fields = applyKeySyncAndCascade(activeForm.fields, fieldUpdates);
      const nextForm: FormSchema = { ...activeForm, fields, updatedAt: new Date().toISOString() };
      setActiveForm(nextForm);
      setMasterBaseForm?.(nextForm);
      setIsDirty(true);
    },
    [activeForm, selectedVariant, isDedicatedVariantLoaded, globalFieldKeyMap, setActiveForm, setMasterBaseForm, setIsDirty]
  );

  const handleUpdateField = useCallback(
    (fieldUpdates: Partial<FormField>) => {
      if (!activeForm || !selectedFieldId) return;
      applyFieldUpdateNow(selectedFieldId, fieldUpdates);
    },
    [activeForm, selectedFieldId, applyFieldUpdateNow]
  );

  const handleResetChanges = useCallback(() => {
    if (!originalFormRef.current) return;
    try {
      const parsed: unknown = JSON.parse(originalFormRef.current);
      if (isFormSchema(parsed)) {
        setActiveForm(parsed);
        if (!selectedVariant || selectedVariant === "ALL") {
          setMasterBaseForm?.(parsed);
        }
        setSelectedFieldId(null);
        setIsDirty(false);
        setToast({ message: "Unsaved changes reverted to last saved version.", type: "info" });
      }
    } catch {
      // ignore
    }
  }, [originalFormRef, selectedVariant, setActiveForm, setMasterBaseForm, setSelectedFieldId, setIsDirty, setToast]);

  const handleConvertFieldType = useCallback(
    (fieldId: string, targetType: FieldType, sourceColumnIndex?: number) => {
      if (!activeForm) return;
      const result = convertFieldType(activeForm.fields, fieldId, targetType, {
        sourceColumnIndex,
        globalKeyToFieldId: globalFieldKeyMap,
      });
      if (result.fields === activeForm.fields) return;
      const nextForm: FormSchema = {
        ...activeForm,
        fields: result.fields,
        updatedAt: new Date().toISOString(),
      };
      setActiveForm(nextForm);
      if (!isDedicatedVariantLoaded && (!selectedVariant || selectedVariant === "ALL")) {
        setMasterBaseForm?.(nextForm);
      }
      setSelectedFieldId(result.newFieldId);
      setIsDirty(true);
      const absorbedCount = result.absorbedBranchCount ?? 0;
      const absorbedSecs = result.absorbedSectionCount ?? 0;
      const branchSuffix =
        absorbedCount > 0
          ? ` and brought ${absorbedCount} conditional branch ${absorbedCount === 1 ? "field" : "fields"}${
              absorbedSecs > 0 ? ` (${absorbedSecs} ${absorbedSecs === 1 ? "section" : "sections"})` : ""
            } inside the Repeater.`
          : result.mintedFreshId
          ? " with a fresh Field ID to protect historical submissions."
          : ".";
      setToast({
        message: `Converted field to "${targetType}"${branchSuffix}`,
        type: "success",
      });
    },
    [activeForm, globalFieldKeyMap, isDedicatedVariantLoaded, selectedVariant, setActiveForm, setMasterBaseForm, setSelectedFieldId, setIsDirty, setToast]
  );

  const handleEnableRepeatableSection = useCallback(
    (
      sectionHeaderId: string,
      config?: {
        addButtonLabel?: string;
        minInstances?: number;
        maxInstances?: number;
      }
    ) => {
      if (!activeForm) return;
      const result = enableRepeatableFormSection(activeForm.fields, sectionHeaderId, config);
      if (!result) return;
      const nextForm: FormSchema = {
        ...activeForm,
        fields: result.fields,
        updatedAt: new Date().toISOString(),
      };
      setActiveForm(nextForm);
      if (!isDedicatedVariantLoaded && (!selectedVariant || selectedVariant === "ALL")) {
        setMasterBaseForm?.(nextForm);
      }
      setSelectedFieldId(result.headerId);
      setIsDirty(true);
      const updatedHeader = result.fields.find((f) => f.id === result.headerId);
      const btnText =
        updatedHeader?.repeatConfig?.addButtonLabel ||
        `Add New ${updatedHeader?.sectionTitle || updatedHeader?.label || "Section"}`;
      setToast({
        message: `Enabled Repeatable Section! Clients will see a "+ ${btnText}" button below its fields to add more entries.`,
        type: "success",
      });
    },
    [
      activeForm,
      isDedicatedVariantLoaded,
      selectedVariant,
      setActiveForm,
      setMasterBaseForm,
      setSelectedFieldId,
      setIsDirty,
      setToast,
    ]
  );

  const handleConvertSectionToRepeater = useCallback(
    (sectionHeaderId: string) => {
      if (!activeForm) return;
      const result = convertSectionToRepeater(activeForm.fields, sectionHeaderId, {
        globalKeyToFieldId: globalFieldKeyMap,
      });
      if (!result) {
        setToast({
          message: "This section has no convertible normal fields to turn into a repeater.",
          type: "info",
        });
        return;
      }
      const nextForm: FormSchema = {
        ...activeForm,
        fields: result.fields,
        updatedAt: new Date().toISOString(),
      };
      setActiveForm(nextForm);
      if (!isDedicatedVariantLoaded && (!selectedVariant || selectedVariant === "ALL")) {
        setMasterBaseForm?.(nextForm);
      }
      setSelectedFieldId(result.repeaterFieldId);
      setIsDirty(true);
      setToast({
        message: result.usedStarterColumn
          ? "Converted section into a Repeatable Section with a starter column. Add or edit columns on the right."
          : `Converted section into a Repeater Table with ${result.columnsCreated} column${result.columnsCreated === 1 ? "" : "s"}.`,
        type: "success",
      });
    },
    [activeForm, globalFieldKeyMap, isDedicatedVariantLoaded, selectedVariant, setActiveForm, setMasterBaseForm, setSelectedFieldId, setIsDirty, setToast]
  );

  const handleUnpackRepeater = useCallback(
    (repeaterFieldId: string) => {
      if (!activeForm) return;
      const result = unpackRepeaterToSectionFields(activeForm.fields, repeaterFieldId, globalFieldKeyMap);
      if (!result) return;
      const nextForm: FormSchema = {
        ...activeForm,
        fields: result.fields,
        updatedAt: new Date().toISOString(),
      };
      setActiveForm(nextForm);
      if (!isDedicatedVariantLoaded && (!selectedVariant || selectedVariant === "ALL")) {
        setMasterBaseForm?.(nextForm);
      }
      setSelectedFieldId(result.firstFieldId);
      setIsDirty(true);
      setToast({
        message: `Unpacked repeater into ${result.fieldsCreated} normal field${result.fieldsCreated === 1 ? "" : "s"}.`,
        type: "success",
      });
    },
    [activeForm, isDedicatedVariantLoaded, selectedVariant, setActiveForm, setMasterBaseForm, setSelectedFieldId, setIsDirty, setToast]
  );

  const handleAddFieldForOption = useCallback(
    (parentFieldId: string, optionValue: string, fieldType: FieldType) => {
      if (!activeForm) return;
      const effectiveScope = isDedicatedVariantLoaded ? "ALL" : selectedVariant;
      const res = addFieldForOption(
        activeForm.fields,
        parentFieldId,
        optionValue,
        fieldType,
        effectiveScope,
        globalFieldKeyMap
      );
      const nextForm: FormSchema = {
        ...activeForm,
        fields: res.fields,
        updatedAt: new Date().toISOString(),
      };
      setActiveForm(nextForm);
      if (!isDedicatedVariantLoaded && (!selectedVariant || selectedVariant === "ALL")) {
        setMasterBaseForm?.(nextForm);
      }
      setIsDirty(true);
      setToast({
        message: `Added conditional field under "${optionValue}". Click it to configure its label & properties.`,
        type: "success",
      });
    },
    [activeForm, isDedicatedVariantLoaded, selectedVariant, globalFieldKeyMap, setActiveForm, setMasterBaseForm, setIsDirty, setToast]
  );

  const handleAddSectionForOption = useCallback(
    (
      parentFieldId: string,
      optionValue: string,
      sectionTitle: string,
      starterFieldType?: FieldType
    ) => {
      if (!activeForm) return;
      const effectiveScope = isDedicatedVariantLoaded ? "ALL" : selectedVariant;
      const res = addSectionForOption(activeForm.fields, parentFieldId, optionValue, sectionTitle, {
        starterFieldType,
        selectedVariant: effectiveScope,
        globalKeyToFieldId: globalFieldKeyMap,
      });
      const nextForm: FormSchema = {
        ...activeForm,
        fields: res.fields,
        updatedAt: new Date().toISOString(),
      };
      setActiveForm(nextForm);
      if (!isDedicatedVariantLoaded && (!selectedVariant || selectedVariant === "ALL")) {
        setMasterBaseForm?.(nextForm);
      }
      setIsDirty(true);
      setToast({
        message: `Added conditional section "${sectionTitle}" under "${optionValue}".`,
        type: "success",
      });
    },
    [activeForm, isDedicatedVariantLoaded, selectedVariant, globalFieldKeyMap, setActiveForm, setMasterBaseForm, setIsDirty, setToast]
  );

  const handleAddFieldInsideSection = useCallback(
    (sectionHeaderId: string, fieldType: FieldType) => {
      if (!activeForm) return;
      const res = addFieldInsideBranchSection(activeForm.fields, sectionHeaderId, fieldType, globalFieldKeyMap);
      if (!res) return;
      const nextForm: FormSchema = {
        ...activeForm,
        fields: res.fields,
        updatedAt: new Date().toISOString(),
      };
      setActiveForm(nextForm);
      if (!isDedicatedVariantLoaded && (!selectedVariant || selectedVariant === "ALL")) {
        setMasterBaseForm?.(nextForm);
      }
      setIsDirty(true);
      setToast({ message: "Added field inside conditional section.", type: "success" });
    },
    [activeForm, isDedicatedVariantLoaded, selectedVariant, setActiveForm, setMasterBaseForm, setIsDirty, setToast]
  );

  const handleLinkExistingItemToOption = useCallback(
    (parentFieldId: string, optionValue: string, targetId: string) => {
      if (!activeForm) return;
      const res = linkExistingItemToOption(activeForm.fields, parentFieldId, optionValue, targetId);
      if (res.error) {
        setToast({ message: res.error, type: "error" });
        return;
      }
      const nextForm: FormSchema = {
        ...activeForm,
        fields: res.fields,
        updatedAt: new Date().toISOString(),
      };
      setActiveForm(nextForm);
      if (!isDedicatedVariantLoaded && (!selectedVariant || selectedVariant === "ALL")) {
        setMasterBaseForm?.(nextForm);
      }
      setIsDirty(true);
      setToast({ message: `Linked item to option "${optionValue}".`, type: "success" });
    },
    [activeForm, isDedicatedVariantLoaded, selectedVariant, setActiveForm, setMasterBaseForm, setIsDirty, setToast]
  );

  const handleUnlinkItemFromOption = useCallback(
    (parentFieldId: string, optionValue: string, targetId: string) => {
      if (!activeForm) return;
      const nextFields = unlinkItemFromOption(activeForm.fields, parentFieldId, optionValue, targetId);
      const nextForm: FormSchema = {
        ...activeForm,
        fields: nextFields,
        updatedAt: new Date().toISOString(),
      };
      setActiveForm(nextForm);
      if (!isDedicatedVariantLoaded && (!selectedVariant || selectedVariant === "ALL")) {
        setMasterBaseForm?.(nextForm);
      }
      setIsDirty(true);
      setToast({ message: `Unlinked item from "${optionValue}".`, type: "info" });
    },
    [activeForm, isDedicatedVariantLoaded, selectedVariant, setActiveForm, setMasterBaseForm, setIsDirty, setToast]
  );

  const handleRenameOptionCascade = useCallback(
    (parentFieldId: string, optionId: string, oldValue: string, newValue: string) => {
      if (!activeForm) return;
      const withUpdatedOption = activeForm.fields.map((f) =>
        f.id === parentFieldId
          ? {
              ...f,
              options: (f.options ?? []).map((opt) =>
                opt.id === optionId ? { ...opt, label: newValue, value: newValue } : opt
              ),
            }
          : f
      );
      const cascaded = cascadeRenameOptionDependencies(
        withUpdatedOption,
        parentFieldId,
        oldValue,
        newValue
      );
      const nextForm: FormSchema = {
        ...activeForm,
        fields: cascaded,
        updatedAt: new Date().toISOString(),
      };
      setActiveForm(nextForm);
      if (!isDedicatedVariantLoaded && (!selectedVariant || selectedVariant === "ALL")) {
        setMasterBaseForm?.(nextForm);
      }
      setIsDirty(true);
    },
    [activeForm, isDedicatedVariantLoaded, selectedVariant, setActiveForm, setMasterBaseForm, setIsDirty]
  );

  const handleDeleteOptionWithBranches = useCallback(
    (
      parentFieldId: string,
      optionId: string,
      optionValue: string,
      mode: "unlink" | "delete_branches"
    ) => {
      if (!activeForm) return;
      const nextFields = handleOptionDeletionCascade(
        activeForm.fields,
        parentFieldId,
        optionId,
        optionValue,
        mode
      );
      const nextForm: FormSchema = {
        ...activeForm,
        fields: nextFields,
        updatedAt: new Date().toISOString(),
      };
      setActiveForm(nextForm);
      if (!isDedicatedVariantLoaded && (!selectedVariant || selectedVariant === "ALL")) {
        setMasterBaseForm?.(nextForm);
      }
      setIsDirty(true);
      setToast({
        message:
          mode === "delete_branches"
            ? `Deleted option "${optionValue}" and its linked conditional items.`
            : `Deleted option "${optionValue}" and kept linked items always visible.`,
        type: "info",
      });
    },
    [activeForm, isDedicatedVariantLoaded, selectedVariant, setActiveForm, setMasterBaseForm, setIsDirty, setToast]
  );

  const handleSelectField = useCallback(
    (fieldId: string | null) => {
      if (fieldId !== "default-section") {
        setSelectedFieldId(fieldId);
        return;
      }
      if (!activeForm) {
        setSelectedFieldId(null);
        return;
      }
      const firstField = activeForm.fields[0];
      if (firstField && firstField.type === "section-header") {
        setSelectedFieldId(firstField.id);
        return;
      }
      const materializedHeader = createDefaultField("section-header");
      materializedHeader.label = "General Information";
      materializedHeader.sectionTitle = "General Information";
      const nextFields = [materializedHeader, ...activeForm.fields].map((f, idx) => ({
        ...f,
        order: idx,
      }));
      const nextForm: FormSchema = {
        ...activeForm,
        fields: nextFields,
        updatedAt: new Date().toISOString(),
      };
      setActiveForm(nextForm);
      if (!isDedicatedVariantLoaded && (!selectedVariant || selectedVariant === "ALL")) {
        setMasterBaseForm?.(nextForm);
      }
      setSelectedFieldId(materializedHeader.id);
      setIsDirty(true);
    },
    [activeForm, isDedicatedVariantLoaded, selectedVariant, setActiveForm, setMasterBaseForm, setSelectedFieldId, setIsDirty]
  );

  return {
    executeSelectVariant,
    handleSelectVariant,
    handleSelectField,
    handleCustomizeVariant,
    handleResetFromBaseForm,
    handleRevertVariantToBase,
    handleUpdateForm,
    handleAddField,
    handleAddFieldFromMaster,
    handleAddSectionFromMaster,
    handleAddRepeatableSection,
    handleReorderFields,
    handleDuplicateField,
    handleDeleteField,
    handleUpdateField,
    pendingMasterDelete,
    confirmPendingMasterDelete,
    cancelPendingMasterDelete,
    handleConvertFieldType,
    handleEnableRepeatableSection,
    handleConvertSectionToRepeater,
    handleUnpackRepeater,
    handleAddFieldForOption,
    handleAddSectionForOption,
    handleAddFieldInsideSection,
    handleLinkExistingItemToOption,
    handleUnlinkItemFromOption,
    handleRenameOptionCascade,
    handleDeleteOptionWithBranches,
    handleResetChanges,
  };
}
