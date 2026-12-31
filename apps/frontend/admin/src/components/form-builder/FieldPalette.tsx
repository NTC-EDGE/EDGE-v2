"use client";

import React, { useEffect, useMemo, useState } from "react";
import { GripVertical, Layers, Plus, RotateCcw, Search, Sparkles } from "lucide-react";
import { FieldType, FormField } from "./types";
import { getFieldIcon, getFieldLabel } from "./utils";
import {
  getAvailableMasterFieldsForVariant,
  MasterFieldAvailabilityStatus,
} from "./utils/masterFieldUtils";

interface PaletteItemProps {
  type: FieldType;
  labelOverride?: string;
  description: string;
  colorClass: string;
  onAdd?: (type: FieldType) => void;
  disabled?: boolean;
}

function PaletteItem({ type, labelOverride, description, colorClass, onAdd, disabled = false }: PaletteItemProps) {
  const displayLabel = labelOverride || getFieldLabel(type);
  const handleDragStart = (e: React.DragEvent<HTMLDivElement>) => {
    if (disabled) return;
    e.dataTransfer.setData("fieldType", type);
    e.dataTransfer.effectAllowed = "copy";
  };

  return (
    <div
      draggable={!disabled}
      onDragStart={!disabled ? handleDragStart : undefined}
      onClick={() => !disabled && onAdd && onAdd(type)}
      className={`flex items-center justify-between p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 transition-all group ${disabled ? "opacity-45 bg-slate-100 dark:bg-slate-800/40 cursor-not-allowed" : "bg-white dark:bg-slate-800/80 hover:border-indigo-400 dark:hover:border-indigo-500 hover:shadow-sm cursor-grab active:cursor-grabbing"}`}
      title={`Drag onto canvas (or click) to add ${displayLabel}`}
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <div className={`w-7 h-7 rounded-lg flex items-center justify-center text-sm flex-shrink-0 ${colorClass}`}>
          {getFieldIcon(type)}
        </div>
        <div className="min-w-0">
          <p className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition-colors">
            {displayLabel}
          </p>
          <p className="text-[10px] text-slate-400 dark:text-slate-500 truncate">{description}</p>
        </div>
      </div>
      <GripVertical className="w-3.5 h-3.5 text-slate-300 group-hover:text-indigo-500 dark:group-hover:text-indigo-400 transition-colors shrink-0" />
    </div>
  );
}

interface PaletteGroup {
  title: string;
  items: { type: FieldType; labelOverride?: string; description: string; colorClass: string }[];
}

const paletteGroups: PaletteGroup[] = [
  {
    title: "Text & Data Inputs",
    items: [
      { type: "text", description: "Single-line text input", colorClass: "bg-indigo-100 dark:bg-indigo-900/50" },
      { type: "textarea", description: "Multi-line text box / remarks", colorClass: "bg-indigo-100 dark:bg-indigo-900/50" },
      { type: "number", description: "Numeric input with min/max", colorClass: "bg-sky-100 dark:bg-sky-900/50" },
      { type: "email", description: "Email address validation", colorClass: "bg-sky-100 dark:bg-sky-900/50" },
      { type: "phone", description: "Phone / mobile number", colorClass: "bg-sky-100 dark:bg-sky-900/50" },
      { type: "date", description: "Date selection picker", colorClass: "bg-teal-100 dark:bg-teal-900/50" },
      { type: "time", description: "Time selection (HH:MM AM/PM)", colorClass: "bg-teal-100 dark:bg-teal-900/50" },
    ],
  },
  {
    title: "Choice & Selection",
    items: [
      { type: "select", description: "Single-choice dropdown menu", colorClass: "bg-violet-100 dark:bg-violet-900/50" },
      { type: "radio", description: "Radio group (single selection)", colorClass: "bg-violet-100 dark:bg-violet-900/50" },
      { type: "checkbox", description: "Checkboxes (multiple selection)", colorClass: "bg-purple-100 dark:bg-purple-900/50" },
    ],
  },
  {
    title: "File Attachment",
    items: [
      { type: "file", description: "Document / image upload", colorClass: "bg-amber-100 dark:bg-amber-900/50" },
    ],
  },
  {
    title: "Structure & Repeaters",
    items: [
      {
        type: "section-header",
        labelOverride: "Form Section",
        description: "Group fields under a section",
        colorClass: "bg-slate-100 dark:bg-slate-700",
      },
      {
        type: "repeater",
        labelOverride: "Repeater Field",
        description: "Multi-row card table inside a section",
        colorClass: "bg-emerald-100 dark:bg-emerald-900/50",
      },
      {
        type: "spreadsheet",
        labelOverride: "Excel / Bulk Spreadsheet",
        description: "Drag-drop .xlsx/.csv or paste 10,000+ rows",
        colorClass: "bg-green-100 dark:bg-green-900/50",
      },
      { type: "divider", description: "Horizontal separator line", colorClass: "bg-slate-100 dark:bg-slate-700" },
    ],
  },
];

