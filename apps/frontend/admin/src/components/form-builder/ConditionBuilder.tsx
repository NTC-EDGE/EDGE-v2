"use client";

import React, { useState, useMemo } from "react";
import {
  Sliders,
  ChevronDown,
  ChevronUp,
  X,
  Check,
  Building2,
  Layers,
  User,
  GitBranch,
  Info,
  Plus,
  Trash2,
  ShieldAlert,
  AlertTriangle,
} from "lucide-react";
import {
  ConditionalAction,
  ConditionalBehaviorRule,
  ConditionCombinator,
  FieldCondition,
  FieldDependencyRule,
  FormField,
  FormSchema,
  ServiceVariantToolbarItem,
} from "./types";
import { generateId, parseFieldCondition } from "./utils";
import { detectCircularDependency, getDependencyOrderWarnings } from "./utils/conditionGraph";
import {
  NTC_SERVICES,
  NTC_GLOBAL_VARIANTS,
  NTC_GLOBAL_ELEMENTS,
  NTC_CATALOG,
} from "./ntcCatalogConstants";

type DepOperator = "equals" | "not_equals" | "contains" | "is_not_empty" | "is_empty";

const APPLICANT_TYPE_OPTIONS: Array<{ key: "all" | "individual" | "company"; label: string }> = [
  { key: "all", label: "All Applicants" },
  { key: "individual", label: "Individual" },
  { key: "company", label: "Company / Juridical" },
];

function parseDepOperator(val: string): DepOperator {
  if (
    val === "equals" ||
    val === "not_equals" ||
    val === "contains" ||
    val === "is_not_empty" ||
    val === "is_empty"
  ) {
    return val;
  }
  return "equals";
}

const KNOWN_PARENT_FIELD_IDS: Record<string, string> = {
  loss_reason: "fd000000-0000-0000-0000-000000000313",
  complaint_types: "fd000000-0000-0000-0000-000000000327",
  knownByAnotherName: "fd000000-0000-0000-0000-000000000234",
};

function getParentSelectionKey(pf: FormField): string {
  if (typeof pf.fieldKey === "string" && pf.fieldKey.trim().length > 0) {
    return pf.fieldKey.trim();
  }
  return pf.id;
}

function matchesParentField(pf: FormField, rawTarget: string | undefined): boolean {
  if (!rawTarget) return false;
  const trimmed = rawTarget.trim().toLowerCase();
  if (typeof pf.fieldKey === "string" && pf.fieldKey.trim().toLowerCase() === trimmed) return true;
  if (pf.id.trim().toLowerCase() === trimmed) return true;
  const mappedId = KNOWN_PARENT_FIELD_IDS[rawTarget];
  if (mappedId && pf.id.toLowerCase() === mappedId.toLowerCase()) return true;
  const normTarget = rawTarget.toLowerCase().replace(/[^a-z0-9]/g, "");
  const normLabel = pf.label.toLowerCase().replace(/[^a-z0-9]/g, "");
  return normTarget.length > 0 && normLabel === normTarget;
}

function parseConditionalAction(val: string): ConditionalAction {
  if (
    val === "show" ||
    val === "hide" ||
    val === "disable_on_client" ||
    val === "evaluator_only" ||
    val === "require_on_client"
  ) {
    return val;
  }
  return "disable_on_client";
}

interface ConditionBuilderProps {
  field: FormField;
  form?: FormSchema | null;
  formVariants?: ServiceVariantToolbarItem[];
  onUpdateField: (updates: Partial<FormField>) => void;
}

