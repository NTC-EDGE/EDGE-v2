"use client";

import React from "react";
import { GripVertical } from "lucide-react";
import { FieldType } from "./types";
import { getFieldIcon, getFieldLabel } from "./utils";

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
}

export function FieldPalette({
  onAddField,
  onAddRepeatableSection,
  disabled = false,
  disabledReason,
}: FieldPaletteProps) {
  const handleRepeatableSectionDragStart = (e: React.DragEvent<HTMLDivElement>) => {
    if (disabled) return;
    e.dataTransfer.setData("fieldType", "repeatable-section");
    e.dataTransfer.effectAllowed = "copy";
  };

  return (
    <div className="h-full overflow-y-auto bg-slate-50 dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 flex flex-col">
      <div className="p-3.5 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60">
        <h2 className="text-xs font-bold text-slate-800 dark:text-slate-200 uppercase tracking-wider">
          Field Components
        </h2>
        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
          Drag onto canvas to add
        </p>
      </div>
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
    </div>
  );
}