interface FieldPaletteProps {
  onAddField?: (type: FieldType) => void;
  onAddRepeatableSection?: () => void;
  disabled?: boolean;
  disabledReason?: string;
  selectedVariant?: string;
  selectedVariantId?: string | null;
  masterFields?: readonly FormField[];
  activeFields?: readonly FormField[];
  onAddMasterField?: (masterFieldId: string) => void;
  onAddMasterSection?: (sectionHeaderId: string) => void;
  requestedTab?: { tab: "components" | "master"; seq: number } | null;
}

type PaletteTab = "components" | "master";
type MasterFilter = "all" | MasterFieldAvailabilityStatus;

const MASTER_FILTER_PILLS: ReadonlyArray<{ id: MasterFilter; label: string }> = [
  { id: "all", label: "All" },
  { id: "removed", label: "Removed" },
  { id: "available", label: "Master / Other" },
];

export function FieldPalette({
  onAddField,
  onAddRepeatableSection,
  disabled = false,
  disabledReason,
  selectedVariant = "ALL",
  selectedVariantId = null,
  masterFields = [],
  activeFields = [],
  onAddMasterField,
  onAddMasterSection,
  requestedTab,
}: FieldPaletteProps) {
  const isVariantScope = Boolean(selectedVariant && selectedVariant !== "ALL");
  const [activeTab, setActiveTab] = useState<PaletteTab>("components");
  const [masterSearch, setMasterSearch] = useState("");
  const [masterFilter, setMasterFilter] = useState<MasterFilter>("all");

  useEffect(() => {
    if (!isVariantScope) {
      setActiveTab("components");
    }
  }, [isVariantScope]);

  useEffect(() => {
    if (!requestedTab) return;
    if (requestedTab.tab === "master" && !isVariantScope) return;
    setActiveTab(requestedTab.tab);
  }, [requestedTab, isVariantScope]);

  const availableMasterGroups = useMemo(() => {
    if (!isVariantScope) return [];
    return getAvailableMasterFieldsForVariant(masterFields, activeFields, selectedVariant, selectedVariantId);
  }, [isVariantScope, masterFields, activeFields, selectedVariant, selectedVariantId]);

  const totalAvailableMasterCount = useMemo(
    () => availableMasterGroups.reduce((sum, g) => sum + g.items.length, 0),
    [availableMasterGroups]
  );

  const filteredMasterGroups = useMemo(() => {
    const q = masterSearch.trim().toLowerCase();
    return availableMasterGroups
      .map((g) => {
        const items = g.items.filter((item) => {
          if (masterFilter !== "all" && item.status !== masterFilter) return false;
          if (!q) return true;
          return (
            item.field.label.toLowerCase().includes(q) ||
            (item.field.fieldKey ?? "").toLowerCase().includes(q) ||
            g.sectionTitle.toLowerCase().includes(q)
          );
        });
        return { ...g, items };
      })
      .filter((g) => g.items.length > 0);
  }, [availableMasterGroups, masterSearch, masterFilter]);

  const handleRepeatableSectionDragStart = (e: React.DragEvent<HTMLDivElement>) => {
    if (disabled) return;
    e.dataTransfer.setData("fieldType", "repeatable-section");
    e.dataTransfer.effectAllowed = "copy";
  };

  return (
    <div className="h-full overflow-y-auto bg-slate-50 dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 flex flex-col">
      <div className="p-3 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 space-y-2.5">
        {isVariantScope && onAddMasterField ? (
          <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800/80">
            <button
              type="button"
              onClick={() => setActiveTab("components")}
              className={`inline-flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-lg text-[11px] font-bold transition-all ${
                activeTab === "components"
                  ? "bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-300 shadow-sm"
                  : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>New</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("master")}
              className={`inline-flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-lg text-[11px] font-bold transition-all ${
                activeTab === "master"
                  ? "bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-300 shadow-sm"
                  : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              <span>Master</span>
              {totalAvailableMasterCount > 0 && (
                <span className="px-1.5 py-0.2 rounded-full text-[10px] font-bold bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300">
                  {totalAvailableMasterCount}
                </span>
              )}
            </button>
          </div>
        ) : (
          <div>
            <h2 className="text-xs font-bold text-slate-800 dark:text-slate-200 uppercase tracking-wider">
              Field Components
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              Drag onto canvas to add
            </p>
          </div>
        )}
      </div>

      {activeTab === "master" && isVariantScope && onAddMasterField ? (
        <div className="flex-1 flex flex-col overflow-hidden">
          <div className="p-3 pb-2 space-y-2 border-b border-slate-200/80 dark:border-slate-800">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={masterSearch}
                onChange={(e) => setMasterSearch(e.target.value)}
                placeholder="Search master fields..."
                className="w-full pl-8 pr-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
            <div className="flex items-center gap-1">
              {MASTER_FILTER_PILLS.map((pill) => (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => setMasterFilter(pill.id)}
                  className={`px-2 py-1 rounded-lg text-[10px] font-semibold transition-colors ${
                    masterFilter === pill.id
                      ? "bg-indigo-600 text-white"
                      : "bg-slate-200/70 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-300/70 dark:hover:bg-slate-700"
                  }`}
                >
                  {pill.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 p-3 space-y-4 overflow-y-auto">
            {disabled && (
              <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 text-amber-800 dark:text-amber-300 text-[11px] leading-snug">
                {disabledReason || "Viewing mode active. Switch to editable version to add fields."}
              </div>
            )}

            {filteredMasterGroups.length === 0 ? (
              <div className="text-center py-8 px-3">
                <Layers className="w-6 h-6 text-slate-300 dark:text-slate-600 mx-auto mb-2" />
                <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                  {totalAvailableMasterCount === 0
                    ? "All master fields are already on this form"
                    : "No matching master fields"}
                </p>
                <p className="text-[11px] text-slate-400 dark:text-slate-500 mt-1">
                  {totalAvailableMasterCount === 0
                    ? "Remove a field or create fields in Master/other services to select them here."
                    : "Try another search term or filter."}
                </p>
              </div>
            ) : (
              filteredMasterGroups.map((group) => (
                <div key={group.sectionHeaderId ?? group.sectionKey} className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2 px-0.5">
                    <p className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider truncate">
                      {group.sectionTitle}
                    </p>
                    {group.isSectionMissingOnVariant &&
                      group.sectionHeaderId !== null &&
                      onAddMasterSection && (
                        <button
                          type="button"
                          disabled={disabled}
                          onClick={() => {
                            const headerId = group.sectionHeaderId;
                            if (headerId !== null) onAddMasterSection(headerId);
                          }}
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 text-[10px] font-semibold hover:bg-indigo-100 dark:hover:bg-indigo-900/60 disabled:opacity-50 shrink-0"
                          title="Add section and all its available master fields"
                        >
                          <Plus className="w-2.5 h-2.5" />
                          <span>Section</span>
                        </button>
                      )}
                  </div>
                  {group.items.map((item) => (
                    <div
                      key={item.field.id}
                      className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-800/80 hover:border-indigo-400 dark:hover:border-indigo-500 transition-all space-y-1.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="w-6 h-6 rounded-lg bg-slate-100 dark:bg-slate-700/80 flex items-center justify-center text-xs shrink-0">
                            {getFieldIcon(item.field.type)}
                          </span>
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate">
                              {item.field.label}
                            </p>
                            {item.field.fieldKey && (
                              <p className="text-[10px] font-mono text-slate-400 dark:text-slate-500 truncate">
                                {item.field.fieldKey}
                              </p>
                            )}
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={disabled}
                          onClick={() => onAddMasterField(item.field.id)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-45 text-white text-[10px] font-bold shrink-0"
                          title={
                            item.status === "removed"
                              ? "Restore field to this service"
                              : "Add master field to this service"
                          }
                        >
                          {item.status === "removed" ? (
                            <RotateCcw className="w-2.5 h-2.5" />
                          ) : (
                            <Plus className="w-2.5 h-2.5" />
                          )}
                          <span>{item.status === "removed" ? "Restore" : "Add"}</span>
                        </button>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`px-1.5 py-0.5 rounded text-[9px] font-semibold ${
                            item.status === "removed"
                              ? "bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300"
                              : "bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300"
                          }`}
                        >
                          {item.sourceHint}
                        </span>
                        <span className="text-[9px] text-slate-400 uppercase">{item.field.type}</span>
                      </div>
                    </div>
                  ))}
                </div>
              ))
            )}
          </div>
        </div>
      ) : (
        <div className="flex-1 p-3 space-y-4 overflow-y-auto">
          {disabled && (
            <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 text-amber-800 dark:text-amber-300 text-[11px] leading-snug">
              {disabledReason || "Viewing mode active. Click 'Edit Form for this Variant' in the canvas header to add fields."}
            </div>
          )}
          {paletteGroups.map((group) => (
            <div key={group.title}>
              <p className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-widest mb-2 px-0.5">
                {group.title}
              </p>
              <div className="space-y-1.5">
                {group.items.map((item) => (
                  <React.Fragment key={item.type}>
                    <PaletteItem
                      type={item.type}
                      labelOverride={item.labelOverride}
                      description={item.description}
                      colorClass={item.colorClass}
                      onAdd={onAddField}
                      disabled={disabled}
                    />
                    {item.type === "section-header" && onAddRepeatableSection && (
                      <div
                        draggable={!disabled}
                        onDragStart={!disabled ? handleRepeatableSectionDragStart : undefined}
                        onClick={() => !disabled && onAddRepeatableSection()}
                        className={`flex items-center justify-between p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 transition-all group ${
                          disabled
                            ? "opacity-45 bg-slate-100 dark:bg-slate-800/40 cursor-not-allowed"
                            : "bg-white dark:bg-slate-800/80 hover:border-emerald-400 dark:hover:border-emerald-500 hover:shadow-sm cursor-grab active:cursor-grabbing"
                        }`}
                        title="Drag onto canvas (or click) to add a Repeatable Section"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-7 h-7 rounded-lg flex items-center justify-center text-sm flex-shrink-0 bg-emerald-100 dark:bg-emerald-900/50">
                            🔁
                          </div>
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate group-hover:text-emerald-600 dark:group-hover:text-emerald-400 transition-colors">
                              Repeatable Section
                            </p>
                            <p className="text-[10px] text-slate-400 dark:text-slate-500 truncate">
                              Section clients can re-create below
                            </p>
                          </div>
                        </div>
                        <GripVertical className="w-3.5 h-3.5 text-slate-300 group-hover:text-emerald-500 dark:group-hover:text-emerald-400 transition-colors shrink-0" />
                      </div>
                    )}
                  </React.Fragment>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
