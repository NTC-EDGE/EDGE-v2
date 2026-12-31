"use client";

import React, { useState, useCallback, useMemo } from "react";
import { Loader2 } from "lucide-react";
import { FormSchema, FieldType, LinkedServiceItem, ServiceVariantToolbarItem } from "./types";
import { ServiceVariantToolbar } from "./ServiceVariantToolbar";
import { collectAllFormVariants, getEffectiveLinkedServices } from "./canonicalFormServices";
import { ServiceItem, ServiceCategory } from "@/services/catalogService";
import { useCanvasSections } from "./canvas/useCanvasSections";
import { isFieldApplicableForVariant } from "./utils/variantConditionUtils";
import { getAvailableMasterFieldsForVariant } from "./utils/masterFieldUtils";
import { CanvasVersionBar, CanvasSectionsControlBar } from "./canvas/CanvasVersionAndControlsBar";
import { CanvasEmptyFormState, CanvasEmptyVariantState } from "./canvas/CanvasEmptyStates";
import { CanvasSectionCard } from "./canvas/CanvasSectionCard";
import { CanvasDialogs } from "./canvas/CanvasDialogs";

interface FormCanvasProps {
  form: FormSchema;
  baseForm?: FormSchema | null;
  savedFieldIds?: ReadonlySet<string>;
  isLoadingWorkspace?: boolean;
  selectedFieldId: string | null;
  onSelectField: (id: string | null) => void;
  onUpdateForm: (updates: Partial<FormSchema>) => void;
  onAddField: (type: FieldType, atIndex?: number) => void;
  onAddRepeatableSection?: (atIndex?: number) => void;
  onReorderFields: (fromIndex: number, toIndex: number) => void;
  onDuplicateField: (id: string) => void;
  onDeleteField: (id: string, bypassConfirm?: boolean) => void;
  onConvertFieldType?: (fieldId: string, targetType: FieldType) => void;
  onUnpackRepeater?: (repeaterFieldId: string) => void;
  onEnableRepeatableSection?: (
    sectionHeaderId: string,
    config?: {
      addButtonLabel?: string;
      minInstances?: number;
      maxInstances?: number;
    }
  ) => void;
  onConvertSectionToRepeater?: (sectionHeaderId: string) => void;
  onSwitchVersion?: (formId: string) => void; onSetActive?: () => void;
  onCreateNewVersion?: () => void; onDeleteVersion?: () => void;
  catalogServices?: ServiceItem[]; catalogCategories?: ServiceCategory[];
  apiVariants?: ServiceVariantToolbarItem[];
  onRequestFilterOptions?: () => void;
  onLinkedServicesChanged?: (services: LinkedServiceItem[]) => void;
  selectedVariant: string;
  selectedVariantId?: string | null;
  onSelectVariant: (variantName: string, variantId?: string) => void;
  isVariantEditMode: boolean; onSetVariantEditMode: (editMode: boolean) => void;
  onCustomizeVariant?: (variantName: string, variantId?: string) => void;
  onResetFromBaseForm?: () => void;
  onRevertVariantToBase?: (variantName: string, variantId?: string) => void;
  customizedVariantNames?: string[];
  onOpenMasterFieldsPicker?: () => void;
}

const VALID_FIELD_TYPES = new Set<string>([
  "text", "textarea", "number", "email", "phone", "date", "time", "select", "radio", "checkbox", "file", "repeater", "section-header", "divider"
]);
function isFieldType(val: string): val is FieldType {
  return VALID_FIELD_TYPES.has(val);
}

