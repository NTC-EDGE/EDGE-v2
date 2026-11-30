"use client";

import React from "react";
import { Shield, Lock, EyeOff, Users, Eye } from "lucide-react";
import { FieldAccessMode, FieldAccessPolicy } from "../types";
import { LabeledSection, inputClass } from "./FieldEditorPrimitives";

const ACCESS_MODES: ReadonlyArray<{
  mode: FieldAccessMode;
  label: string;
  shortDesc: string;
  icon: React.ComponentType<{ className?: string }>;
  badgeClass: string;
}> = [
  {
    mode: "client_editable",
    label: "Client & Evaluator (Default)",
    shortDesc: "Applicant fills out on submission; Evaluator can review or correct.",
    icon: Users,
    badgeClass: "border-slate-200 dark:border-slate-700",
  },
  {
    mode: "client_readonly",
    label: "Client Disabled · Evaluator Editable",
    shortDesc: "Visible but locked on Client form (exempt from required); editable by NTC Evaluator.",
    icon: Lock,
    badgeClass: "border-amber-300 dark:border-amber-700 bg-amber-50/70 dark:bg-amber-950/30",
  },
  {
    mode: "evaluator_only",
    label: "Evaluator Only (Hidden on Client)",
    shortDesc: "Hidden from Client portal & bulk CSV; visible & editable exclusively by Evaluator.",
    icon: EyeOff,
    badgeClass: "border-violet-300 dark:border-violet-700 bg-violet-50/70 dark:bg-violet-950/30",
  },
  {
    mode: "readonly_all",
    label: "Read-Only (Display Only)",
    shortDesc: "Visible as reference information; non-editable for both Client and Evaluator.",
    icon: Eye,
    badgeClass: "border-slate-300 dark:border-slate-600 bg-slate-50 dark:bg-slate-800/60",
  },
];

export function AccessPolicyEditor({
  policy,
  isSection = false,
  disabled = false,
  onChange,
}: {
  policy?: FieldAccessPolicy;
  isSection?: boolean;
  disabled?: boolean;
  onChange: (nextPolicy: FieldAccessPolicy | undefined) => void;
}) {
  const currentMode: FieldAccessMode = policy?.mode ?? "client_editable";
  const isOfficialManaged = currentMode === "client_readonly" || currentMode === "evaluator_only";

  const handleSelectMode = (nextMode: FieldAccessMode) => {
    if (disabled) return;
    if (nextMode === "client_editable") {
      onChange(undefined);
      return;
    }
    onChange({
      mode: nextMode,
      clientDisabledNotice:
        nextMode === "client_readonly"
          ? policy?.clientDisabledNotice ?? "To be accomplished by NTC Evaluator"
          : undefined,
      requiredForEvaluator: policy?.requiredForEvaluator ?? false,
    });
  };

  return (
    <LabeledSection
      title={isSection ? "Section Role Access & Editability" : "Role Access & Editability"}
      icon={Shield}
      description={
        isSection
          ? "Control whether Clients can edit, view locked, or not see this entire section. Evaluators retain full access unless set to Read-Only."
          : "Control whether Clients can edit this field or if it is reserved for NTC Evaluators."
      }
    >
      <div className="space-y-1.5">
        {ACCESS_MODES.map((opt) => {
          const IconComp = opt.icon;
          const active = currentMode === opt.mode;
          return (
            <button
              key={opt.mode}
              type="button"
              disabled={disabled}
              onClick={() => handleSelectMode(opt.mode)}
              className={`w-full text-left p-2.5 rounded-xl border transition-all flex items-start gap-2.5 ${
                active
                  ? `${opt.badgeClass} ring-2 ring-indigo-500/40 border-indigo-400 dark:border-indigo-500`
                  : "border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-700"
              } ${disabled ? "opacity-60 cursor-not-allowed" : "cursor-pointer"}`}
            >
              <IconComp
                className={`w-4 h-4 shrink-0 mt-0.5 ${
                  active ? "text-indigo-600 dark:text-indigo-400" : "text-slate-400"
                }`}
              />
              <div className="min-w-0 flex-1">
                <p className="text-[11px] font-bold text-slate-800 dark:text-slate-100 leading-tight">
                  {opt.label}
                </p>
                <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-snug mt-0.5">
                  {opt.shortDesc}
                </p>
              </div>
            </button>
          );
        })}
      </div>

      {currentMode === "client_readonly" && (
        <div className="mt-2.5 p-2.5 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 space-y-2">
          <div>
            <label className="text-[10px] font-semibold text-amber-900 dark:text-amber-200 block mb-1">
              Client Locked Notice / Placeholder
            </label>
            <input
              type="text"
              disabled={disabled}
              value={policy?.clientDisabledNotice ?? ""}
              onChange={(e) =>
                onChange({
                  mode: "client_readonly",
                  clientDisabledNotice: e.target.value,
                  requiredForEvaluator: policy?.requiredForEvaluator,
                })
              }
              className={inputClass}
              placeholder="e.g. To be assigned by NTC Evaluator"
            />
          </div>
          <p className="text-[10px] text-amber-800 dark:text-amber-300 leading-tight">
            Client submission will <strong>never</strong> be blocked by this{" "}
            {isSection ? "section" : "field"} even if marked mandatory.
          </p>
        </div>
      )}

      {isOfficialManaged && (
        <label className="mt-2 flex items-center justify-between p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 cursor-pointer">
          <div>
            <span className="text-[11px] font-bold text-slate-800 dark:text-slate-200 block">
              Highlight as Required for Evaluator
            </span>
            <span className="text-[10px] text-slate-500 dark:text-slate-400">
              Flags this {isSection ? "section" : "field"} in the Evaluator review panel until filled.
            </span>
          </div>
          <input
            type="checkbox"
            disabled={disabled}
            checked={Boolean(policy?.requiredForEvaluator)}
            onChange={(e) =>
              onChange({
                mode: currentMode,
                clientDisabledNotice: policy?.clientDisabledNotice,
                requiredForEvaluator: e.target.checked,
              })
            }
            className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500"
          />
        </label>
      )}
    </LabeledSection>
  );
}
