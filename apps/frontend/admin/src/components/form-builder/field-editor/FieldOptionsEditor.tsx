"use client";

import React, { useMemo, useState } from "react";
import {
  Plus,
  Trash2,
  ChevronUp,
  ChevronDown,
  ListFilter,
  GitBranch,
  FolderPlus,
  Link2,
  Unlink,
  ExternalLink,
  FolderKanban,
  AlertTriangle,
  Coins,
} from "lucide-react";
import { FieldType, FormField, FormSchema } from "../types";
import { generateId, getFieldIcon, getFieldLabel } from "../utils";
import { getOptionBranchItems } from "../utils/optionBranchUtils";
import { LabeledSection, inputClass } from "./FieldEditorPrimitives";

const QUICK_BRANCH_FIELD_TYPES: ReadonlyArray<{ type: FieldType; label: string }> = [
  { type: "text", label: "Short Text" },
  { type: "textarea", label: "Paragraph" },
  { type: "number", label: "Number" },
  { type: "date", label: "Date" },
  { type: "select", label: "Dropdown" },
  { type: "radio", label: "Radio" },
  { type: "checkbox", label: "Checkbox" },
  { type: "file", label: "File Upload" },
  { type: "repeater", label: "Repeater Table" },
];

function parseQuickFieldType(raw: string): FieldType {
  const matched = QUICK_BRANCH_FIELD_TYPES.find((t) => t.type === raw);
  return matched ? matched.type : "text";
}

export interface OptionBranchActionCallbacks {
  onAddFieldForOption?: (parentFieldId: string, optionValue: string, fieldType: FieldType) => void;
  onAddSectionForOption?: (
    parentFieldId: string,
    optionValue: string,
    sectionTitle: string,
    starterFieldType?: FieldType
  ) => void;
  onAddFieldInsideSection?: (sectionHeaderId: string, fieldType: FieldType) => void;
  onLinkExistingItemToOption?: (parentFieldId: string, optionValue: string, targetId: string) => void;
  onUnlinkItemFromOption?: (parentFieldId: string, optionValue: string, targetId: string) => void;
  onDeleteBranchItem?: (targetId: string) => void;
  onRenameOptionCascade?: (
    parentFieldId: string,
    optionId: string,
    oldValue: string,
    newValue: string
  ) => void;
  onDeleteOptionWithBranches?: (
    parentFieldId: string,
    optionId: string,
    optionValue: string,
    mode: "unlink" | "delete_branches"
  ) => void;
}