export function FormCanvas({
  form,
  baseForm,
  savedFieldIds,
  isLoadingWorkspace = false,
  selectedFieldId,
  onSelectField,
  onUpdateForm,
  onAddField,
  onAddRepeatableSection,
  onReorderFields,
  onDuplicateField,
  onDeleteField,
  onConvertFieldType,
  onUnpackRepeater,
  onEnableRepeatableSection,
  onConvertSectionToRepeater,
  onSwitchVersion,
  onSetActive,
  onCreateNewVersion,
  onDeleteVersion,
  catalogServices = [],
  catalogCategories = [],
  apiVariants = [],
  onRequestFilterOptions,
  onLinkedServicesChanged,
  selectedVariant,
  selectedVariantId = null,
  onSelectVariant,
  onResetFromBaseForm,
  onRevertVariantToBase,
  customizedVariantNames = [],
  onOpenMasterFieldsPicker,
}: FormCanvasProps) {
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const [isDragOverCanvas, setIsDragOverCanvas] = useState(false);
  const [isResetConfirmOpen, setIsResetConfirmOpen] = useState(false);
  const [isLinkServiceModalOpen, setIsLinkServiceModalOpen] = useState(false);
  const [sectionDeleteTarget, setSectionDeleteTarget] = useState<{
    id: string;
    title: string;
    childCount: number;
    contractRequired?: boolean;
  } | null>(null);
  const [sectionConvertTargetId, setSectionConvertTargetId] = useState<string | null>(null);
  const [fieldRepeaterTargetId, setFieldRepeaterTargetId] = useState<string | null>(null);

  const formVariants = useMemo(
    () => collectAllFormVariants(form, catalogServices, apiVariants),
    [form, catalogServices, apiVariants]
  );
  const effectiveLinkedServices = useMemo(
    () => getEffectiveLinkedServices(form, catalogServices),
    [form, catalogServices]
  );

  const {
    collapsedSectionIds,
    toggleSectionCollapse,
    collapseAllSections,
    expandAllSections,
    sectionGroups,
    displayedSectionGroups,
    applicableFieldsCount,
    sectionCount,
  } = useCanvasSections(form, selectedVariant, selectedFieldId, onSelectField);

  const baseFieldsCount = useMemo(
    () =>
      (baseForm ? baseForm.fields : form.fields).filter((f) =>
        isFieldApplicableForVariant(f, "ALL")
      ).length,
    [baseForm, form.fields]
  );

  const availableMasterFieldsCount = useMemo(() => {
    if (!selectedVariant || selectedVariant === "ALL" || !baseForm) return 0;
    const groups = getAvailableMasterFieldsForVariant(
      baseForm.fields,
      form.fields,
      selectedVariant,
      selectedVariantId
    );
    return groups.reduce((sum, g) => sum + g.items.length, 0);
  }, [baseForm, form.fields, selectedVariant, selectedVariantId]);

  const handleCanvasDragOver = useCallback((e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
    setIsDragOverCanvas(true);
  }, []);

  const handleCanvasDrop = useCallback(
    (e: React.DragEvent<HTMLDivElement>) => {
      e.preventDefault();
      setIsDragOverCanvas(false);
      const rawFieldType = e.dataTransfer.getData("fieldType");
      if (rawFieldType === "repeatable-section") {
        onAddRepeatableSection?.();
      } else if (isFieldType(rawFieldType)) {
        onAddField(rawFieldType);
      }
    },
    [onAddField, onAddRepeatableSection]
  );

  const handleFieldDrop = (e: React.DragEvent<HTMLDivElement>, toIndex: number) => {
    e.preventDefault();
    e.stopPropagation();
    setDragOverIndex(null);
    const canvasFieldId = e.dataTransfer.getData("canvasFieldId");
    const rawFieldType = e.dataTransfer.getData("fieldType");
    if (canvasFieldId) {
      const fromIndex = form.fields.findIndex((f) => f.id === canvasFieldId);
      if (fromIndex >= 0 && fromIndex !== toIndex) onReorderFields(fromIndex, toIndex);
    } else if (rawFieldType === "repeatable-section") {
      onAddRepeatableSection?.(toIndex);
    } else if (isFieldType(rawFieldType)) {
      onAddField(rawFieldType, toIndex);
    }
  };

  return (
    <div className="h-full flex flex-col overflow-hidden bg-slate-100 dark:bg-slate-950" onClick={() => onSelectField(null)}>
      <div className="flex-1 overflow-y-auto">
        <div className="w-full max-w-[1600px] mx-auto py-6 px-6 lg:px-10 min-h-full">
          <CanvasVersionBar
            form={form}
            selectedVariant={selectedVariant}
            linkedVariantsCount={form.linkedVariantsCount ?? formVariants.length}
            onSwitchVersion={onSwitchVersion}
            onSetActive={onSetActive}
            onCreateNewVersion={onCreateNewVersion}
            onDeleteVersion={onDeleteVersion}
          />
          <ServiceVariantToolbar
            variants={formVariants}
            selectedVariant={selectedVariant}
            selectedVariantId={selectedVariantId}
            onSelectVariant={onSelectVariant}
            onOpenLinkServiceModal={() => {
              onRequestFilterOptions?.();
              setIsLinkServiceModalOpen(true);
            }}
            totalFieldsCount={baseFieldsCount}
            applicableFieldsCount={applicableFieldsCount}
            linkedServicesCount={effectiveLinkedServices.length}
            customizedVariantNames={customizedVariantNames}
            customizedVariantIds={baseForm?.customizedVariantIds ?? form.customizedVariantIds}
            onRevertVariantToBase={onRevertVariantToBase}
          />
          <CanvasSectionsControlBar
            sectionCount={sectionCount}
            totalFieldsCount={baseFieldsCount}
            applicableFieldsCount={applicableFieldsCount}
            selectedVariant={selectedVariant}
            hasSections={sectionGroups.length > 0}
            onCollapseAll={collapseAllSections}
            onExpandAll={expandAllSections}
            onOpenResetConfirm={() => setIsResetConfirmOpen(true)}
            canResetVariant={Boolean(onResetFromBaseForm)}
            availableMasterFieldsCount={availableMasterFieldsCount}
            onOpenMasterFieldsPicker={onOpenMasterFieldsPicker}
          />
          {isLoadingWorkspace ? (
            <div className="py-24 flex flex-col items-center justify-center rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm">
              <Loader2 className="w-8 h-8 text-indigo-500 animate-spin mb-3" />
              <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                Loading Form Workspace &amp; Service Variants…
              </p>
            </div>
          ) : form.fields.length === 0 ? (
            <CanvasEmptyFormState isDragOverCanvas={isDragOverCanvas} onDragOver={handleCanvasDragOver} onDragLeave={() => setIsDragOverCanvas(false)} onDrop={handleCanvasDrop} />
          ) : displayedSectionGroups.length === 0 ? (
            <CanvasEmptyVariantState selectedVariant={selectedVariant} onSelectVariant={onSelectVariant} />
          ) : (
            <div onDragOver={handleCanvasDragOver} onDragLeave={() => setIsDragOverCanvas(false)} onDrop={handleCanvasDrop} className="space-y-6">
              {displayedSectionGroups.map((group) => (
                <CanvasSectionCard
                  key={group.id}
                  group={group}
                  allFields={form.fields}
                  formVariants={formVariants}
                  savedFieldIds={savedFieldIds}
                  isCollapsed={collapsedSectionIds.has(group.id)}
                  selectedFieldId={selectedFieldId}
                  dragOverIndex={dragOverIndex}
                  selectedVariant={selectedVariant}
                  isReadOnly={false}
                  onToggleCollapse={toggleSectionCollapse}
                  onSelectField={onSelectField}
                  onDuplicateField={onDuplicateField}
                  onDeleteField={onDeleteField}
                  onToggleFieldRepeater={
                    onConvertFieldType || onUnpackRepeater
                      ? (fieldId) => setFieldRepeaterTargetId(fieldId)
                      : undefined
                  }
                  onRequestDeleteSection={setSectionDeleteTarget}
                  onConvertSectionToRepeater={
                    onConvertSectionToRepeater || onEnableRepeatableSection
                      ? (sectionId) => setSectionConvertTargetId(sectionId)
                      : undefined
                  }
                  onFieldDragStart={(e, id) => { e.dataTransfer.setData("canvasFieldId", id); e.dataTransfer.effectAllowed = "move"; }}
                  onFieldDragOver={(e, idx) => { e.preventDefault(); e.stopPropagation(); setDragOverIndex(idx); }}
                  onFieldDrop={handleFieldDrop}
                  onSetDragOverIndex={setDragOverIndex}
                />
              ))}
              <div
                onDragOver={(e) => { e.preventDefault(); setDragOverIndex(form.fields.length); }}
                onDrop={(e) => handleFieldDrop(e, form.fields.length)}
                onDragEnd={() => setDragOverIndex(null)}
                className={`h-12 rounded-2xl border-2 border-dashed transition-all flex items-center justify-center text-xs font-semibold ${
                  dragOverIndex === form.fields.length
                    ? "border-indigo-500 bg-indigo-50 dark:bg-indigo-950/20 text-indigo-600"
                    : "border-slate-300 dark:border-slate-700 text-slate-400 hover:border-indigo-400 hover:text-indigo-600"
                }`}
              >
                + Drop new field or section at the end
              </div>
            </div>
          )}
        </div>
      </div>

      <CanvasDialogs
        form={form}
        catalogServices={catalogServices}
        catalogCategories={catalogCategories}
        selectedVariant={selectedVariant}
        isLinkServiceModalOpen={isLinkServiceModalOpen}
        onCloseLinkServiceModal={() => setIsLinkServiceModalOpen(false)}
        onSaveLinkedServices={(services: LinkedServiceItem[], variants?: string[]) => {
          onUpdateForm({ linkedServices: services, linkedVariants: variants });
          onLinkedServicesChanged?.(services);
        }}
        isResetConfirmOpen={isResetConfirmOpen}
        onCloseResetConfirm={() => setIsResetConfirmOpen(false)}
        onResetFromBaseForm={onResetFromBaseForm}
        sectionDeleteTarget={sectionDeleteTarget}
        onCloseSectionDelete={() => setSectionDeleteTarget(null)}
        onDeleteField={onDeleteField}
        sectionConvertTargetId={sectionConvertTargetId}
        onCloseSectionConvert={() => setSectionConvertTargetId(null)}
        onConfirmEnableRepeatableSection={(sectionId, cfg) => {
          onEnableRepeatableSection?.(sectionId, cfg);
          setSectionConvertTargetId(null);
        }}
        onConfirmDisableRepeatableSection={(sectionId) => {
          onUpdateForm({
            fields: form.fields.map((f) =>
              f.id === sectionId ? { ...f, repeatConfig: undefined } : f
            ),
          });
          setSectionConvertTargetId(null);
        }}
        fieldRepeaterTargetId={fieldRepeaterTargetId}
        onCloseFieldRepeater={() => setFieldRepeaterTargetId(null)}
        onConfirmConvertFieldToRepeater={(fieldId) => {
          onConvertFieldType?.(fieldId, "repeater");
          setFieldRepeaterTargetId(null);
        }}
        onConfirmUnpackFieldRepeater={(fieldId) => {
          onUnpackRepeater?.(fieldId);
          setFieldRepeaterTargetId(null);
        }}
      />
    </div>
  );
}
