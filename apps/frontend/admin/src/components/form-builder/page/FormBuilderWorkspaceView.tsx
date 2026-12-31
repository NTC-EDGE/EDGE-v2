"use client";

import React, { useState, useEffect } from "react";
import { ShieldAlert, X, ArrowRight, Trash2, CheckCircle2 } from "lucide-react";
import { FormSchema, FormField, FieldType, ServiceVariantToolbarItem, SharedChangesImpact } from "../types";
import { ServiceCategory, ServiceItem } from "@/services/catalogService";
import { FieldPalette } from "../FieldPalette";
import { FieldEditor } from "../FieldEditor";
import { OptionBranchActionCallbacks } from "../field-editor/FieldOptionsEditor";
import { FormCanvas } from "../FormCanvas";
import { FormPreviewModal } from "../FormPreviewModal";
import { UnsavedChangesDialog } from "../UnsavedChangesDialog";
import { VariantPropagationDialog } from "../canvas/VariantPropagationDialog";
import {
  VersionActionConfirmDialog,
  PendingVersionAction,
} from "../canvas/VersionActionConfirmDialog";
import {
  BlockedDeletionNotice,
  PendingMasterDelete,
} from "./useBuilderFieldActions";
import { ConfirmActionDialog } from "@/components/ui/confirm-action-dialog";
import { ToastNotification, ToastMessage } from "@/components/ui/toast-notification";
import { BuilderTopToolbar } from "./BuilderTopToolbar";

