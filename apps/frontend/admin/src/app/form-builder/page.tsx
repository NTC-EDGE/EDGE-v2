"use client";

import React, { useState, useEffect, useRef, useMemo, Suspense } from "react";
import { Loader2 } from "lucide-react";
import { FormSchema, ServiceVariantToolbarItem } from "@/components/form-builder/types";
import { ServiceItem } from "@/services/catalogService";
import {
  extractSavedFieldIds,
  findMatchingVariant,
  resolveFieldForVariant,
} from "@/components/form-builder/utils/variantConditionUtils";
import { FormExportScope } from "@/services/formBuilderService";
import { ExportFormsDialog } from "@/components/form-builder/ExportFormsDialog";
import { ImportFormsDialog } from "@/components/form-builder/ImportFormsDialog";
import { ToastMessage } from "@/components/ui/toast-notification";
import { useFormBuilderCatalogAndList } from "@/components/form-builder/page/useFormBuilderCatalogAndList";
import { useFormPersistenceAndLifecycle } from "@/components/form-builder/page/useFormPersistenceAndLifecycle";
import { useFormSaveAndNavigation, PendingNavState } from "@/components/form-builder/page/useFormSaveAndNavigation";
import { useBuilderFieldActions, BlockedDeletionNotice } from "@/components/form-builder/page/useBuilderFieldActions";
import { FormBuilderWorkspaceView } from "@/components/form-builder/page/FormBuilderWorkspaceView";
import { FormBuilderListView } from "@/components/form-builder/page/FormBuilderListView";

