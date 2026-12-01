"use client";

import { useEffect, useState, useMemo } from "react";
import { X, Info } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { ServiceCatalogItem } from "@/services/feesService";
import { ServiceCategory } from "@/services/catalogService";
import { ServiceInformationItem } from "@/services/serviceInformationService";

export interface ServiceInformationFormValues {
  serviceId: string;
  information: string;
  whoMayAvail: string;
}

export interface ServiceInformationDialogProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (data: ServiceInformationFormValues) => Promise<void>;
  editingItem: ServiceInformationItem | null;
  isSubmitting: boolean;
  categories: ServiceCategory[];
  services: ServiceCatalogItem[];
}

export function ServiceInformationDialog({
  isOpen,
  onClose,
  onSubmit,
  editingItem,
  isSubmitting,
  categories,
  services,
}: ServiceInformationDialogProps) {
  const [serviceId, setServiceId] = useState("");
  const [information, setInformation] = useState("");
  const [whoMayAvail, setWhoMayAvail] = useState("");
  const [validationError, setValidationError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setServiceId(editingItem?.serviceId ?? "");
      setInformation(editingItem?.information ?? "");
      setWhoMayAvail(editingItem?.whoMayAvail ?? "");
      setValidationError(null);
    }
  }, [isOpen, editingItem]);

  const categoryNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const cat of categories) {
      map.set(cat.id, cat.name);
    }
    return map;
  }, [categories]);

  const serviceOptions = useMemo(() => {
    const opts = services.map((svc) => ({
      value: svc.id,
      label: svc.name,
      description: svc.serviceCategoryId ? categoryNameById.get(svc.serviceCategoryId) : undefined,
    }));

    if (
      editingItem !== null &&
      editingItem.serviceId.trim().length > 0 &&
      !opts.some((o) => o.value === editingItem.serviceId)
    ) {
      opts.unshift({
        value: editingItem.serviceId,
        label: editingItem.serviceTitle || editingItem.serviceId,
        description: editingItem.categoryName || undefined,
      });
    }

    return opts;
  }, [services, categoryNameById, editingItem]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedServiceId = serviceId.trim();
    const trimmedInfo = information.trim();
    const trimmedWhoMayAvail = whoMayAvail.trim();

    if (trimmedServiceId.length === 0) {
      setValidationError("Please select a service.");
      return;
    }
    if (trimmedInfo.length === 0) {
      setValidationError("Service Information description is required.");
      return;
    }
    if (trimmedWhoMayAvail.length === 0) {
      setValidationError("Who May Avail eligibility details are required.");
      return;
    }

    setValidationError(null);
    await onSubmit({
      serviceId: trimmedServiceId,
      information: trimmedInfo,
      whoMayAvail: trimmedWhoMayAvail,
    });
  };

  const isFormDisabled =
    isSubmitting ||
    serviceId.trim().length === 0 ||
    information.trim().length === 0 ||
    whoMayAvail.trim().length === 0;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between p-5 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-indigo-500/10 dark:bg-indigo-600/20 border border-indigo-500/20 dark:border-indigo-500/30">
              <Info className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                {editingItem !== null ? "Edit Service Information" : "Add Service Information"}
              </h2>
              <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
                {editingItem !== null
                  ? "Update Citizen's Charter overview and eligibility details shown on the Client portal."
                  : "Configure official Citizen's Charter service description and 'Who May Avail' criteria."}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-white rounded-lg transition-colors"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-5 space-y-4 overflow-y-auto">
          {validationError !== null && (
            <div className="px-3 py-2 rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 text-xs text-rose-700 dark:text-rose-300 font-medium">
              {validationError}
            </div>
          )}

          <div className="space-y-1.5">
            <label className="text-[11px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider">
              Service *
            </label>
            <SearchableSelect
              value={serviceId}
              onChange={(val) => {
                setServiceId(val);
                if (validationError !== null) setValidationError(null);
              }}
              placeholder="Select a service..."
              searchPlaceholder="Search services by name or category..."
              maxHeight="max-h-56"
              options={serviceOptions}
            />
            <p className="text-[10px] text-slate-500 dark:text-slate-500">
              Each service has one canonical Citizen&apos;s Charter service information entry.
            </p>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-[11px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider">
                Service Information *
              </label>
              <span className="text-[10px] font-mono text-slate-400">
                {information.trim().length} chars
              </span>
            </div>
            <textarea
              value={information}
              onChange={(e) => {
                setInformation(e.target.value);
                if (validationError !== null) setValidationError(null);
              }}
              required
              rows={5}
              placeholder="Describe what this NTC service covers, what document/permit/license is issued, and key regulatory context..."
              className="w-full px-3 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-xl text-sm text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-600 focus:outline-none focus:ring-1 focus:ring-indigo-500 resize-y"
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-[11px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider">
                Who May Avail *
              </label>
              <span className="text-[10px] font-mono text-slate-400">
                {whoMayAvail.trim().length} chars
              </span>
            </div>
            <textarea
              value={whoMayAvail}
              onChange={(e) => {
                setWhoMayAvail(e.target.value);
                if (validationError !== null) setValidationError(null);
              }}
              required
              rows={6}
              placeholder={"WHO MAY AVAIL:\n\n• Qualified Filipino citizens / authorized entities\n• Licensed operators or registered corporations"}
              className="w-full px-3 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-xl text-sm text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-600 focus:outline-none focus:ring-1 focus:ring-indigo-500 resize-y"
            />
            <p className="text-[10px] text-slate-500 dark:text-slate-500">
              Line breaks, numbered sections, and bullet points (•) are preserved on the Client portal service details view.
            </p>
          </div>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
            <Button type="button" variant="outline" onClick={onClose} disabled={isSubmitting}>
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={isFormDisabled}
              className="bg-indigo-600 hover:bg-indigo-500 text-white"
            >
              {isSubmitting
                ? "Saving..."
                : editingItem !== null
                  ? "Save Changes"
                  : "Create Service Info"}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