export function FieldOptionsEditor({
  field,
  form,
  isReadOnly = false,
  onUpdateField,
  onSelectField,
  branchActions,
  feeLinkedOptionValues,
}: {
  field: FormField;
  form?: FormSchema | null;
  isReadOnly?: boolean;
  onUpdateField: (updates: Partial<FormField>) => void;
  onSelectField?: (fieldId: string | null) => void;
  branchActions?: OptionBranchActionCallbacks;
  feeLinkedOptionValues?: ReadonlySet<string>;
}) {
  const [expandedOptionId, setExpandedOptionId] = useState<string | null>(null);
  const [newFieldType, setNewFieldType] = useState<FieldType>("text");
  const [newSectionTitle, setNewSectionTitle] = useState("");
  const [sectionStarterType, setSectionStarterType] = useState<FieldType | "none">("text");
  const [showLinkPickerForOptionId, setShowLinkPickerForOptionId] = useState<string | null>(null);
  const [pendingDeleteOption, setPendingDeleteOption] = useState<{
    id: string;
    value: string;
    branchCount: number;
  } | null>(null);

  const allFields = form?.fields ?? [];
  const hasBranchCallbacks = Boolean(branchActions?.onAddFieldForOption);

  const linkableItems = useMemo(() => {
    return allFields.filter(
      (f) => f.id !== field.id && f.type !== "divider"
    );
  }, [allFields, field.id]);

  const handleOptionChange = (optionId: string, oldValue: string, nextValue: string) => {
    if (!field.options) return;
    if (branchActions?.onRenameOptionCascade) {
      branchActions.onRenameOptionCascade(field.id, optionId, oldValue, nextValue);
      return;
    }
    onUpdateField({
      options: field.options.map((opt) =>
        opt.id === optionId
          ? {
              ...opt,
              label: nextValue,
              value: nextValue,
            }
          : opt
      ),
    });
  };

  const handleAddOption = () => {
    const nextIdx = (field.options?.length ?? 0) + 1;
    const newOption = {
      id: generateId(),
      label: `Option ${nextIdx}`,
      value: `Option ${nextIdx}`,
    };
    onUpdateField({ options: [...(field.options ?? []), newOption] });
  };

  const handleRequestRemoveOption = (optionId: string, optionValue: string) => {
    const branch = getOptionBranchItems(allFields, field.id, optionValue);
    const branchCount = branch.fields.length + branch.sections.length;
    if (branchCount > 0 && branchActions?.onDeleteOptionWithBranches) {
      setPendingDeleteOption({ id: optionId, value: optionValue, branchCount });
      return;
    }
    onUpdateField({ options: (field.options ?? []).filter((o) => o.id !== optionId) });
    if (expandedOptionId === optionId) setExpandedOptionId(null);
  };

  const handleMoveOption = (optionId: string, direction: "up" | "down") => {
    if (!field.options) return;
    const idx = field.options.findIndex((o) => o.id === optionId);
    if (idx < 0) return;
    const newOptions = [...field.options];
    const targetIdx = direction === "up" ? idx - 1 : idx + 1;
    if (targetIdx < 0 || targetIdx >= newOptions.length) return;
    const temp = newOptions[idx];
    const swap = newOptions[targetIdx];
    if (!temp || !swap) return;
    newOptions[idx] = swap;
    newOptions[targetIdx] = temp;
    onUpdateField({ options: newOptions });
  };

  return (
    <LabeledSection
      title="Choice Options & Conditional Branches"
      icon={ListFilter}
      description="Add options and click any option's Branch button to attach conditional fields or entire sections that appear when that option is selected."
    >
      <div className="space-y-2">
        {(field.options ?? []).map((option, idx) => {
          const displayVal =
            /^option\s*\d+$/i.test((option.label ?? "").trim()) &&
            option.value &&
            !/^option[_\s]*\d+$/i.test(option.value.trim())
              ? option.value
              : option.label;
          const effectiveVal = option.value || option.label;
          const branch = getOptionBranchItems(allFields, field.id, effectiveVal);
          const totalBranchItems = branch.fields.length + branch.sections.length;
          const isExpanded = expandedOptionId === option.id;
          const isPendingDelete = pendingDeleteOption?.id === option.id;
          const linkedIds = new Set<string>([
            ...branch.fields.map((f) => f.id),
            ...branch.sections.map((s) => s.header.id),
          ]);
          const availableToLink = linkableItems.filter((item) => !linkedIds.has(item.id));

          return (
            <div
              key={option.id}
              className={`rounded-xl border transition-all overflow-hidden ${
                isExpanded
                  ? "border-indigo-400 dark:border-indigo-600 bg-indigo-50/40 dark:bg-indigo-950/20 shadow-sm"
                  : "border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
              }`}
            >
              {/* Option Main Row */}
              <div className="flex items-center gap-1.5 p-1.5">
                <div className="flex flex-col items-center">
                  <button
                    type="button"
                    onClick={() => handleMoveOption(option.id, "up")}
                    disabled={isReadOnly || idx === 0}
                    className="p-0.5 rounded text-slate-400 hover:text-slate-600 disabled:opacity-30 disabled:cursor-not-allowed"
                    title="Move option up"
                  >
                    <ChevronUp className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleMoveOption(option.id, "down")}
                    disabled={isReadOnly || idx === (field.options?.length ?? 1) - 1}
                    className="p-0.5 rounded text-slate-400 hover:text-slate-600 disabled:opacity-30 disabled:cursor-not-allowed"
                    title="Move option down"
                  >
                    <ChevronDown className="w-3 h-3" />
                  </button>
                </div>
                <span className="text-[10px] font-bold text-slate-400 font-mono px-1 shrink-0">
                  #{idx + 1}
                </span>
                <input
                  type="text"
                  value={displayVal}
                  onChange={(e) => handleOptionChange(option.id, effectiveVal, e.target.value)}
                  className={`${inputClass} flex-1 min-w-0`}
                  placeholder={`Option ${idx + 1}`}
                  title="Option Choice Text"
                />
                {feeLinkedOptionValues !== undefined &&
                  feeLinkedOptionValues.has(effectiveVal.trim().toLowerCase()) && (
                    <span
                      title="Referenced by an active conditional fee computation rule"
                      className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-[9px] font-bold shrink-0"
                    >
                      <Coins className="w-2.5 h-2.5" />
                      Fee
                    </span>
                  )}
                {hasBranchCallbacks && (
                  <button
                    type="button"
                    onClick={() => {
                      setExpandedOptionId(isExpanded ? null : option.id);
                      setNewSectionTitle("");
                      setShowLinkPickerForOptionId(null);
                    }}
                    className={`flex items-center gap-1 px-2 py-1.5 rounded-lg text-[10px] font-bold border transition-colors shrink-0 ${
                      totalBranchItems > 0
                        ? "bg-indigo-600 text-white border-indigo-600 hover:bg-indigo-700"
                        : isExpanded
                        ? "bg-indigo-100 dark:bg-indigo-900/60 text-indigo-700 dark:text-indigo-200 border-indigo-300 dark:border-indigo-700"
                        : "bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-indigo-400 hover:text-indigo-600"
                    }`}
                    title="Configure conditional fields or sections shown when this option is selected"
                  >
                    <GitBranch className="w-3 h-3" />
                    <span>
                      {totalBranchItems > 0 ? `${totalBranchItems}` : "+ Branch"}
                    </span>
                  </button>
                )}
                <button
                  type="button"
                  disabled={isReadOnly}
                  onClick={() => handleRequestRemoveOption(option.id, effectiveVal)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-900/20 transition-colors disabled:opacity-30"
                  title="Delete option"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Safe Option Deletion Confirmation when option has linked branches */}
              {isPendingDelete && pendingDeleteOption && branchActions?.onDeleteOptionWithBranches && (
                <div className="px-2.5 py-2 border-t border-rose-200 dark:border-rose-900 bg-rose-50/80 dark:bg-rose-950/40 space-y-2">
                  <p className="text-[10px] text-rose-800 dark:text-rose-200 flex items-start gap-1.5 leading-snug">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <span>
                      <strong>&ldquo;{displayVal}&rdquo;</strong> has{" "}
                      <strong>{pendingDeleteOption.branchCount}</strong> linked conditional{" "}
                      {pendingDeleteOption.branchCount === 1 ? "item" : "items"}. Choose how to proceed:
                    </span>
                  </p>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        branchActions.onDeleteOptionWithBranches?.(
                          field.id,
                          option.id,
                          effectiveVal,
                          "unlink"
                        );
                        setPendingDeleteOption(null);
                        if (expandedOptionId === option.id) setExpandedOptionId(null);
                      }}
                      className="px-2 py-1 rounded-md bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-[10px] font-bold text-slate-700 dark:text-slate-200 hover:border-indigo-400"
                    >
                      Unlink &amp; Keep Fields
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        branchActions.onDeleteOptionWithBranches?.(
                          field.id,
                          option.id,
                          effectiveVal,
                          "delete_branches"
                        );
                        setPendingDeleteOption(null);
                        if (expandedOptionId === option.id) setExpandedOptionId(null);
                      }}
                      className="px-2 py-1 rounded-md bg-rose-600 hover:bg-rose-700 text-white text-[10px] font-bold"
                    >
                      Delete Option &amp; Branches
                    </button>
                    <button
                      type="button"
                      onClick={() => setPendingDeleteOption(null)}
                      className="px-2 py-1 rounded-md text-[10px] font-semibold text-slate-500 hover:text-slate-700"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}

              {/* Expanded Inline Option Branch Drawer */}
              {isExpanded && hasBranchCallbacks && (
                <div className="px-2.5 py-2.5 border-t border-indigo-200/80 dark:border-indigo-800/60 space-y-2.5 bg-white/80 dark:bg-slate-900/80">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-700 dark:text-indigo-300 flex items-center gap-1">
                      <GitBranch className="w-3 h-3" />
                      When &ldquo;{displayVal}&rdquo; is selected:
                    </span>
                    <span className="text-[9px] text-slate-400 font-mono">
                      {branch.fields.length}F · {branch.sections.length}S
                    </span>
                  </div>

                  {/* Linked Conditional Fields */}
                  {branch.fields.length > 0 && (
                    <div className="space-y-1">
                      <p className="text-[9px] font-bold uppercase tracking-wider text-slate-400">
                        Conditional Fields
                      </p>
                      {branch.fields.map((bf) => (
                        <div
                          key={bf.id}
                          className="flex items-center justify-between gap-1.5 px-2 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700"
                        >
                          <button
                            type="button"
                            onClick={() => onSelectField?.(bf.id)}
                            className="flex items-center gap-1.5 min-w-0 flex-1 text-left group"
                            title="Click to edit this conditional field"
                          >
                            <span className="text-xs shrink-0">{getFieldIcon(bf.type)}</span>
                            <span className="text-[11px] font-semibold text-slate-800 dark:text-slate-100 truncate group-hover:text-indigo-600 dark:group-hover:text-indigo-400">
                              {bf.label || "Untitled Field"}
                            </span>
                            <span className="text-[9px] px-1.5 py-0.5 rounded bg-slate-200/70 dark:bg-slate-700 text-slate-500 dark:text-slate-300 font-mono shrink-0">
                              {getFieldLabel(bf.type)}
                            </span>
                          </button>
                          <div className="flex items-center gap-0.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => onSelectField?.(bf.id)}
                              className="p-1 rounded text-slate-400 hover:text-indigo-600"
                              title="Edit field properties"
                            >
                              <ExternalLink className="w-3 h-3" />
                            </button>
                            {!isReadOnly && (
                              <>
                                <button
                                  type="button"
                                  onClick={() =>
                                    branchActions?.onUnlinkItemFromOption?.(field.id, effectiveVal, bf.id)
                                  }
                                  className="p-1 rounded text-slate-400 hover:text-amber-600"
                                  title="Unlink from this option (make always visible)"
                                >
                                  <Unlink className="w-3 h-3" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => branchActions?.onDeleteBranchItem?.(bf.id)}
                                  className="p-1 rounded text-slate-400 hover:text-rose-600"
                                  title="Delete conditional field"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Linked Conditional Sections */}
                  {branch.sections.length > 0 && (
                    <div className="space-y-1.5">
                      <p className="text-[9px] font-bold uppercase tracking-wider text-slate-400">
                        Conditional Sections
                      </p>
                      {branch.sections.map((sec) => (
                        <div
                          key={sec.header.id}
                          className="p-2 rounded-lg bg-indigo-50/60 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-800/70 space-y-1.5"
                        >
                          <div className="flex items-center justify-between gap-1.5">
                            <button
                              type="button"
                              onClick={() => onSelectField?.(sec.header.id)}
                              className="flex items-center gap-1.5 min-w-0 flex-1 text-left group"
                              title="Click to edit this conditional section"
                            >
                              <FolderKanban className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                              <span className="text-[11px] font-bold text-indigo-950 dark:text-indigo-100 truncate group-hover:underline">
                                {sec.header.sectionTitle || sec.header.label}
                              </span>
                              <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-indigo-100 dark:bg-indigo-900/70 text-indigo-700 dark:text-indigo-300 font-mono shrink-0">
                                {sec.childFields.length} {sec.childFields.length === 1 ? "field" : "fields"}
                              </span>
                            </button>
                            <div className="flex items-center gap-0.5 shrink-0">
                              {!isReadOnly && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      branchActions?.onAddFieldInsideSection?.(sec.header.id, newFieldType)
                                    }
                                    className="px-1.5 py-0.5 rounded bg-indigo-600 hover:bg-indigo-700 text-white text-[9px] font-bold flex items-center gap-0.5"
                                    title={`Add a ${getFieldLabel(newFieldType)} inside this section`}
                                  >
                                    <Plus className="w-2.5 h-2.5" />
                                    Field
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      branchActions?.onUnlinkItemFromOption?.(
                                        field.id,
                                        effectiveVal,
                                        sec.header.id
                                      )
                                    }
                                    className="p-1 rounded text-slate-400 hover:text-amber-600"
                                    title="Unlink section from this option"
                                  >
                                    <Unlink className="w-3 h-3" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => branchActions?.onDeleteBranchItem?.(sec.header.id)}
                                    className="p-1 rounded text-slate-400 hover:text-rose-600"
                                    title="Delete conditional section and its fields"
                                  >
                                    <Trash2 className="w-3 h-3" />
                                  </button>
                                </>
                              )}
                            </div>
                          </div>
                          {sec.childFields.length > 0 && (
                            <div className="pl-4 space-y-0.5">
                              {sec.childFields.map((cf) => (
                                <button
                                  key={cf.id}
                                  type="button"
                                  onClick={() => onSelectField?.(cf.id)}
                                  className="w-full flex items-center gap-1.5 text-left text-[10px] text-slate-600 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-indigo-400 py-0.5 truncate"
                                >
                                  <span>{getFieldIcon(cf.type)}</span>
                                  <span className="truncate">{cf.label}</span>
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                  {totalBranchItems === 0 && (
                    <p className="text-[10px] text-slate-400 italic">
                      No fields or sections attached yet. Add a conditional field or section below.
                    </p>
                  )}

                  {/* Quick-Add Controls */}
                  {!isReadOnly && (
                    <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
                      {/* 1. Add Conditional Field */}
                      <div className="flex items-center gap-1.5">
                        <select
                          value={newFieldType}
                          onChange={(e) => setNewFieldType(parseQuickFieldType(e.target.value))}
                          className={`${inputClass} flex-1 py-1.5`}
                          aria-label="Field type to add"
                        >
                          {QUICK_BRANCH_FIELD_TYPES.map((t) => (
                            <option key={t.type} value={t.type}>
                              {t.label}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() =>
                            branchActions?.onAddFieldForOption?.(field.id, effectiveVal, newFieldType)
                          }
                          className="px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[10px] font-bold flex items-center gap-1 shrink-0 transition-colors"
                        >
                          <Plus className="w-3 h-3" />
                          Add Field
                        </button>
                      </div>

                      {/* 2. Add Conditional Section */}
                      <div className="space-y-1.5 p-2 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            value={newSectionTitle}
                            onChange={(e) => setNewSectionTitle(e.target.value)}
                            placeholder={`New Section Title (e.g. ${displayVal} Details)`}
                            className={`${inputClass} flex-1 py-1.5`}
                          />
                          <button
                            type="button"
                            onClick={() => {
                              branchActions?.onAddSectionForOption?.(
                                field.id,
                                effectiveVal,
                                newSectionTitle.trim() || `${displayVal} Details`,
                                sectionStarterType === "none" ? undefined : sectionStarterType
                              );
                              setNewSectionTitle("");
                            }}
                            className="px-2.5 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-700 text-white text-[10px] font-bold flex items-center gap-1 shrink-0 transition-colors"
                          >
                            <FolderPlus className="w-3 h-3" />
                            Add Section
                          </button>
                        </div>
                        <div className="flex items-center justify-between gap-2 text-[9px] text-slate-500">
                          <span>Starter field inside new section:</span>
                          <select
                            value={sectionStarterType}
                            onChange={(e) => {
                              const val = e.target.value;
                              setSectionStarterType(val === "none" ? "none" : parseQuickFieldType(val));
                            }}
                            className="px-1.5 py-0.5 text-[10px] rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                          >
                            {QUICK_BRANCH_FIELD_TYPES.map((t) => (
                              <option key={t.type} value={t.type}>
                                {t.label}
                              </option>
                            ))}
                            <option value="none">Empty Section</option>
                          </select>
                        </div>
                      </div>

                      {/* 3. Link Existing Field or Section */}
                      {availableToLink.length > 0 && (
                        <div>
                          {showLinkPickerForOptionId !== option.id ? (
                            <button
                              type="button"
                              onClick={() => setShowLinkPickerForOptionId(option.id)}
                              className="text-[10px] text-indigo-600 dark:text-indigo-400 hover:underline font-semibold flex items-center gap-1"
                            >
                              <Link2 className="w-3 h-3" />
                              Link an existing field or section to &ldquo;{displayVal}&rdquo;
                            </button>
                          ) : (
                            <div className="flex items-center gap-1.5">
                              <select
                                defaultValue=""
                                onChange={(e) => {
                                  const targetId = e.target.value;
                                  if (targetId) {
                                    branchActions?.onLinkExistingItemToOption?.(
                                      field.id,
                                      effectiveVal,
                                      targetId
                                    );
                                    setShowLinkPickerForOptionId(null);
                                  }
                                }}
                                className={`${inputClass} flex-1 py-1.5`}
                              >
                                <option value="">— Select existing field or section —</option>
                                {availableToLink.map((item) => (
                                  <option key={item.id} value={item.id}>
                                    {item.type === "section-header"
                                      ? `[Section] ${item.sectionTitle || item.label}`
                                      : `${item.label} (${getFieldLabel(item.type)})`}
                                  </option>
                                ))}
                              </select>
                              <button
                                type="button"
                                onClick={() => setShowLinkPickerForOptionId(null)}
                                className="px-2 py-1 text-[10px] text-slate-500 hover:text-slate-700"
                              >
                                Cancel
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}

        {!isReadOnly && (
          <button
            type="button"
            onClick={handleAddOption}
            className="w-full flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl border border-dashed border-indigo-300 dark:border-indigo-800 text-xs text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 font-semibold transition-colors"
          >
            <Plus className="w-4 h-4" />
            Add New Choice Option
          </button>
        )}
      </div>
    </LabeledSection>
  );
}
