"use client";

import { useEffect, useState } from "react";
import { Note, ServiceVariant } from "@edge/api";
import { X, BookOpen } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ServiceCatalogItem } from "@/services/feesService";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { RichNoteEditor, stripRichNoteFormatting } from "@/components/ui/rich-note-editor";

interface NoteDialogProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (data: {
    title?: string | null;
    notes: string;
    isDefault: boolean;
    serviceId: string;
    serviceVariantId: string;
  }) => Promise<void>;
  editingNote: Note | null;
  isSubmitting: boolean;
  services: ServiceCatalogItem[];
  variants: ServiceVariant[];
}

export function NoteDialog({ isOpen, onClose, onSubmit, editingNote, isSubmitting, services, variants }: NoteDialogProps) {
  const [title, setTitle] = useState("");
  const [notes, setNotes] = useState("");
  const [isDefault, setIsDefault] = useState(false);
  const [serviceId, setServiceId] = useState("");
  const [serviceVariantId, setServiceVariantId] = useState("");
  const [scope, setScope] = useState<"service" | "variant">("service");

  useEffect(() => {
    if (isOpen) {
      setTitle(editingNote?.title ?? "");
      setNotes(editingNote?.notes ?? "");
      setIsDefault(editingNote?.isDefault === true);
      setServiceId(editingNote?.serviceId ?? "");
      setServiceVariantId(editingNote?.serviceVariantId ?? "");
      setScope(editingNote?.serviceVariantId ? "variant" : "service");
    }
  }, [isOpen, editingNote]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    let resolvedServiceId = serviceId;
    let resolvedVariantId = serviceVariantId;

    if (scope === "service") {
      resolvedVariantId = "";
    } else {
      const selectedVariant = variants.find((v) => v.id === serviceVariantId);
      if (selectedVariant) {
        resolvedServiceId = selectedVariant.serviceId;
      }
    }

    await onSubmit({
      title: title.trim().length > 0 ? title.trim() : null,
      notes: notes.trim(),
      isDefault,
      serviceId: resolvedServiceId,
      serviceVariantId: resolvedVariantId,
    });
  };

  const hasVisibleText = stripRichNoteFormatting(notes).trim().length > 0;
  const isFormDisabled =
    isSubmitting ||
    !hasVisibleText ||
    (scope === "service" && serviceId === "") ||
    (scope === "variant" && serviceVariantId === "");

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl w-full max-w-xl max-h-[92vh] overflow-y-auto">
        <div className="flex items-center justify-between p-5 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-indigo-500/10 dark:bg-indigo-600/20 border border-indigo-500/20 dark:border-indigo-500/30">
              <BookOpen className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                {editingNote !== null ? "Edit Service Note" : "New Service Note"}
              </h2>
              <p className="text-[11px] text-slate-600 dark:text-slate-500 mt-0.5">
                {editingNote !== null ? "Update this printable document note." : "Add a printable note for a service or variant."}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-white rounded-lg transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <div className="space-y-1.5">
            <label className="text-[11px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider">Note Scope</label>
            <div className="grid grid-cols-2 gap-2 p-1 bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl">
              <button
                type="button"
                onClick={() => setScope("service")}
                className={`py-2 text-xs font-semibold rounded-lg transition-all ${
                  scope === "service"
                    ? "bg-indigo-600 text-white shadow-md"
                    : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                }`}
              >
                Entire Service
              </button>
              <button
                type="button"
                onClick={() => setScope("variant")}
                className={`py-2 text-xs font-semibold rounded-lg transition-all ${
                  scope === "variant"
                    ? "bg-indigo-600 text-white shadow-md"
                    : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                }`}
              >
                Specific Variant
              </button>
            </div>
          </div>

          {scope === "service" ? (
            <div className="space-y-1.5">
              <label className="text-[11px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider">Service *</label>
              <SearchableSelect
                value={serviceId}
                onChange={setServiceId}
                placeholder="Select a service…"
                searchPlaceholder="Search services..."
                maxHeight="max-h-48"
                options={services.map((s) => ({
                  value: s.id,
                  label: s.name,
                }))}
              />
            </div>
          ) : (
            <div className="space-y-1.5">
              <label className="text-[11px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider">Service Variant *</label>
              <SearchableSelect
                value={serviceVariantId}
                onChange={setServiceVariantId}
                placeholder="Select a service variant…"
                searchPlaceholder="Search variants..."
                maxHeight="max-h-48"
                options={variants.map((v) => {
                  const sName = v.serviceName ?? services.find((s) => s.id === v.serviceId)?.name ?? "Unknown Service";
                  return {
                    value: v.id,
                    label: `${sName} — ${v.type === "NA" ? "N/A" : v.type}`,
                    description: v.description || undefined,
                  };
                })}
              />
            </div>
          )}

          <div className="space-y-1.5">
            <label className="text-[11px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider">
              Title (Optional)
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Standard License Conditions"
              className="w-full h-10 px-3 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-xl text-xs text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-indigo-500"
            />
          </div>

          <div className="flex items-center gap-2 p-2.5 rounded-xl border border-indigo-200 dark:border-indigo-900/60 bg-indigo-50/50 dark:bg-indigo-950/20">
            <input
              type="checkbox"
              id="serviceNoteIsDefault"
              checked={isDefault}
              onChange={(e) => setIsDefault(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
            />
            <label htmlFor="serviceNoteIsDefault" className="text-xs font-medium text-slate-800 dark:text-slate-200 cursor-pointer">
              Set as default document note for this {scope === "variant" ? "variant" : "service"}
            </label>
          </div>

          <div className="space-y-1.5">
            <label className="text-[11px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider">Note Content *</label>
            <RichNoteEditor
              value={notes}
              onChange={setNotes}
              placeholder="Enter printable conditions, remarks, or instructions..."
              minHeight={130}
              disabled={isSubmitting}
            />
          </div>

          <div className="flex gap-2.5 pt-1">
            <Button type="button" variant="outline" onClick={onClose} className="flex-1 text-sm py-2.5" disabled={isSubmitting}>
              Cancel
            </Button>
            <Button type="submit" className="flex-1 bg-indigo-600 hover:bg-indigo-500 text-white text-sm py-2.5" disabled={isFormDisabled}>
              {isSubmitting ? "Saving…" : editingNote !== null ? "Update Note" : "Add Note"}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