export function FormBuilderWorkspaceView(props: {
  activeForm: FormSchema;
  masterBaseForm: FormSchema | null;
  savedFieldIds?: ReadonlySet<string>;
  isLoadingWorkspace?: boolean;
  selectedField: FormField | null;
  selectedFieldId: string | null;
  selectedVariant: string;
  selectedVariantId?: string | null;
  isVariantEditMode: boolean;
  isLeftPanelOpen: boolean;
  isRightPanelOpen: boolean;
  isSaving: boolean;
  isDirty: boolean;
  isSaveConfirmOpen: boolean;
  isUnsavedDialogOpen: boolean;
  isPropagationDialogOpen: boolean;
  propagationImpact: SharedChangesImpact | null;
  saveChangeSummary?: string[];
  blockedDeletion: BlockedDeletionNotice | null;
  deleteTarget: FormSchema | null;
  previewForm: FormSchema | null;
  toast: ToastMessage | null;
  services: ServiceItem[];
  categories: ServiceCategory[];
  backendServiceVariants: ServiceVariantToolbarItem[];
  currentFormVariants: ServiceVariantToolbarItem[];
  customizedVariantNames: string[];
  onRequestFilterOptions?: () => void;
  onLinkedServicesChanged?: (services: import("../types").LinkedServiceItem[]) => void;
  onCloseToast: () => void;
  onBackToList: () => void;
  onSelectField: (id: string | null) => void;
  onSetLeftPanelOpen: React.Dispatch<React.SetStateAction<boolean>>;
  onSetRightPanelOpen: React.Dispatch<React.SetStateAction<boolean>>;
  onSetVariantEditMode: (mode: boolean) => void;
  onSetSaveConfirmOpen: (open: boolean) => void;
  onOpenSaveFlow: () => void;
  onClosePropagationDialog: () => void;
  onConfirmPropagationSave: (propagateToCustomizedVariants: boolean) => void;
  onCloseBlockedDeletion: () => void;
  onSetUnsavedDialogOpen: (open: boolean) => void;
  onSetDeleteTarget: (target: FormSchema | null) => void;
  onSetPreviewForm: (form: FormSchema | null) => void;
  onUpdateForm: (updates: Partial<FormSchema>) => void;
  onAddField: (type: FieldType, atIndex?: number) => void;
  onAddMasterField?: (masterFieldId: string) => void;
  onAddMasterSection?: (sectionHeaderId: string) => void;
  onAddRepeatableSection?: (atIndex?: number) => void;
  onReorderFields: (from: number, to: number) => void;
  onDuplicateField: (id: string) => void;
  onDeleteField: (id: string, bypassConfirm?: boolean) => void;
  onForceDeleteField?: (id: string) => void;
  onUpdateField: (updates: Partial<FormField>) => void;
  pendingMasterDelete?: PendingMasterDelete | null;
  onConfirmMasterDelete?: () => void;
  onCancelMasterDelete?: () => void;
  onConvertFieldType?: (fieldId: string, targetType: FieldType) => void;
  onEnableRepeatableSection?: (
    sectionHeaderId: string,
    config?: {
      addButtonLabel?: string;
      minInstances?: number;
      maxInstances?: number;
    }
  ) => void;
  onConvertSectionToRepeater?: (sectionHeaderId: string) => void;
  onUnpackRepeater?: (repeaterFieldId: string) => void;
  optionBranchActions?: OptionBranchActionCallbacks;
  onSwitchVersion: (id: string) => Promise<void> | void;
  onSetActiveCurrent: () => Promise<void> | void;
  onDuplicateForm: (form: FormSchema) => Promise<void> | void;
  onSelectVariant: (variant: string, variantId?: string) => void;
  onCustomizeVariant: (variant: string, variantId?: string) => void;
  onResetFromBaseForm: () => void;
  onRevertVariantToBase: (variant: string, variantId?: string) => void;
  onResetChanges: () => void;
  onManualSave: () => void;
  onSaveAndExit: () => void;
  onDiscardAndExit: () => void;
  onDeleteFormConfirm: () => void;
  globalFieldKeyMap?: ReadonlyMap<string, string>;
  onOpenExport?: () => void;
}) {
  const {
    activeForm,
    masterBaseForm,
    selectedField,
    selectedFieldId,
    selectedVariant,
    selectedVariantId = null,
    isVariantEditMode,
    isLeftPanelOpen,
    isRightPanelOpen,
    isSaving,
    isDirty,
    isSaveConfirmOpen,
    isUnsavedDialogOpen,
    deleteTarget,
    previewForm,
    toast,
  } = props;

  const [pendingVersionAction, setPendingVersionAction] = useState<PendingVersionAction>(null);
  const [isVersionActionProcessing, setIsVersionActionProcessing] = useState(false);
  const [confirmForceDelete, setConfirmForceDelete] = useState(false);
  const [requestedPaletteTab, setRequestedPaletteTab] = useState<{
    tab: "components" | "master";
    seq: number;
  } | null>(null);

  const handleOpenMasterFieldsPicker = () => {
    props.onSetLeftPanelOpen(true);
    if (typeof window !== "undefined" && window.innerWidth < 1024) {
      props.onSetRightPanelOpen(false);
    }
    setRequestedPaletteTab((prev) => ({ tab: "master", seq: (prev?.seq ?? 0) + 1 }));
  };

  useEffect(() => {
    setConfirmForceDelete(false);
  }, [props.blockedDeletion]);

  const isCurrentVersionLive = Boolean(activeForm.isActive ?? activeForm.isPublished);
  const currentEditorVersion = activeForm.version || "1.0";
  const linkedVariantsCount = activeForm.linkedVariantsCount ?? props.currentFormVariants.length;

  const requestActivateVersion = () => {
    const currentLive = (activeForm.availableVersions ?? []).find(
      (v) => v.isActive && v.formId !== activeForm.id
    );
    setPendingVersionAction({
      kind: "activate",
      targetVersion: currentEditorVersion,
      currentActiveVersion: currentLive?.version,
    });
  };

  const requestSwitchVersion = (targetFormId: string) => {
    if (targetFormId === activeForm.id) return;
    if (isDirty) {
      // UnsavedChangesDialog handles Save & Switch / Discard & Switch when dirty
      void props.onSwitchVersion(targetFormId);
      return;
    }
    const targetVerObj = (activeForm.availableVersions ?? []).find(
      (v) => v.formId === targetFormId
    );
    setPendingVersionAction({
      kind: "switch",
      targetFormId,
      targetVersion: targetVerObj?.version || "1.0",
      targetIsActive: Boolean(targetVerObj?.isActive),
    });
  };

  const requestCreateNewVersion = () => {
    const curVer = activeForm.version || "1.0";
    const allNums = (activeForm.availableVersions ?? [])
      .map((v) => parseFloat(v.version))
      .filter((n) => !isNaN(n));
    const curNum = parseFloat(curVer);
    if (!isNaN(curNum)) allNums.push(curNum);
    const maxVer = allNums.length > 0 ? Math.max(...allNums) : NaN;
    const nextVer = !isNaN(maxVer) ? `${(Math.floor(maxVer) + 1).toFixed(1)}` : `${curVer}-copy`;

    setPendingVersionAction({
      kind: "create",
      sourceVersion: curVer,
      nextVersion: nextVer,
    });
  };

  const handleConfirmVersionAction = async () => {
    if (!pendingVersionAction) return;
    const action = pendingVersionAction;
    setIsVersionActionProcessing(true);
    try {
      if (action.kind === "activate") {
        await props.onSetActiveCurrent();
      } else if (action.kind === "switch") {
        await props.onSwitchVersion(action.targetFormId);
      } else if (action.kind === "create") {
        await props.onDuplicateForm(activeForm);
      }
    } finally {
      setIsVersionActionProcessing(false);
      setPendingVersionAction(null);
    }
  };

  return (
    <div className="fixed inset-0 flex flex-col bg-slate-100 dark:bg-slate-950 z-40">
      <ToastNotification toast={toast} onClose={props.onCloseToast} />
      <BuilderTopToolbar
        activeForm={activeForm}
        selectedVariant={selectedVariant}
        isLeftPanelOpen={isLeftPanelOpen}
        isRightPanelOpen={isRightPanelOpen}
        isSaving={isSaving}
        isDirty={isDirty}
        onBackToList={props.onBackToList}
        onInspectFormOverview={() => {
          props.onSelectField(null);
          props.onSetRightPanelOpen(true);
        }}
        onToggleLeftPanel={() => {
          props.onSetLeftPanelOpen((p) => {
            const next = !p;
            if (next && typeof window !== "undefined" && window.innerWidth < 1024) {
              props.onSetRightPanelOpen(false);
            }
            return next;
          });
        }}
        onToggleRightPanel={() => {
          props.onSetRightPanelOpen((p) => {
            const next = !p;
            if (next && typeof window !== "undefined" && window.innerWidth < 1024) {
              props.onSetLeftPanelOpen(false);
            }
            return next;
          });
        }}
        onResetChanges={props.onResetChanges}
        onOpenSaveConfirm={props.onOpenSaveFlow}
        onPreview={() => props.onSetPreviewForm(activeForm)}
        onOpenExport={props.onOpenExport}
      />

      <div className="relative flex flex-1 overflow-hidden">
        {(isLeftPanelOpen || isRightPanelOpen) && (
          <div
            className="fixed inset-0 z-30 bg-black/40 backdrop-blur-[1px] lg:hidden"
            onClick={() => {
              props.onSetLeftPanelOpen(false);
              props.onSetRightPanelOpen(false);
            }}
            aria-hidden="true"
          />
        )}

        {isLeftPanelOpen && (
          <div className="fixed inset-y-0 left-0 z-40 w-72 max-w-[85vw] flex flex-col bg-white dark:bg-slate-900 shadow-2xl lg:static lg:inset-auto lg:z-auto lg:w-64 xl:w-72 2xl:w-80 lg:max-w-none lg:shadow-none flex-shrink-0 overflow-hidden transition-all duration-200">
            <div className="flex lg:hidden items-center justify-between px-3 py-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 shrink-0">
              <span className="text-xs font-bold text-slate-700 dark:text-slate-200">Field Palette</span>
              <button
                type="button"
                onClick={() => props.onSetLeftPanelOpen(false)}
                className="p-1 rounded-lg text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-800"
                aria-label="Close Field Palette"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 min-h-0 overflow-hidden">
              <FieldPalette
                onAddField={props.onAddField}
                onAddRepeatableSection={props.onAddRepeatableSection}
                selectedVariant={selectedVariant}
                selectedVariantId={selectedVariantId}
                masterFields={masterBaseForm?.fields ?? []}
                activeFields={activeForm.fields}
                onAddMasterField={props.onAddMasterField}
                onAddMasterSection={props.onAddMasterSection}
                requestedTab={requestedPaletteTab}
                disabled={false}
              />
            </div>
          </div>
        )}

        <div className="flex-1 w-full min-w-0 overflow-hidden">
          <FormCanvas
            form={activeForm}
            baseForm={masterBaseForm}
            savedFieldIds={props.savedFieldIds}
            isLoadingWorkspace={props.isLoadingWorkspace}
            catalogServices={props.services}
            catalogCategories={props.categories}
            apiVariants={props.backendServiceVariants}
            onRequestFilterOptions={props.onRequestFilterOptions}
            onLinkedServicesChanged={props.onLinkedServicesChanged}
            selectedFieldId={selectedFieldId}
            onSelectField={(fieldId) => {
              props.onSelectField(fieldId);
              if (fieldId !== null) {
                props.onSetRightPanelOpen(true);
                if (typeof window !== "undefined" && window.innerWidth < 1024) {
                  props.onSetLeftPanelOpen(false);
                }
              }
            }}
            onUpdateForm={props.onUpdateForm}
            onAddField={props.onAddField}
            onAddRepeatableSection={props.onAddRepeatableSection}
            onReorderFields={props.onReorderFields}
            onDuplicateField={props.onDuplicateField}
            onDeleteField={props.onDeleteField}
            onConvertFieldType={props.onConvertFieldType}
            onUnpackRepeater={props.onUnpackRepeater}
            onEnableRepeatableSection={props.onEnableRepeatableSection}
            onConvertSectionToRepeater={props.onConvertSectionToRepeater}
            onSwitchVersion={requestSwitchVersion}
            onSetActive={requestActivateVersion}
            onCreateNewVersion={requestCreateNewVersion}
            onDeleteVersion={() => props.onSetDeleteTarget(activeForm)}
            selectedVariant={selectedVariant}
            selectedVariantId={selectedVariantId}
            onSelectVariant={props.onSelectVariant}
            isVariantEditMode={isVariantEditMode}
            onSetVariantEditMode={props.onSetVariantEditMode}
            onCustomizeVariant={props.onCustomizeVariant}
            onResetFromBaseForm={props.onResetFromBaseForm}
            onRevertVariantToBase={props.onRevertVariantToBase}
            customizedVariantNames={props.customizedVariantNames}
            onOpenMasterFieldsPicker={handleOpenMasterFieldsPicker}
          />
        </div>

        {isRightPanelOpen && (
          <div className="fixed inset-y-0 right-0 z-40 w-80 max-w-[90vw] flex flex-col bg-white dark:bg-slate-900 shadow-2xl lg:static lg:inset-auto lg:z-auto lg:w-96 xl:w-[420px] 2xl:w-[460px] lg:max-w-none lg:shadow-none flex-shrink-0 overflow-hidden transition-all duration-200">
            <div className="flex lg:hidden items-center justify-between px-3 py-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 shrink-0">
              <span className="text-xs font-bold text-slate-700 dark:text-slate-200">Properties Inspector</span>
              <button
                type="button"
                onClick={() => props.onSetRightPanelOpen(false)}
                className="p-1 rounded-lg text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-800"
                aria-label="Close Properties Inspector"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 min-h-0 overflow-hidden">
              <FieldEditor
                field={selectedField}
                form={activeForm}
                formVariants={props.currentFormVariants}
                onUpdateField={props.onUpdateField}
                onConvertFieldType={props.onConvertFieldType}
                onConvertSectionToRepeater={props.onConvertSectionToRepeater}
                onUnpackRepeater={props.onUnpackRepeater}
                optionBranchActions={props.optionBranchActions}
                onUpdateForm={props.onUpdateForm}
                onSelectField={props.onSelectField}
                onRequestSetActive={requestActivateVersion}
                selectedVariant={selectedVariant}
                globalFieldKeyMap={props.globalFieldKeyMap}
              />
            </div>
          </div>
        )}
      </div>

      <VersionActionConfirmDialog
        action={pendingVersionAction}
        formName={activeForm.name || activeForm.serviceName || "this form"}
        selectedVariant={selectedVariant}
        currentEditorVersion={currentEditorVersion}
        linkedVariantsCount={linkedVariantsCount}
        isDirty={isDirty}
        isProcessing={isVersionActionProcessing}
        onClose={() => {
          if (!isVersionActionProcessing) setPendingVersionAction(null);
        }}
        onConfirm={() => void handleConfirmVersionAction()}
      />

      <VariantPropagationDialog
        isOpen={props.isPropagationDialogOpen}
        isSaving={isSaving}
        formName={activeForm.name || activeForm.serviceName || "Base Form"}
        selectedVariant={selectedVariant}
        impact={props.propagationImpact}
        onClose={props.onClosePropagationDialog}
        onConfirmSave={props.onConfirmPropagationSave}
      />

      {props.blockedDeletion !== null && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm"
          onClick={props.onCloseBlockedDeletion}
        >
          <div
            className="w-full bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-rose-200 dark:border-rose-800/70 flex flex-col overflow-hidden"
            style={{ maxWidth: 520 }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-5 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between bg-rose-50/70 dark:bg-rose-950/30">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-rose-100 dark:bg-rose-950/80 border border-rose-200 dark:border-rose-800 flex items-center justify-center text-rose-600 dark:text-rose-400 shrink-0">
                  <ShieldAlert className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                    Cannot Delete {props.blockedDeletion.itemKind === "section" ? "Section" : "Field"} in All Sections
                  </h2>
                  <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                    &ldquo;{props.blockedDeletion.itemTitle}&rdquo; is currently used by{" "}
                    <strong>{props.blockedDeletion.usedByVariantNames.length}</strong> Service{" "}
                    {props.blockedDeletion.usedByVariantNames.length === 1 ? "Variant" : "Variants"}.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={props.onCloseBlockedDeletion}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3 max-h-[60vh] overflow-y-auto">
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                To protect live client applications, sections and fields in <strong>All Sections &amp; Fields</strong> can only be permanently deleted once they are no longer used by any Service Variant. Click a Service Variant below to open its view and remove it there first:
              </p>
              <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                {props.blockedDeletion.usedByVariantNames.map((vName) => (
                  <button
                    key={vName}
                    type="button"
                    onClick={() => {
                      props.onCloseBlockedDeletion();
                      props.onSelectVariant(vName);
                    }}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 hover:bg-indigo-50 dark:bg-slate-950 dark:hover:bg-indigo-950/40 text-left flex items-center justify-between text-xs font-medium text-slate-800 dark:text-slate-200 hover:text-indigo-700 dark:hover:text-indigo-300 transition-colors cursor-pointer"
                  >
                    <span className="truncate pr-2">{vName}</span>
                    <ArrowRight className="w-3.5 h-3.5 shrink-0 text-indigo-500" />
                  </button>
                ))}
              </div>
            </div>

            <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/50 space-y-2.5">
              {confirmForceDelete && props.onForceDeleteField && (
                <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-[11px] text-rose-800 dark:text-rose-200 flex items-center justify-between gap-2">
                  <span>
                    Remove &ldquo;{props.blockedDeletion.itemTitle}&rdquo; from Base Form and all inheriting variants?
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      const targetId = props.blockedDeletion?.targetId;
                      props.onCloseBlockedDeletion();
                      if (targetId && props.onForceDeleteField) {
                        props.onForceDeleteField(targetId);
                      }
                    }}
                    className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold shrink-0 cursor-pointer transition-colors"
                  >
                    Confirm Delete
                  </button>
                </div>
              )}
              <div className="flex flex-wrap items-center justify-between gap-2">
                {props.onForceDeleteField ? (
                  <button
                    type="button"
                    onClick={() => setConfirmForceDelete((prev) => !prev)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-rose-300 dark:border-rose-800 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-xs font-semibold transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{confirmForceDelete ? "Cancel Force Delete" : "Delete from All Variants"}</span>
                  </button>
                ) : (
                  <span />
                )}
                <button
                  type="button"
                  onClick={props.onCloseBlockedDeletion}
                  className="px-4 py-1.5 rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-semibold hover:opacity-90 transition-opacity cursor-pointer"
                >
                  Understood
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <ConfirmActionDialog
        isOpen={Boolean(props.pendingMasterDelete)}
        onClose={() => props.onCancelMasterDelete?.()}
        title={props.pendingMasterDelete?.isSection ? "Delete Master Section" : "Delete Master Field"}
        description="Are you sure you want to delete this master field? This may affect all connected services where this field is currently being used."
        confirmLabel="Confirm"
        cancelLabel="Cancel"
        loading={false}
        onConfirm={() => props.onConfirmMasterDelete?.()}
      />

      <ConfirmActionDialog
        isOpen={isSaveConfirmOpen}
        onClose={() => !isSaving && props.onSetSaveConfirmOpen(false)}
        title={`Save Form Changes (v${currentEditorVersion})`}
        description={
          isCurrentVersionLive
            ? `Save changes to "${selectedVariant !== "ALL" ? selectedVariant : activeForm.name || activeForm.serviceName || "this form"}" (v${currentEditorVersion} — Active)? Live client applications will reflect these updates immediately.`
            : `Save changes to Draft v${currentEditorVersion} of "${selectedVariant !== "ALL" ? selectedVariant : activeForm.name || activeForm.serviceName || "this form"}"? Live client applications stay on the active version.`
        }
        confirmLabel="Confirm & Save Changes"
        cancelLabel="Keep Editing"
        loading={isSaving}
        onConfirm={props.onManualSave}
      >
        {props.saveChangeSummary && props.saveChangeSummary.length > 0 && (
          <div className="mt-2 p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1.5 max-h-40 overflow-y-auto">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Changes to Save ({props.saveChangeSummary.length})
            </p>
            <ul className="space-y-1 text-xs text-slate-700 dark:text-slate-300">
              {props.saveChangeSummary.slice(0, 6).map((item, idx) => (
                <li key={`save-sum-${idx}`} className="flex items-start gap-2">
                  <CheckCircle2 className="w-3.5 h-3.5 text-indigo-500 shrink-0 mt-0.5" />
                  <span className="break-words">{item}</span>
                </li>
              ))}
              {props.saveChangeSummary.length > 6 && (
                <li className="text-[11px] text-slate-400 pl-5">
                  +{props.saveChangeSummary.length - 6} more change(s)
                </li>
              )}
            </ul>
          </div>
        )}
      </ConfirmActionDialog>

      <UnsavedChangesDialog
        open={isUnsavedDialogOpen}
        onClose={() => props.onSetUnsavedDialogOpen(false)}
        onSaveAndExit={props.onSaveAndExit}
        onDiscard={props.onDiscardAndExit}
        isSaving={isSaving}
        formTitle={activeForm.name || activeForm.serviceName || "this form"}
      />

      <ConfirmActionDialog
        isOpen={Boolean(deleteTarget)}
        onClose={() => props.onSetDeleteTarget(null)}
        title="Delete Form Version"
        description={`Are you sure you want to delete "${deleteTarget?.name ?? "this form"}" (v${deleteTarget?.version || "1.0"})? This action cannot be undone.`}
        confirmLabel="Delete Version"
        cancelLabel="Cancel"
        loading={false}
        onConfirm={props.onDeleteFormConfirm}
      />

      {previewForm && (
        <FormPreviewModal
          open={Boolean(previewForm)}
          onOpenChange={(open) => !open && props.onSetPreviewForm(null)}
          form={previewForm}
        />
      )}
    </div>
  );
}
