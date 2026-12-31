"use client";

import React from "react";
import { ClipboardList, Layers, Download, Upload } from "lucide-react";
import { FormSchema } from "../types";
import { ServiceCategory, ServiceItem } from "@/services/catalogService";
import { FormsList } from "../FormsList";
import { CreateFormDialog } from "../CreateFormDialog";
import { FormPreviewModal } from "../FormPreviewModal";
import { ConfirmActionDialog } from "@/components/ui/confirm-action-dialog";
import { AdminPageHeader } from "@/components/ui/page-header";
import { ToastNotification, ToastMessage } from "@/components/ui/toast-notification";

export function FormBuilderListView({
  forms,
  resolvedTotalCount,
  searchTerm,
  selectedCategoryId,
  selectedServiceId,
  statusFilter,
  categories,
  services,
  currentPage,
  pageSize,
  loadingForms,
  formsError,
  isCreateDialogOpen,
  deleteTarget,
  previewForm,
  toast,
  onCloseToast,
  onEdit,
  onPreview,
  onDuplicate,
  onDelete,
  onSetActive,
  onSetCreateDialogOpen,
  onCreateNew,
  onSearchChange,
  onCategoryChange,
  onServiceChange,
  onStatusFilterChange,
  onPageChange,
  onPageSizeChange,
  onRetry,
  onRequestFilterOptions,
  onSetDeleteTarget,
  onDeleteFormConfirm,
  onSetPreviewForm,
  onOpenExport,
  onOpenImport,
}: {
  forms: FormSchema[];
  resolvedTotalCount: number;
  searchTerm: string;
  selectedCategoryId: string;
  selectedServiceId: string;
  statusFilter: "all" | "active" | "draft";
  categories: ServiceCategory[];
  services: ServiceItem[];
  currentPage: number;
  pageSize: number;
  loadingForms: boolean;
  formsError: unknown;
  isCreateDialogOpen: boolean;
  deleteTarget: FormSchema | null;
  previewForm: FormSchema | null;
  toast: ToastMessage | null;
  onCloseToast: () => void;
  onEdit: (form: FormSchema) => void;
  onPreview: (form: FormSchema) => void;
  onDuplicate: (form: FormSchema) => void;
  onDelete: (form: FormSchema) => void;
  onSetActive: (form: FormSchema) => void;
  onSetCreateDialogOpen: (open: boolean) => void;
  onCreateNew: (
    name: string,
    description: string,
    version: string,
    isActive: boolean,
    serviceId?: string,
    serviceName?: string
  ) => void;
  onSearchChange: (term: string) => void;
  onCategoryChange: (catId: string) => void;
  onServiceChange: (svcId: string) => void;
  onStatusFilterChange: (status: "all" | "active" | "draft") => void;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
  onRetry: () => void;
  onRequestFilterOptions?: () => void;
  onSetDeleteTarget: (target: FormSchema | null) => void;
  onDeleteFormConfirm: () => void;
  onSetPreviewForm: (form: FormSchema | null) => void;
  onOpenExport: () => void;
  onOpenImport: () => void;
}) {
  return (
    <div className="w-full space-y-6 transition-colors duration-200">
      <ToastNotification toast={toast} onClose={onCloseToast} />

      <AdminPageHeader
        title="Form Builder"
        description="Design and manage dynamic application forms, surveys, and checklists."
        icon={ClipboardList}
        accent="violet"
        badges={
          <span
            className="px-2.5 py-0.5 rounded-full bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 text-xs font-semibold border border-indigo-500/20 inline-flex items-center gap-1.5"
            suppressHydrationWarning
          >
            <Layers className="w-3.5 h-3.5" />
            {`${resolvedTotalCount} Forms`}
          </span>
        }
        actions={
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                onRequestFilterOptions?.();
                onOpenExport();
              }}
              className="bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 font-semibold px-3.5 py-2.5 rounded-xl shadow-sm flex items-center gap-1.5 text-sm transition-colors"
            >
              <Download className="w-4 h-4" />
              <span>Export</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onRequestFilterOptions?.();
                onOpenImport();
              }}
              className="bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 font-semibold px-3.5 py-2.5 rounded-xl shadow-sm flex items-center gap-1.5 text-sm transition-colors"
            >
              <Upload className="w-4 h-4" />
              <span>Import</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onRequestFilterOptions?.();
                onSetCreateDialogOpen(true);
              }}
              className="bg-indigo-600 hover:bg-indigo-500 text-white font-semibold px-4 py-2.5 rounded-xl shadow-sm flex items-center gap-2 shrink-0 text-sm transition-colors"
            >
              <ClipboardList className="w-4 h-4" />
              <span>New Form</span>
            </button>
          </div>
        }
      />

      <FormsList
        forms={forms}
        onEdit={onEdit}
        onPreview={onPreview}
        onDuplicate={onDuplicate}
        onDelete={onDelete}
        onSetActive={onSetActive}
        onCreateNew={() => {
          onRequestFilterOptions?.();
          onSetCreateDialogOpen(true);
        }}
        searchTerm={searchTerm}
        onSearchChange={onSearchChange}
        selectedCategoryId={selectedCategoryId}
        onCategoryChange={onCategoryChange}
        selectedServiceId={selectedServiceId}
        onServiceChange={onServiceChange}
        statusFilter={statusFilter}
        onStatusFilterChange={onStatusFilterChange}
        categories={categories}
        services={services}
        currentPage={currentPage}
        pageSize={pageSize}
        totalItems={resolvedTotalCount}
        onPageChange={onPageChange}
        onPageSizeChange={onPageSizeChange}
        loading={loadingForms}
        isError={Boolean(formsError)}
        onRetry={onRetry}
        onRequestFilterOptions={onRequestFilterOptions}
      />

      <CreateFormDialog
        open={isCreateDialogOpen}
        onOpenChange={onSetCreateDialogOpen}
        onCreate={onCreateNew}
        existingForms={forms}
        categories={categories}
        services={services}
      />

      <ConfirmActionDialog
        isOpen={Boolean(deleteTarget)}
        onClose={() => onSetDeleteTarget(null)}
        title="Delete Form"
        description={`Are you sure you want to delete "${deleteTarget?.name ?? "this form"}"? This action cannot be undone.`}
        confirmLabel="Delete Form"
        cancelLabel="Cancel"
        loading={false}
        onConfirm={onDeleteFormConfirm}
      />

      {previewForm && (
        <FormPreviewModal
          open={Boolean(previewForm)}
          onOpenChange={(open) => !open && onSetPreviewForm(null)}
          form={previewForm}
        />
      )}
    </div>
  );
}