function FormBuilderContent() {
  const [view, setView] = useState<"list" | "builder">("list");
  const [activeForm, setActiveForm] = useState<FormSchema | null>(null);
  const [selectedFieldId, setSelectedFieldId] = useState<string | null>(null);
  const [isCreateDialogOpen, setIsCreateDialogOpen] = useState(false);
  const [previewForm, setPreviewForm] = useState<FormSchema | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<FormSchema | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isLoadingWorkspace, setIsLoadingWorkspace] = useState(false);
  const [shouldLoadFilterOptions, setShouldLoadFilterOptions] = useState(false);
  const [workspaceVariants, setWorkspaceVariants] = useState<ServiceVariantToolbarItem[]>([]);
  const [workspaceServices, setWorkspaceServices] = useState<ServiceItem[]>([]);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [isDirty, setIsDirty] = useState(false);
  const [isUnsavedDialogOpen, setIsUnsavedDialogOpen] = useState(false);
  const [isSaveConfirmOpen, setIsSaveConfirmOpen] = useState(false);
  const [isLeftPanelOpen, setIsLeftPanelOpen] = useState(true);
  const [isRightPanelOpen, setIsRightPanelOpen] = useState(true);

  useEffect(() => {
    if (typeof window !== "undefined" && window.innerWidth < 1024) {
      setIsLeftPanelOpen(false);
      setIsRightPanelOpen(false);
    }
  }, []);
  const [masterBaseForm, setMasterBaseForm] = useState<FormSchema | null>(null);
  const [selectedVariant, setSelectedVariant] = useState<string>("ALL");
  const [selectedVariantId, setSelectedVariantId] = useState<string | null>(null);
  const [isVariantEditMode, setIsVariantEditMode] = useState<boolean>(false);
  const [pendingNav, setPendingNav] = useState<PendingNavState>(null);
  const [blockedDeletion, setBlockedDeletion] = useState<BlockedDeletionNotice | null>(null);
  const [isImportDialogOpen, setIsImportDialogOpen] = useState(false);
  const [exportDialogState, setExportDialogState] = useState<{
    open: boolean;
    scope: FormExportScope;
    formId?: string;
    serviceId?: string;
    variantId?: string;
  }>({ open: false, scope: "all" });
  const originalFormRef = useRef<string | null>(null);

  const catalog = useFormBuilderCatalogAndList({
    view,
    activeForm,
    workspaceVariants,
    workspaceServices,
    shouldLoadFilterOptions,
  });

  const { data: globalFieldKeysRes } = catalog.formService.useGlobalFieldKeys(view === "builder");
  const globalFieldKeyMap = useMemo(() => {
    const map = new Map<string, string>();
    const entries = globalFieldKeysRes?.data;
    if (Array.isArray(entries)) {
      for (const entry of entries) {
        if (typeof entry.fieldKey === "string" && entry.fieldKey.trim().length > 0) {
          map.set(entry.fieldKey.trim().toLowerCase(), entry.fieldId);
        }
      }
    }
    return map;
  }, [globalFieldKeysRes]);

  const lifecycle = useFormPersistenceAndLifecycle({
    activeForm,
    masterBaseForm,
    setActiveForm,
    setMasterBaseForm,
    setWorkspaceVariants,
    setWorkspaceServices,
    setIsLoadingWorkspace,
    setSelectedFieldId,
    selectedVariant,
    setSelectedVariant,
    selectedVariantId,
    setSelectedVariantId,
    setIsVariantEditMode,
    setIsDirty,
    setView,
    setPreviewForm,
    setIsCreateDialogOpen,
    deleteTarget,
    setDeleteTarget,
    setToast,
    originalFormRef,
    backendForms: catalog.backendForms,
    backendServiceVariants: catalog.backendServiceVariants,
    currentFormVariants: catalog.currentFormVariants,
    formService: catalog.formService,
    catalogService: catalog.catalogService,
    mutate: catalog.mutate,
  });

  const fieldActions = useBuilderFieldActions({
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
    allVariantNames: catalog.allVariantNames,
    currentFormVariants: catalog.currentFormVariants,
    originalFormRef,
    masterBaseForm,
    backendServiceVariants: catalog.backendServiceVariants,
    formService: catalog.formService,
    mutate: catalog.mutate,
    setPendingNav,
    setIsUnsavedDialogOpen,
    setBlockedDeletion,
    isDirty,
    globalFieldKeyMap,
  });

  const saveNav = useFormSaveAndNavigation({
    activeForm,
    setActiveForm,
    setMasterBaseForm,
    setSelectedFieldId,
    setIsDirty,
    setIsSaving,
    setIsSaveConfirmOpen,
    setIsUnsavedDialogOpen,
    pendingNav,
    setPendingNav,
    setView,
    setToast,
    originalFormRef,
    formService: catalog.formService,
    mutate: catalog.mutate,
    executeSelectVariant: fieldActions.executeSelectVariant,
    executeSwitchVersion: lifecycle.executeSwitchVersion,
    handleSetActive: lifecycle.handleSetActive,
    selectedVariant,
    selectedVariantId,
    backendServiceVariants: catalog.backendServiceVariants,
    currentFormVariants: catalog.currentFormVariants,
    customizedVariantNames: catalog.customizedVariantNames,
    masterBaseForm,
    globalFieldKeyMap,
  });

  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (view === "builder" && isDirty) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [view, isDirty]);

  const savedFieldIds = useMemo(
    () => extractSavedFieldIds(originalFormRef.current),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [activeForm, isDirty]
  );

  const rawSelectedField = activeForm?.fields.find((f) => f.id === selectedFieldId) ?? null;
  const selectedField = rawSelectedField
    ? activeForm?.serviceVariantId
      ? rawSelectedField
      : resolveFieldForVariant(rawSelectedField, selectedVariant, selectedVariantId)
    : null;

  const handleOpenWorkspaceExport = () => {
    setShouldLoadFilterOptions(true);
    if (selectedVariant && selectedVariant !== "ALL") {
      const matched = findMatchingVariant(
        catalog.backendServiceVariants,
        selectedVariant,
        selectedVariantId
      );
      if (matched && !matched.id.startsWith("var-") && !matched.id.startsWith("default-")) {
        setExportDialogState({
          open: true,
          scope: "variant",
          formId: activeForm?.id,
          serviceId: matched.serviceId || activeForm?.serviceId,
          variantId: matched.id,
        });
        return;
      }
    }
    setExportDialogState({
      open: true,
      scope: "form",
      formId: activeForm?.id,
      serviceId: activeForm?.serviceId,
    });
  };

  if (view === "builder" && activeForm) {
    return (
      <>
        <FormBuilderWorkspaceView
          activeForm={activeForm}
          masterBaseForm={masterBaseForm}
          savedFieldIds={savedFieldIds}
          isLoadingWorkspace={isLoadingWorkspace}
          selectedField={selectedField}
          selectedFieldId={selectedFieldId}
          selectedVariant={selectedVariant}
          selectedVariantId={selectedVariantId}
          isVariantEditMode={isVariantEditMode}
          isLeftPanelOpen={isLeftPanelOpen}
          isRightPanelOpen={isRightPanelOpen}
          isSaving={isSaving}
          isDirty={isDirty}
          isSaveConfirmOpen={isSaveConfirmOpen}
          isUnsavedDialogOpen={isUnsavedDialogOpen}
          isPropagationDialogOpen={saveNav.isPropagationDialogOpen}
          propagationImpact={saveNav.propagationImpact}
          saveChangeSummary={saveNav.saveChangeSummary}
          blockedDeletion={blockedDeletion}
          deleteTarget={deleteTarget}
          previewForm={previewForm}
          toast={toast}
          services={catalog.services}
          categories={catalog.categories}
          backendServiceVariants={catalog.backendServiceVariants}
          currentFormVariants={catalog.currentFormVariants}
          customizedVariantNames={catalog.customizedVariantNames}
          onRequestFilterOptions={() => setShouldLoadFilterOptions(true)}
          onLinkedServicesChanged={(svcs) => void lifecycle.handleLinkedServicesChanged(svcs)}
          onCloseToast={() => setToast(null)}
          onBackToList={() => saveNav.handleBackToList(isDirty)}
          onSelectField={fieldActions.handleSelectField}
          onSetLeftPanelOpen={setIsLeftPanelOpen}
          onSetRightPanelOpen={setIsRightPanelOpen}
          onSetVariantEditMode={setIsVariantEditMode}
          onSetSaveConfirmOpen={setIsSaveConfirmOpen}
          onOpenSaveFlow={saveNav.handleOpenSaveFlow}
          onClosePropagationDialog={() => {
            saveNav.setIsPropagationDialogOpen(false);
            setPendingNav(null);
          }}
          onConfirmPropagationSave={saveNav.handleConfirmPropagationSave}
          onCloseBlockedDeletion={() => setBlockedDeletion(null)}
          onSetUnsavedDialogOpen={setIsUnsavedDialogOpen}
          onSetDeleteTarget={setDeleteTarget}
          onSetPreviewForm={setPreviewForm}
          onUpdateForm={fieldActions.handleUpdateForm}
          onAddField={fieldActions.handleAddField}
          onAddMasterField={fieldActions.handleAddFieldFromMaster}
          onAddMasterSection={fieldActions.handleAddSectionFromMaster}
          onAddRepeatableSection={fieldActions.handleAddRepeatableSection}
          onReorderFields={fieldActions.handleReorderFields}
          onDuplicateField={fieldActions.handleDuplicateField}
          onDeleteField={fieldActions.handleDeleteField}
          onForceDeleteField={(id) => fieldActions.handleDeleteField(id, true)}
          onUpdateField={fieldActions.handleUpdateField}
          pendingMasterDelete={fieldActions.pendingMasterDelete}
          onConfirmMasterDelete={fieldActions.confirmPendingMasterDelete}
          onCancelMasterDelete={fieldActions.cancelPendingMasterDelete}
          onConvertFieldType={fieldActions.handleConvertFieldType}
          onEnableRepeatableSection={fieldActions.handleEnableRepeatableSection}
          onConvertSectionToRepeater={fieldActions.handleConvertSectionToRepeater}
          onUnpackRepeater={fieldActions.handleUnpackRepeater}
          optionBranchActions={{
            onAddFieldForOption: fieldActions.handleAddFieldForOption,
            onAddSectionForOption: fieldActions.handleAddSectionForOption,
            onAddFieldInsideSection: fieldActions.handleAddFieldInsideSection,
            onLinkExistingItemToOption: fieldActions.handleLinkExistingItemToOption,
            onUnlinkItemFromOption: fieldActions.handleUnlinkItemFromOption,
            onDeleteBranchItem: fieldActions.handleDeleteField,
            onRenameOptionCascade: fieldActions.handleRenameOptionCascade,
            onDeleteOptionWithBranches: fieldActions.handleDeleteOptionWithBranches,
          }}
          onSwitchVersion={(id) => void saveNav.handleSwitchVersion(id, isDirty)}
          onSetActiveCurrent={() => saveNav.handleSetActiveCurrent(isDirty)}
          onDuplicateForm={lifecycle.handleDuplicateForm}
          onSelectVariant={fieldActions.handleSelectVariant}
          onCustomizeVariant={fieldActions.handleCustomizeVariant}
          onResetFromBaseForm={fieldActions.handleResetFromBaseForm}
          onRevertVariantToBase={fieldActions.handleRevertVariantToBase}
          onResetChanges={fieldActions.handleResetChanges}
          onManualSave={saveNav.handleManualSave}
          onSaveAndExit={saveNav.handleSaveAndExit}
          onDiscardAndExit={saveNav.handleDiscardAndExit}
          onDeleteFormConfirm={lifecycle.handleDeleteFormConfirm}
          globalFieldKeyMap={globalFieldKeyMap}
          onOpenExport={handleOpenWorkspaceExport}
        />

        <ExportFormsDialog
          open={exportDialogState.open}
          onClose={() => setExportDialogState((prev) => ({ ...prev, open: false }))}
          forms={catalog.forms.length > 0 ? catalog.forms : [activeForm]}
          services={catalog.services}
          initialScope={exportDialogState.scope}
          initialFormId={exportDialogState.formId}
          initialServiceId={exportDialogState.serviceId}
          initialVariantId={exportDialogState.variantId}
          workspaceVariants={catalog.backendServiceVariants}
          onExportSuccess={(msg) => setToast({ message: msg, type: "success" })}
          onExportError={(msg) => setToast({ message: msg, type: "error" })}
        />
      </>
    );
  }

  return (
    <>
      <FormBuilderListView
        forms={catalog.forms}
        resolvedTotalCount={catalog.resolvedTotalCount}
        searchTerm={catalog.searchTerm}
        selectedCategoryId={catalog.selectedCategoryId}
        selectedServiceId={catalog.selectedServiceId}
        statusFilter={catalog.statusFilter}
        categories={catalog.categories}
        services={catalog.services}
        currentPage={catalog.currentPage}
        pageSize={catalog.pageSize}
        loadingForms={catalog.loadingForms}
        formsError={catalog.formsError}
        isCreateDialogOpen={isCreateDialogOpen}
        deleteTarget={deleteTarget}
        previewForm={previewForm}
        toast={toast}
        onCloseToast={() => setToast(null)}
        onEdit={(form) => void lifecycle.handleOpenEditor(form)}
        onPreview={lifecycle.handleOpenPreview}
        onDuplicate={lifecycle.handleDuplicateForm}
        onDelete={(form) => setDeleteTarget(form)}
        onSetActive={lifecycle.handleSetActive}
        onSetCreateDialogOpen={setIsCreateDialogOpen}
        onCreateNew={lifecycle.handleCreateNew}
        onSearchChange={(term) => {
          catalog.setSearchTerm(term);
          catalog.setCurrentPage(1);
        }}
        onCategoryChange={(catId) => {
          catalog.setSelectedCategoryId(catId);
          catalog.setCurrentPage(1);
        }}
        onServiceChange={(svcId) => {
          catalog.setSelectedServiceId(svcId);
          catalog.setCurrentPage(1);
        }}
        onStatusFilterChange={(nextStatus) => {
          catalog.setStatusFilter(nextStatus);
          catalog.setCurrentPage(1);
        }}
        onPageChange={catalog.setCurrentPage}
        onPageSizeChange={(newSize) => {
          catalog.setPageSize(newSize);
          catalog.setCurrentPage(1);
        }}
        onRetry={() => void catalog.mutate()}
        onRequestFilterOptions={() => setShouldLoadFilterOptions(true)}
        onSetDeleteTarget={setDeleteTarget}
        onDeleteFormConfirm={lifecycle.handleDeleteFormConfirm}
        onSetPreviewForm={setPreviewForm}
        onOpenExport={() =>
          setExportDialogState({
            open: true,
            scope: catalog.selectedServiceId ? "service" : "all",
            serviceId: catalog.selectedServiceId || undefined,
          })
        }
        onOpenImport={() => setIsImportDialogOpen(true)}
      />

      <ExportFormsDialog
        open={exportDialogState.open}
        onClose={() => setExportDialogState((prev) => ({ ...prev, open: false }))}
        forms={catalog.forms}
        services={catalog.services}
        initialScope={exportDialogState.scope}
        initialFormId={exportDialogState.formId}
        initialServiceId={exportDialogState.serviceId}
        initialVariantId={exportDialogState.variantId}
        onExportSuccess={(msg) => setToast({ message: msg, type: "success" })}
        onExportError={(msg) => setToast({ message: msg, type: "error" })}
      />

      <ImportFormsDialog
        open={isImportDialogOpen}
        onClose={() => setIsImportDialogOpen(false)}
        services={catalog.services}
        onImportComplete={async (res) => {
          await catalog.mutate();
          const summary = `Imported ${res.importedCount} ${res.importedCount === 1 ? "form" : "forms"} (${res.totalFieldsReused} fields reused, ${res.totalFieldsCreated} new)${
            res.skippedCount > 0 ? ` · ${res.skippedCount} skipped` : ""
          }.`;
          setToast({ message: summary, type: "success" });
        }}
      />
    </>
  );
}

export default function FormBuilderPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-[400px] flex items-center justify-center">
          <div className="flex flex-col items-center gap-3">
            <Loader2 className="h-8 w-8 text-indigo-500 animate-spin" />
            <p className="text-xs text-slate-500">Loading Form Builder…</p>
          </div>
        </div>
      }
    >
      <FormBuilderContent />
    </Suspense>
  );
}