export function ConditionBuilder({
  field,
  form,
  formVariants = [],
  onUpdateField,
}: ConditionBuilderProps) {
  const [activeTab, setActiveTab] = useState<
    "services" | "variants" | "elements" | "applicant" | "field" | "behavior" | null
  >(null);
  const [cycleError, setCycleError] = useState<string | null>(null);
  const [showAllServices, setShowAllServices] = useState(false);
  const [showAllVariants, setShowAllVariants] = useState(false);
  const [showAllElements, setShowAllElements] = useState(false);

  // Extract condition from field.condition or parse from field.visibilityCondition
  const condition: FieldCondition = useMemo(() => {
    if (field.condition && typeof field.condition === "object") {
      return field.condition;
    }
    return parseFieldCondition(field.visibilityCondition) ?? {};
  }, [field.condition, field.visibilityCondition]);

  const selectedServices = condition.services ?? [];
  const selectedVariants = (condition.variants ?? []).filter((v) => v !== "__NONE__");
  const excludedVariants = condition.excludedVariants ?? [];
  const selectedApplicationTypes = condition.applicationTypes ?? [];
  const selectedElements = condition.elements ?? [];
  const selectedApplicantTypes = condition.applicantTypes ?? [];
  const fieldDependencies = condition.fieldDependencies ?? [];
  const combinator: ConditionCombinator = condition.combinator ?? "AND";
  const behaviorRules = condition.behaviorRules ?? [];

  const hasAnyCondition =
    selectedServices.length > 0 ||
    selectedVariants.length > 0 ||
    (condition.variants?.includes("__NONE__") ?? false) ||
    excludedVariants.length > 0 ||
    selectedApplicationTypes.length > 0 ||
    selectedElements.length > 0 ||
    selectedApplicantTypes.length > 0 ||
    fieldDependencies.length > 0 ||
    behaviorRules.length > 0;

  // Catalog data for the current form's associated service (case-insensitive & fuzzy match)
  const currentServiceCatalog = useMemo(() => {
    if (!form?.serviceName) return null;
    const direct = NTC_CATALOG[form.serviceName];
    if (direct) return direct;

    const targetUpper = form.serviceName.toUpperCase().trim();
    const upperMatch = NTC_CATALOG[targetUpper];
    if (upperMatch) return upperMatch;

    for (const [key, item] of Object.entries(NTC_CATALOG)) {
      const keyUpper = key.toUpperCase().trim();
      if (keyUpper === targetUpper || keyUpper.includes(targetUpper) || targetUpper.includes(keyUpper)) {
        return item;
      }
    }
    return null;
  }, [form?.serviceName]);

  const availableServices = NTC_SERVICES;

  const availableVariants = useMemo(() => {
    const list: string[] = [];
    // Prioritize real Service Variants linked to this Form!
    for (const fv of formVariants) {
      if (fv.name && !list.includes(fv.name)) {
        list.push(fv.name);
      }
    }
    if (!showAllVariants && list.length > 0) {
      for (const sv of selectedVariants) {
        if (sv && !list.includes(sv)) list.push(sv);
      }
      return list;
    }
    if (currentServiceCatalog && currentServiceCatalog.variants.length > 0) {
      for (const v of currentServiceCatalog.variants) {
        if (!list.includes(v)) list.push(v);
      }
    }
    if (selectedServices.length > 0) {
      for (const s of selectedServices) {
        const item = NTC_CATALOG[s] ?? NTC_CATALOG[s.toUpperCase().trim()];
        if (item) {
          for (const v of item.variants) {
            if (!list.includes(v)) list.push(v);
          }
        }
      }
    }
    if (showAllVariants || list.length === 0) {
      for (const v of NTC_GLOBAL_VARIANTS) {
        if (!list.includes(v)) list.push(v);
      }
    }
    return list;
  }, [showAllVariants, formVariants, selectedVariants, currentServiceCatalog, selectedServices]);

  const availableApplicationTypes = useMemo(() => {
    const list: string[] = [];
    for (const fv of formVariants) {
      if (fv.applicationType && !list.includes(fv.applicationType)) {
        list.push(fv.applicationType);
      }
    }
    if (currentServiceCatalog && currentServiceCatalog.applicationTypes.length > 0) {
      for (const t of currentServiceCatalog.applicationTypes) {
        if (!list.includes(t)) list.push(t);
      }
    }
    if (selectedServices.length > 0) {
      for (const s of selectedServices) {
        const item = NTC_CATALOG[s] ?? NTC_CATALOG[s.toUpperCase().trim()];
        if (item) {
          for (const t of item.applicationTypes) {
            if (!list.includes(t)) list.push(t);
          }
        }
      }
    }
    return list;
  }, [formVariants, currentServiceCatalog, selectedServices]);

  const availableElements = useMemo(() => {
    if (!showAllElements && currentServiceCatalog && currentServiceCatalog.elements.length > 0) {
      return currentServiceCatalog.elements;
    }
    return NTC_GLOBAL_ELEMENTS;
  }, [showAllElements, currentServiceCatalog]);

  const candidateParentFields = useMemo(() => {
    return (form?.fields ?? []).filter(
      (f) => f.id !== field.id && f.type !== "section-header" && f.type !== "divider"
    );
  }, [form?.fields, field.id]);

  const updateCondition = (newCondition: FieldCondition) => {
    if (form?.fields) {
      const cycleCheck = detectCircularDependency(form.fields, field.id, newCondition);
      if (cycleCheck.hasCycle) {
        setCycleError(`Circular dependency blocked: ${cycleCheck.cyclePath.join(" → ")}`);
        return;
      }
    }
    setCycleError(null);

    const hasRules = Boolean(
      (newCondition.services && newCondition.services.length > 0) ||
      (newCondition.variants && newCondition.variants.length > 0) ||
      (newCondition.excludedVariants && newCondition.excludedVariants.length > 0) ||
      (newCondition.applicationTypes && newCondition.applicationTypes.length > 0) ||
      (newCondition.elements && newCondition.elements.length > 0) ||
      (newCondition.applicantTypes && newCondition.applicantTypes.length > 0) ||
      (newCondition.fieldDependencies && newCondition.fieldDependencies.length > 0) ||
      (newCondition.behaviorRules && newCondition.behaviorRules.length > 0)
    );

    if (!hasRules) {
      onUpdateField({
        condition: undefined,
        visibilityCondition: undefined,
      });
    } else {
      onUpdateField({
        condition: newCondition,
        visibilityCondition: JSON.stringify(newCondition),
      });
    }
  };

  const toggleService = (service: string) => {
    const exists = selectedServices.includes(service);
    const updated = exists
      ? selectedServices.filter((s) => s !== service)
      : [...selectedServices, service];
    updateCondition({
      ...condition,
      services: updated.length > 0 ? updated : undefined,
    });
  };

  const toggleVariant = (variant: string) => {
    const exists = selectedVariants.includes(variant);
    const updated = exists
      ? selectedVariants.filter((v) => v !== variant)
      : [...selectedVariants, variant];
    updateCondition({
      ...condition,
      variants: updated.length > 0 ? updated : undefined,
    });
  };

  const toggleApplicationType = (appType: string) => {
    const exists = selectedApplicationTypes.includes(appType);
    const updated = exists
      ? selectedApplicationTypes.filter((t) => t !== appType)
      : [...selectedApplicationTypes, appType];
    updateCondition({
      ...condition,
      applicationTypes: updated.length > 0 ? updated : undefined,
    });
  };

  const toggleElement = (element: string) => {
    const exists = selectedElements.includes(element);
    const updated = exists
      ? selectedElements.filter((e) => e !== element)
      : [...selectedElements, element];
    updateCondition({
      ...condition,
      elements: updated.length > 0 ? updated : undefined,
    });
  };

  const setApplicantType = (type: "all" | "individual" | "company") => {
    if (type === "all") {
      updateCondition({
        ...condition,
        applicantTypes: undefined,
      });
    } else {
      updateCondition({
        ...condition,
        applicantTypes: [type],
      });
    }
  };

  const setFieldDependenciesList = (nextDeps: FieldDependencyRule[]) => {
    const cleaned = nextDeps
      .filter((d) => d.fieldKey.trim().length > 0)
      .map((d) => ({
        fieldKey: d.fieldKey.trim(),
        operator: d.operator,
        ...(d.value !== undefined ? { value: d.value } : {}),
      }));
    updateCondition({
      ...condition,
      combinator: cleaned.length > 1 ? combinator : undefined,
      fieldDependencies: cleaned.length > 0 ? cleaned : undefined,
    });
  };

  const handleAddDependencyRow = () => {
    const firstCandidate = candidateParentFields[0];
    if (!firstCandidate) return;
    const defaultVal = firstCandidate.options?.[0]?.value || firstCandidate.options?.[0]?.label || "";
    setFieldDependenciesList([
      ...fieldDependencies,
      { fieldKey: getParentSelectionKey(firstCandidate), operator: "equals", value: defaultVal },
    ]);
  };

  const handleUpdateDependencyRow = (idx: number, patch: Partial<FieldDependencyRule>) => {
    const updated = fieldDependencies.map((dep, i) => {
      if (i !== idx) return dep;
      const merged: FieldDependencyRule = { ...dep, ...patch, fieldId: undefined };
      if (merged.operator === "is_empty" || merged.operator === "is_not_empty") {
        merged.value = undefined;
      }
      return merged;
    });
    setFieldDependenciesList(updated);
  };

  const handleRemoveDependencyRow = (idx: number) => {
    setFieldDependenciesList(fieldDependencies.filter((_, i) => i !== idx));
  };

  const handleAddBehaviorRule = () => {
    const defaultParent = candidateParentFields[0];
    const newRule: ConditionalBehaviorRule = {
      id: generateId(),
      action: "disable_on_client",
      combinator: "AND",
      fieldDependencies: defaultParent
        ? [
            {
              fieldKey: getParentSelectionKey(defaultParent),
              operator: "equals",
              value: defaultParent.options?.[0]?.value || defaultParent.options?.[0]?.label || "",
            },
          ]
        : undefined,
      noticeText: "Locked on Client — Editable by NTC Evaluator",
    };
    updateCondition({
      ...condition,
      behaviorRules: [...behaviorRules, newRule],
    });
  };

  const handleUpdateBehaviorRule = (ruleId: string, patch: Partial<ConditionalBehaviorRule>) => {
    const updated = behaviorRules.map((r) => (r.id === ruleId ? { ...r, ...patch } : r));
    updateCondition({
      ...condition,
      behaviorRules: updated.length > 0 ? updated : undefined,
    });
  };

  const handleRemoveBehaviorRule = (ruleId: string) => {
    const updated = behaviorRules.filter((r) => r.id !== ruleId);
    updateCondition({
      ...condition,
      behaviorRules: updated.length > 0 ? updated : undefined,
    });
  };

  const clearAllConditions = () => {
    setCycleError(null);
    onUpdateField({
      condition: undefined,
      visibilityCondition: undefined,
    });
    setActiveTab(null);
  };

  const dependencyOrderWarnings = useMemo(() => {
    if (!form?.fields || fieldDependencies.length === 0) return [];
    return getDependencyOrderWarnings(form.fields, field.id, fieldDependencies);
  }, [form?.fields, field.id, fieldDependencies]);

  return (
    <div className="space-y-3 p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800">
      {/* Visibility Mode Switch */}
      <div className="flex items-center justify-between">
        <div>
          <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300 block">
            Visibility Mode
          </label>
          <p className="text-[10px] text-slate-400">
            {hasAnyCondition
              ? "Shows conditionally based on rules below"
              : "Always visible to all applicants"}
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              if (hasAnyCondition) {
                clearAllConditions();
              } else {
                setActiveTab("variants");
              }
            }}
            className={`px-2.5 py-1 rounded-md text-[10px] font-bold transition-all ${
              hasAnyCondition
                ? "bg-indigo-600 text-white shadow-sm"
                : "bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-300"
            }`}
          >
            {hasAnyCondition ? "Conditional" : "Always Visible"}
          </button>
        </div>
      </div>

      {/* Condition Summary Chip Bar */}
      {hasAnyCondition && (
        <div className="p-2 rounded-lg bg-indigo-50/60 dark:bg-indigo-950/30 border border-indigo-200/60 dark:border-indigo-800/50 space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-700 dark:text-indigo-300 flex items-center gap-1">
              <Sliders className="w-3 h-3" />
              Active Filters
            </span>
            <button
              type="button"
              onClick={clearAllConditions}
              className="text-[10px] text-slate-400 hover:text-rose-500 font-semibold"
            >
              Reset to Always Visible
            </button>
          </div>
          <div className="flex flex-wrap gap-1">
            {selectedServices.length > 0 && (
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] bg-blue-100 dark:bg-blue-900/40 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800">
                <Building2 className="w-2.5 h-2.5" />
                {selectedServices.length} Service{selectedServices.length > 1 ? "s" : ""}
              </span>
            )}
            {selectedVariants.length > 0 && (
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] bg-purple-100 dark:bg-purple-900/40 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800">
                <GitBranch className="w-2.5 h-2.5" />
                {selectedVariants.join(", ")}
              </span>
            )}
            {selectedApplicationTypes.length > 0 && (
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] bg-violet-100 dark:bg-violet-900/40 text-violet-700 dark:text-violet-300 border border-violet-200 dark:border-violet-800">
                <Layers className="w-2.5 h-2.5" />
                {selectedApplicationTypes.length} App Type{selectedApplicationTypes.length > 1 ? "s" : ""}
              </span>
            )}
            {selectedElements.length > 0 && (
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                {selectedElements.length} Element{selectedElements.length > 1 ? "s" : ""}
              </span>
            )}
            {selectedApplicantTypes.length > 0 && (
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                <User className="w-2.5 h-2.5" />
                {selectedApplicantTypes[0] === "individual" ? "Individual Only" : "Company Only"}
              </span>
            )}
            {fieldDependencies.length > 0 && (
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] bg-indigo-100 dark:bg-indigo-900/40 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
                {fieldDependencies.length === 1
                  ? `Depends on ${candidateParentFields.find((f) => matchesParentField(f, fieldDependencies[0]?.fieldKey || fieldDependencies[0]?.fieldId))?.label || fieldDependencies[0]?.fieldKey || "Field"}`
                  : `${fieldDependencies.length} Field Rules (${combinator})`}
              </span>
            )}
            {behaviorRules.length > 0 && (
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] bg-teal-100 dark:bg-teal-900/40 text-teal-700 dark:text-teal-300 border border-teal-200 dark:border-teal-800">
                <ShieldAlert className="w-2.5 h-2.5" />
                {behaviorRules.length} Conditional Action{behaviorRules.length > 1 ? "s" : ""}
              </span>
            )}
          </div>
        </div>
      )}

      {cycleError && (
        <div className="p-2 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-[10px] font-semibold flex items-start gap-1.5">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <span>{cycleError}</span>
        </div>
      )}

      {/* Accordion Categories */}
      <div className="space-y-1.5 pt-1">
        {/* 1. Services Filter */}
        <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden bg-white dark:bg-slate-900">
          <button
            type="button"
            onClick={() => setActiveTab(activeTab === "services" ? null : "services")}
            className="w-full flex items-center justify-between p-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
          >
            <div className="flex items-center gap-1.5 min-w-0">
              <Building2 className="w-3.5 h-3.5 text-blue-500 shrink-0" />
              <span className="text-[11px] font-semibold text-slate-800 dark:text-slate-200 truncate">
                Service Scope (For Shared Forms)
              </span>
              {selectedServices.length > 0 && (
                <span className="text-[9px] font-bold px-1.5 py-0.2 rounded-full bg-blue-100 dark:bg-blue-900 text-blue-700 dark:text-blue-300 font-mono">
                  {selectedServices.length}
                </span>
              )}
            </div>
            {activeTab === "services" ? (
              <ChevronUp className="w-3.5 h-3.5 text-slate-400" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
            )}
          </button>

          {activeTab === "services" && (
            <div className="p-2.5 border-t border-slate-100 dark:border-slate-800 space-y-2">
              <p className="text-[10px] text-slate-400">
                Select which service(s) this field applies to. Leave unselected if this field applies to all services using this form.
              </p>
              <div className="max-h-48 overflow-y-auto space-y-1 pr-1">
                {(showAllServices ? availableServices : availableServices.slice(0, 8)).map(
                  (svc) => {
                    const isSelected = selectedServices.includes(svc);
                    return (
                      <button
                        key={svc}
                        type="button"
                        onClick={() => toggleService(svc)}
                        className={`w-full flex items-center justify-between p-1.5 rounded text-left text-[11px] transition-colors ${
                          isSelected
                            ? "bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 text-blue-800 dark:text-blue-200 font-medium"
                            : "hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300"
                        }`}
                      >
                        <span className="truncate pr-1">{svc}</span>
                        {isSelected && <Check className="w-3 h-3 text-blue-600 shrink-0" />}
                      </button>
                    );
                  }
                )}
              </div>
              {availableServices.length > 8 && (
                <button
                  type="button"
                  onClick={() => setShowAllServices(!showAllServices)}
                  className="text-[10px] text-indigo-600 dark:text-indigo-400 hover:underline font-semibold"
                >
                  {showAllServices
                    ? "Show less"
                    : `Show all ${availableServices.length} services...`}
                </button>
              )}
            </div>
          )}
        </div>

        {/* 2. Application Types & Variants Filter */}
        <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden bg-white dark:bg-slate-900">
          <button
            type="button"
            onClick={() => setActiveTab(activeTab === "variants" ? null : "variants")}
            className="w-full flex items-center justify-between p-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
          >
            <div className="flex items-center gap-1.5 min-w-0">
              <GitBranch className="w-3.5 h-3.5 text-purple-500 shrink-0" />
              <span className="text-[11px] font-semibold text-slate-800 dark:text-slate-200 truncate">
                Variants & Application Types
              </span>
              {(selectedVariants.length > 0 || selectedApplicationTypes.length > 0) && (
                <span className="text-[9px] font-bold px-1.5 py-0.2 rounded-full bg-purple-100 dark:bg-purple-900 text-purple-700 dark:text-purple-300 font-mono">
                  {selectedVariants.length + selectedApplicationTypes.length}
                </span>
              )}
            </div>
            {activeTab === "variants" ? (
              <ChevronUp className="w-3.5 h-3.5 text-slate-400" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
            )}
          </button>

          {activeTab === "variants" && (
            <div className="p-2.5 border-t border-slate-100 dark:border-slate-800 space-y-3">
              {/* Variants (NEW, RENEWAL, FIRST TAKER, etc.) */}
              <div>
                <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block mb-1.5">
                  Filing Variants (Exact NTC Terms)
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {availableVariants.map((v) => {
                    const isSelected = selectedVariants.includes(v);
                    return (
                      <button
                        key={v}
                        type="button"
                        onClick={() => toggleVariant(v)}
                        className={`px-2 py-1 rounded text-[11px] font-medium transition-all ${
                          isSelected
                            ? "bg-purple-600 text-white shadow-sm"
                            : "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200"
                        }`}
                      >
                        {v}
                      </button>
                    );
                  })}
                </div>
                {(formVariants.length > 0 || (currentServiceCatalog && currentServiceCatalog.variants.length > 0)) && (
                  <button
                    type="button"
                    onClick={() => setShowAllVariants(!showAllVariants)}
                    className="text-[10px] text-indigo-600 dark:text-indigo-400 hover:underline font-semibold mt-1.5 block"
                  >
                    {showAllVariants ? "Show form-linked variants only" : "Show all NTC variants..."}
                  </button>
                )}
              </div>

              {/* Specific Application Types (Radiotelegraphy, Aircraft, etc.) */}
              {availableApplicationTypes.length > 0 && (
                <div>
                  <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block mb-1.5">
                    Application Types for this Service
                  </label>
                  <div className="max-h-36 overflow-y-auto space-y-1">
                    {availableApplicationTypes.map((appType) => {
                      const isSelected = selectedApplicationTypes.includes(appType);
                      return (
                        <button
                          key={appType}
                          type="button"
                          onClick={() => toggleApplicationType(appType)}
                          className={`w-full flex items-center justify-between p-1.5 rounded text-left text-[11px] transition-colors ${
                            isSelected
                              ? "bg-purple-50 dark:bg-purple-950/40 border border-purple-200 dark:border-purple-800 text-purple-800 dark:text-purple-200 font-medium"
                              : "hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300"
                          }`}
                        >
                          <span className="truncate pr-1">{appType}</span>
                          {isSelected && <Check className="w-3 h-3 text-purple-600 shrink-0" />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* 3. Elements Filter */}
        <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden bg-white dark:bg-slate-900">
          <button
            type="button"
            onClick={() => setActiveTab(activeTab === "elements" ? null : "elements")}
            className="w-full flex items-center justify-between p-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
          >
            <div className="flex items-center gap-1.5 min-w-0">
              <Layers className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
              <span className="text-[11px] font-semibold text-slate-800 dark:text-slate-200 truncate">
                Exam / Station Elements
              </span>
              {selectedElements.length > 0 && (
                <span className="text-[9px] font-bold px-1.5 py-0.2 rounded-full bg-emerald-100 dark:bg-emerald-900 text-emerald-700 dark:text-emerald-300 font-mono">
                  {selectedElements.length}
                </span>
              )}
            </div>
            {activeTab === "elements" ? (
              <ChevronUp className="w-3.5 h-3.5 text-slate-400" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
            )}
          </button>

          {activeTab === "elements" && (
            <div className="p-2.5 border-t border-slate-100 dark:border-slate-800 space-y-2">
              <p className="text-[10px] text-slate-400">
                Filter by exam element or station class (e.g. 1RTG, 1PHN, Class A, MAIN, BRANCH).
              </p>
              <div className="max-h-44 overflow-y-auto space-y-1 pr-1">
                {availableElements.map((elem) => {
                  const isSelected = selectedElements.includes(elem);
                  return (
                    <button
                      key={elem}
                      type="button"
                      onClick={() => toggleElement(elem)}
                      className={`w-full flex items-center justify-between p-1.5 rounded text-left text-[11px] transition-colors ${
                        isSelected
                          ? "bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 font-medium"
                          : "hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300"
                      }`}
                    >
                      <span className="truncate pr-1">{elem}</span>
                      {isSelected && <Check className="w-3 h-3 text-emerald-600 shrink-0" />}
                    </button>
                  );
                })}
              </div>
              {currentServiceCatalog && currentServiceCatalog.elements.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowAllElements(!showAllElements)}
                  className="text-[10px] text-indigo-600 dark:text-indigo-400 hover:underline font-semibold"
                >
                  {showAllElements ? "Show service-specific elements only" : "Show all NTC elements..."}
                </button>
              )}
            </div>
          )}
        </div>

        {/* 4. Applicant Entity Type */}
        <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden bg-white dark:bg-slate-900">
          <button
            type="button"
            onClick={() => setActiveTab(activeTab === "applicant" ? null : "applicant")}
            className="w-full flex items-center justify-between p-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
          >
            <div className="flex items-center gap-1.5 min-w-0">
              <User className="w-3.5 h-3.5 text-amber-500 shrink-0" />
              <span className="text-[11px] font-semibold text-slate-800 dark:text-slate-200 truncate">
                Applicant Entity Type
              </span>
              {selectedApplicantTypes.length > 0 && (
                <span className="text-[9px] font-bold px-1.5 py-0.2 rounded-full bg-amber-100 dark:bg-amber-900 text-amber-700 dark:text-amber-300">
                  {selectedApplicantTypes[0]}
                </span>
              )}
            </div>
            {activeTab === "applicant" ? (
              <ChevronUp className="w-3.5 h-3.5 text-slate-400" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
            )}
          </button>

          {activeTab === "applicant" && (
            <div className="p-2.5 border-t border-slate-100 dark:border-slate-800">
              <div className="grid grid-cols-3 gap-1.5">
                {APPLICANT_TYPE_OPTIONS.map((opt) => {
                  const isSelected =
                    opt.key === "all"
                      ? selectedApplicantTypes.length === 0
                      : selectedApplicantTypes.includes(opt.key);
                  return (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => setApplicantType(opt.key)}
                      className={`py-1.5 px-2 rounded-lg text-[10px] font-semibold transition-all text-center ${
                        isSelected
                          ? "bg-amber-500 text-white shadow-sm"
                          : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-200"
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* 5. Parent Field Dependencies (Multi-Rule AND/OR) */}
        <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden bg-white dark:bg-slate-900">
          <button
            type="button"
            onClick={() => setActiveTab(activeTab === "field" ? null : "field")}
            className="w-full flex items-center justify-between p-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
          >
            <div className="flex items-center gap-1.5 min-w-0">
              <Sliders className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
              <span className="text-[11px] font-semibold text-slate-800 dark:text-slate-200 truncate">
                Field Dependencies (Inter-field Rules)
              </span>
              {fieldDependencies.length > 0 && (
                <span className="text-[9px] font-bold px-1.5 py-0.2 rounded-full bg-indigo-100 dark:bg-indigo-900 text-indigo-700 dark:text-indigo-300 font-mono">
                  {fieldDependencies.length} {fieldDependencies.length === 1 ? "Rule" : `Rules (${combinator})`}
                </span>
              )}
            </div>
            {activeTab === "field" ? (
              <ChevronUp className="w-3.5 h-3.5 text-slate-400" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
            )}
          </button>

          {activeTab === "field" && (
            <div className="p-2.5 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
              {candidateParentFields.length === 0 ? (
                <p className="text-[11px] text-amber-600 dark:text-amber-400">
                  Add at least one other field to your form to create dependencies.
                </p>
              ) : (
                <>
                  {fieldDependencies.length > 1 && (
                    <div className="flex items-center justify-between p-1.5 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                      <span className="text-[10px] font-semibold text-slate-600 dark:text-slate-300">
                        Match Mode:
                      </span>
                      <div className="flex items-center gap-1">
                        {(["AND", "OR"] as const).map((mode) => (
                          <button
                            key={mode}
                            type="button"
                            onClick={() => updateCondition({ ...condition, combinator: mode })}
                            className={`px-2 py-0.5 rounded text-[10px] font-bold transition-colors ${
                              combinator === mode
                                ? "bg-indigo-600 text-white"
                                : "bg-white dark:bg-slate-900 text-slate-500 border border-slate-200 dark:border-slate-700"
                            }`}
                          >
                            {mode === "AND" ? "ALL (AND)" : "ANY (OR)"}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {fieldDependencies.map((dep, depIdx) => {
                    const matchedParent = candidateParentFields.find((f) =>
                      matchesParentField(f, dep.fieldKey || dep.fieldId)
                    );
                    return (
                      <div
                        key={`dep-${depIdx}`}
                        className="p-2 rounded-lg bg-slate-50/70 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700 space-y-2"
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-[10px] font-bold text-slate-500">
                            {depIdx === 0 ? "When" : combinator} Rule #{depIdx + 1}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleRemoveDependencyRow(depIdx)}
                            className="p-0.5 text-slate-400 hover:text-rose-500 rounded"
                            title="Remove dependency rule"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>

                        <select
                          value={matchedParent ? getParentSelectionKey(matchedParent) : dep.fieldKey}
                          onChange={(e) => {
                            const newKey = e.target.value;
                            const pField = candidateParentFields.find(
                              (f) => getParentSelectionKey(f) === newKey
                            );
                            const defaultVal =
                              pField?.options?.[0]?.value || pField?.options?.[0]?.label || "";
                            handleUpdateDependencyRow(depIdx, {
                              fieldKey: newKey,
                              value:
                                dep.operator === "is_empty" || dep.operator === "is_not_empty"
                                  ? undefined
                                  : defaultVal,
                            });
                          }}
                          className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg"
                        >
                          <option value="">— Select parent field —</option>
                          {candidateParentFields.map((pf) => (
                            <option key={pf.id} value={getParentSelectionKey(pf)}>
                              {pf.label || "Untitled Field"} ({pf.fieldKey || pf.type})
                            </option>
                          ))}
                        </select>

                        <select
                          value={dep.operator}
                          onChange={(e) =>
                            handleUpdateDependencyRow(depIdx, {
                              operator: parseDepOperator(e.target.value),
                            })
                          }
                          className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg"
                        >
                          <option value="equals">Equals (Value matches)</option>
                          <option value="not_equals">Not Equals (Does not match)</option>
                          <option value="contains">Contains text</option>
                          <option value="is_not_empty">Has Any Value (Not empty)</option>
                          <option value="is_empty">Is Empty</option>
                        </select>

                        {dep.operator !== "is_not_empty" && dep.operator !== "is_empty" && (
                          matchedParent?.options && matchedParent.options.length > 0 ? (
                            <select
                              value={dep.value ?? ""}
                              onChange={(e) =>
                                handleUpdateDependencyRow(depIdx, { value: e.target.value })
                              }
                              className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg"
                            >
                              <option value="">— Select trigger choice —</option>
                              {matchedParent.options.map((opt) => (
                                <option key={opt.id} value={opt.value}>
                                  {opt.label} ({opt.value})
                                </option>
                              ))}
                            </select>
                          ) : (
                            <input
                              type="text"
                              value={dep.value ?? ""}
                              onChange={(e) =>
                                handleUpdateDependencyRow(depIdx, { value: e.target.value })
                              }
                              placeholder="e.g. Yes, Renewal, Verified..."
                              className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg"
                            />
                          )
                        )}
                      </div>
                    );
                  })}

                  <button
                    type="button"
                    onClick={handleAddDependencyRow}
                    className="w-full flex items-center justify-center gap-1 py-1.5 px-2.5 rounded-lg border border-dashed border-indigo-300 dark:border-indigo-700 text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/30 transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    {fieldDependencies.length === 0 ? "Add Field Dependency" : "Add Another Condition Row"}
                  </button>

                  {dependencyOrderWarnings.length > 0 && (
                    <div className="p-2 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 space-y-1">
                      {dependencyOrderWarnings.map((warn, wIdx) => (
                        <p key={`order-warn-${wIdx}`} className="text-[10px] text-amber-800 dark:text-amber-300 flex items-start gap-1">
                          <AlertTriangle className="w-3 h-3 shrink-0 mt-0.5" />
                          <span>{warn}</span>
                        </p>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </div>

        {/* 6. Conditional Behavior / Role-Lock Actions */}
        <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden bg-white dark:bg-slate-900">
          <button
            type="button"
            onClick={() => setActiveTab(activeTab === "behavior" ? null : "behavior")}
            className="w-full flex items-center justify-between p-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
          >
            <div className="flex items-center gap-1.5 min-w-0">
              <ShieldAlert className="w-3.5 h-3.5 text-teal-500 shrink-0" />
              <span className="text-[11px] font-semibold text-slate-800 dark:text-slate-200 truncate">
                Conditional Lock / Role Actions
              </span>
              {behaviorRules.length > 0 && (
                <span className="text-[9px] font-bold px-1.5 py-0.2 rounded-full bg-teal-100 dark:bg-teal-900 text-teal-700 dark:text-teal-300 font-mono">
                  {behaviorRules.length}
                </span>
              )}
            </div>
            {activeTab === "behavior" ? (
              <ChevronUp className="w-3.5 h-3.5 text-slate-400" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
            )}
          </button>

          {activeTab === "behavior" && (
            <div className="p-2.5 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
              <p className="text-[10px] text-slate-400 leading-snug">
                Conditionally lock this {field.type === "section-header" ? "section" : "field"} on the Client (while keeping it editable for NTC Evaluators), hide it from Client, or require it dynamically when a variant or parent field matches.
              </p>

              {behaviorRules.map((rule, rIdx) => {
                const dep = rule.fieldDependencies?.[0];
                const matchedParent = candidateParentFields.find((f) =>
                  matchesParentField(f, dep?.fieldKey || dep?.fieldId)
                );
                return (
                  <div
                    key={rule.id}
                    className="p-2.5 rounded-lg bg-teal-50/40 dark:bg-teal-950/20 border border-teal-200 dark:border-teal-800/60 space-y-2"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-bold text-teal-800 dark:text-teal-300">
                        Action Rule #{rIdx + 1}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleRemoveBehaviorRule(rule.id)}
                        className="p-0.5 text-slate-400 hover:text-rose-500 rounded"
                        title="Delete conditional action"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>

                    <div>
                      <label className="text-[9px] font-semibold text-slate-500 block mb-0.5">
                        Action When Matched
                      </label>
                      <select
                        value={rule.action}
                        onChange={(e) =>
                          handleUpdateBehaviorRule(rule.id, {
                            action: parseConditionalAction(e.target.value),
                          })
                        }
                        className="w-full px-2 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg"
                      >
                        <option value="disable_on_client">
                          Disable on Client (Evaluator Editable)
                        </option>
                        <option value="evaluator_only">
                          Evaluator Only (Hide on Client)
                        </option>
                        <option value="require_on_client">
                          Make Mandatory on Client
                        </option>
                        <option value="hide">Hide for Everyone</option>
                      </select>
                    </div>

                    {availableVariants.length > 0 && (
                      <div>
                        <label className="text-[9px] font-semibold text-slate-500 block mb-0.5">
                          Trigger Variant (Optional)
                        </label>
                        <select
                          value={rule.variants?.[0] ?? ""}
                          onChange={(e) =>
                            handleUpdateBehaviorRule(rule.id, {
                              variants: e.target.value ? [e.target.value] : undefined,
                            })
                          }
                          className="w-full px-2 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg"
                        >
                          <option value="">— Any Variant —</option>
                          {availableVariants.map((v) => (
                            <option key={v} value={v}>
                              {v}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    {candidateParentFields.length > 0 && (
                      <div className="space-y-1.5">
                        <label className="text-[9px] font-semibold text-slate-500 block">
                          Trigger Parent Field (Optional)
                        </label>
                        <select
                          value={matchedParent ? getParentSelectionKey(matchedParent) : dep?.fieldKey ?? ""}
                          onChange={(e) => {
                            const newKey = e.target.value;
                            if (!newKey) {
                              handleUpdateBehaviorRule(rule.id, { fieldDependencies: undefined });
                              return;
                            }
                            const pf = candidateParentFields.find(
                              (f) => getParentSelectionKey(f) === newKey
                            );
                            const defVal = pf?.options?.[0]?.value || pf?.options?.[0]?.label || "";
                            handleUpdateBehaviorRule(rule.id, {
                              fieldDependencies: [
                                {
                                  fieldKey: newKey,
                                  operator: dep?.operator ?? "equals",
                                  value: defVal,
                                },
                              ],
                            });
                          }}
                          className="w-full px-2 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg"
                        >
                          <option value="">— Any Field Value —</option>
                          {candidateParentFields.map((pf) => (
                            <option key={pf.id} value={getParentSelectionKey(pf)}>
                              {pf.label || "Untitled Field"} ({pf.fieldKey || pf.type})
                            </option>
                          ))}
                        </select>

                        {dep?.fieldKey && (
                          <div className="grid grid-cols-2 gap-1.5">
                            <select
                              value={dep.operator}
                              onChange={(e) => {
                                const nextOp = parseDepOperator(e.target.value);
                                handleUpdateBehaviorRule(rule.id, {
                                  fieldDependencies: [
                                    {
                                      fieldKey: dep.fieldKey,
                                      operator: nextOp,
                                      value:
                                        nextOp === "is_empty" || nextOp === "is_not_empty"
                                          ? undefined
                                          : dep.value,
                                    },
                                  ],
                                });
                              }}
                              className="px-2 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg"
                            >
                              <option value="equals">Equals</option>
                              <option value="not_equals">Not Equals</option>
                              <option value="contains">Contains</option>
                              <option value="is_not_empty">Not Empty</option>
                              <option value="is_empty">Is Empty</option>
                            </select>
                            {dep.operator !== "is_empty" && dep.operator !== "is_not_empty" && (
                              matchedParent?.options && matchedParent.options.length > 0 ? (
                                <select
                                  value={dep.value ?? ""}
                                  onChange={(e) =>
                                    handleUpdateBehaviorRule(rule.id, {
                                      fieldDependencies: [{ ...dep, value: e.target.value }],
                                    })
                                  }
                                  className="px-2 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg"
                                >
                                  <option value="">— Choice —</option>
                                  {matchedParent.options.map((o) => (
                                    <option key={o.id} value={o.value}>
                                      {o.label}
                                    </option>
                                  ))}
                                </select>
                              ) : (
                                <input
                                  type="text"
                                  value={dep.value ?? ""}
                                  onChange={(e) =>
                                    handleUpdateBehaviorRule(rule.id, {
                                      fieldDependencies: [{ ...dep, value: e.target.value }],
                                    })
                                  }
                                  placeholder="Value..."
                                  className="px-2 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg"
                                />
                              )
                            )}
                          </div>
                        )}
                      </div>
                    )}

                    {rule.action === "disable_on_client" && (
                      <div>
                        <label className="text-[9px] font-semibold text-slate-500 block mb-0.5">
                          Client Lock Notice
                        </label>
                        <input
                          type="text"
                          value={rule.noticeText ?? ""}
                          onChange={(e) =>
                            handleUpdateBehaviorRule(rule.id, { noticeText: e.target.value })
                          }
                          placeholder="e.g. To be filled by NTC Evaluator"
                          className="w-full px-2 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg"
                        />
                      </div>
                    )}
                  </div>
                );
              })}

              <button
                type="button"
                onClick={handleAddBehaviorRule}
                className="w-full flex items-center justify-center gap-1 py-1.5 px-2.5 rounded-lg border border-dashed border-teal-400 dark:border-teal-700 text-[11px] font-semibold text-teal-700 dark:text-teal-300 hover:bg-teal-50 dark:hover:bg-teal-950/30 transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Conditional Lock / Role Rule
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
