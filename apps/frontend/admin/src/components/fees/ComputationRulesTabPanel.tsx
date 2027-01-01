"use client";

import React, { useMemo, useState } from "react";
import {
  GitBranch,
  Plus,
  Edit2,
  Trash2,
  Loader2,
  FileText,
  Sparkles,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  ChevronDown,
  ChevronRight,
} from "lucide-react";
import {
  ServiceVariantComputationRuleDto,
  UpsertComputationRulePayload,
} from "@edge/api";
import { Button } from "@/components/ui/button";
import { Pagination } from "@/components/ui/pagination";
import { showToast } from "@/components/ui/toast-notification";
import { useFeesService } from "@/services/feesService";
import {
  formatPredicateBadge,
  parseConditionsJson,
  parseFeeRatesJson,
} from "./computationRuleHelpers";
import { ComputationRuleEditorDialog } from "./ComputationRuleEditorDialog";
import { FeeComputationSimulatorPanel } from "./FeeComputationSimulatorPanel";

export interface ComputationRulesTabPanelProps {
  serviceVariantId: string;
  canManage: boolean;
  mode: "rules" | "simulator";
}

export function ComputationRulesTabPanel({
  serviceVariantId,
  canManage,
  mode,
}: ComputationRulesTabPanelProps) {
  const {
    useVariantComputationRules,
    createComputationRule,
    updateComputationRule,
    deleteComputationRule,
    syncVariantComputationRules,
  } = useFeesService();

  const [rulesPage, setRulesPage] = useState(1);
  const [rulesPageSize, setRulesPageSize] = useState(10);

  const { data: bundle, isLoading, mutate } = useVariantComputationRules(
    serviceVariantId,
    true,
    mode === "rules" ? rulesPage : 1,
    mode === "rules" ? rulesPageSize : 10
  );
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingRule, setEditingRule] = useState<ServiceVariantComputationRuleDto | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [issuesExpanded, setIssuesExpanded] = useState(false);

  const connectedFields = bundle?.connectedFormFields ?? [];
  const rules = bundle?.rules ?? [];
  const rulesTotalCount = bundle?.rulesTotalCount ?? rules.length;
  const syncStatus = bundle?.syncStatus ?? null;
  const syncIssues = syncStatus?.issues ?? [];

  const fieldLabelMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const f of connectedFields) {
      map.set(f.fieldId, f.label);
      if (typeof f.fieldKey === "string" && f.fieldKey.trim().length > 0) {
        map.set(f.fieldKey.trim(), f.label);
        map.set(f.fieldKey.trim().toLowerCase(), f.label);
      }
    }
    return map;
  }, [connectedFields]);

  const warningOrErrorIssues = useMemo(
    () => syncIssues.filter((i) => i.severity === "Error" || i.severity === "Warning"),
    [syncIssues]
  );

  const handleSaveRule = async (
    payload: UpsertComputationRulePayload,
    existingRuleId: string | null
  ) => {
    if (existingRuleId !== null) {
      await updateComputationRule(existingRuleId, payload);
      showToast.success("Conditional rule updated.");
    } else {
      await createComputationRule(serviceVariantId, payload);
      showToast.success("Conditional rule created.");
    }
    await mutate();
  };

  const handleDeleteRule = async (ruleId: string) => {
    setDeletingId(ruleId);
    try {
      await deleteComputationRule(ruleId);
      await mutate();
      showToast.success("Conditional rule removed.");
    } catch {
      showToast.error("Failed to remove conditional rule.");
    } finally {
      setDeletingId(null);
    }
  };

  const handleSyncNow = async () => {
    setSyncing(true);
    try {
      const updated = await syncVariantComputationRules(serviceVariantId);
      await mutate();
      if (updated && updated.relinkedRulesCount > 0) {
        showToast.success(`Synced ${updated.relinkedRulesCount} rule(s) to the active form.`);
      } else {
        showToast.success("Rules checked against active form.");
      }
    } catch {
      showToast.error("Failed to sync computation rules.");
    } finally {
      setSyncing(false);
    }
  };

  const handleRefreshForm = async () => {
    setRefreshing(true);
    try {
      await mutate();
    } finally {
      setRefreshing(false);
    }
  };

  if (isLoading) {
    return (
      <div className="py-12 flex flex-col items-center justify-center gap-2 text-slate-400">
        <Loader2 className="w-5 h-5 animate-spin text-indigo-500" />
        <span className="text-xs">Loading conditional rules and connected form...</span>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Connected Form Header & Sync Health */}
      <div className="rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 text-xs overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5">
          <div className="flex items-center gap-2 min-w-0 flex-wrap">
            <FileText className="w-4 h-4 text-indigo-500 shrink-0" />
            <span className="font-semibold text-slate-700 dark:text-slate-300 truncate">
              {bundle?.connectedFormName
                ? `Form: ${bundle.connectedFormName} (v${bundle.connectedFormVersion ?? "1.0"})`
                : "No active Form Builder form linked"}
            </span>
            {connectedFields.length > 0 && (
              <span className="px-2 py-0.5 rounded-md bg-indigo-50 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 text-[11px] font-semibold">
                {connectedFields.length} Fields
              </span>
            )}
            {syncStatus !== null && (
              <button
                type="button"
                onClick={() => {
                  if (syncIssues.length > 0) setIssuesExpanded((prev) => !prev);
                }}
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                  warningOrErrorIssues.length > 0
                    ? "bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800 cursor-pointer"
                    : syncIssues.length > 0
                    ? "bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-800 cursor-pointer"
                    : "bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800 cursor-default"
                }`}
              >
                {warningOrErrorIssues.length > 0 ? (
                  <>
                    <AlertTriangle className="w-3 h-3" />
                    <span>{warningOrErrorIssues.length} Sync Alert(s)</span>
                    {issuesExpanded ? (
                      <ChevronDown className="w-3 h-3" />
                    ) : (
                      <ChevronRight className="w-3 h-3" />
                    )}
                  </>
                ) : syncIssues.length > 0 ? (
                  <>
                    <CheckCircle2 className="w-3 h-3" />
                    <span>In Sync ({syncIssues.length} note)</span>
                    {issuesExpanded ? (
                      <ChevronDown className="w-3 h-3" />
                    ) : (
                      <ChevronRight className="w-3 h-3" />
                    )}
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-3 h-3" />
                    <span>In Sync</span>
                  </>
                )}
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={handleRefreshForm}
              disabled={refreshing}
              className="text-xs h-7 px-2.5 rounded-lg"
              title="Reload latest Form Builder schema"
            >
              <RefreshCw className={`w-3 h-3 mr-1 ${refreshing ? "animate-spin" : ""}`} />
              Refresh
            </Button>

            {canManage && warningOrErrorIssues.length > 0 && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={handleSyncNow}
                disabled={syncing}
                className="text-xs h-7 px-2.5 rounded-lg border-amber-300 dark:border-amber-700 text-amber-700 dark:text-amber-300"
              >
                {syncing ? (
                  <Loader2 className="w-3 h-3 animate-spin mr-1" />
                ) : (
                  <RefreshCw className="w-3 h-3 mr-1" />
                )}
                Sync
              </Button>
            )}

            {mode === "rules" && canManage && (
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  setEditingRule(null);
                  setEditorOpen(true);
                }}
                className="bg-indigo-600 hover:bg-indigo-500 text-white text-xs h-7 px-3 rounded-lg"
              >
                <Plus className="w-3.5 h-3.5 mr-1" />
                Add Rule
              </Button>
            )}
          </div>
        </div>

        {issuesExpanded && syncIssues.length > 0 && (
          <div className="px-3.5 py-2.5 border-t border-slate-200 dark:border-slate-800 bg-white/70 dark:bg-slate-900/50 space-y-1.5">
            {syncIssues.map((issue, idx) => (
              <div
                key={`${issue.code}-${idx}`}
                className={`flex items-start gap-2 text-[11px] ${
                  issue.severity === "Error"
                    ? "text-rose-700 dark:text-rose-300"
                    : issue.severity === "Warning"
                    ? "text-amber-700 dark:text-amber-300"
                    : "text-sky-700 dark:text-sky-300"
                }`}
              >
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <span>{issue.message}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {mode === "simulator" ? (
        <FeeComputationSimulatorPanel
          serviceVariantId={serviceVariantId}
          connectedFormSchema={bundle?.connectedFormSchema ?? null}
          connectedFormFields={connectedFields}
          variantElements={bundle?.variantElements ?? []}
          applicationType={bundle?.applicationType ?? null}
        />
      ) : rules.length === 0 ? (
        <div className="py-12 text-center border border-dashed border-slate-200 dark:border-slate-800 rounded-2xl text-slate-400">
          <GitBranch className="w-8 h-8 mx-auto mb-2 text-slate-400" />
          <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
            No conditional rules configured
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          {rules.map((rule) => {
            const parsedCond = parseConditionsJson(rule.conditionsJson);
            const parsedRates = parseFeeRatesJson(rule.feeRatesJson);
            const ruleHasIssue = syncIssues.some(
              (i) => i.ruleId === rule.id && (i.severity === "Error" || i.severity === "Warning")
            );
            return (
              <div
                key={rule.id}
                className={`p-3 rounded-xl border transition-colors ${
                  ruleHasIssue
                    ? "bg-amber-50/30 dark:bg-amber-950/20 border-amber-300 dark:border-amber-800"
                    : rule.isActive
                    ? "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800"
                    : "bg-slate-50/60 dark:bg-slate-950/40 border-slate-200/60 dark:border-slate-800/60 opacity-60"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="space-y-1.5 min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-mono text-[10px] font-bold text-slate-600 dark:text-slate-300">
                        P{rule.priority}
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                          rule.ruleMode === "Addon"
                            ? "bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300"
                            : "bg-indigo-100 dark:bg-indigo-900/40 text-indigo-700 dark:text-indigo-300"
                        }`}
                      >
                        {rule.ruleMode}
                      </span>
                      <span className="font-bold text-xs text-slate-900 dark:text-white">
                        {rule.ruleName}
                      </span>
                      {ruleHasIssue && (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300 text-[10px] font-semibold">
                          <AlertTriangle className="w-2.5 h-2.5" />
                          Needs Sync
                        </span>
                      )}
                      {rule.applySpectrumUserFee && (
                        <span className="px-1.5 py-0.5 rounded bg-teal-100 dark:bg-teal-900/40 text-teal-700 dark:text-teal-300 text-[10px] font-semibold">
                          +SUF
                        </span>
                      )}
                      {rule.applyLateRenewalSurcharge && (
                        <span className="px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300 text-[10px] font-semibold">
                          +SUR
                        </span>
                      )}
                    </div>

                    {/* Conditions */}
                    <div className="flex flex-wrap items-center gap-1">
                      {parsedCond.predicates.length === 0 ? (
                        <span className="text-[10px] text-slate-400 italic">Default fallback</span>
                      ) : (
                        parsedCond.predicates.map((p, idx) => (
                          <span
                            key={idx}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-purple-50 dark:bg-purple-950/40 text-purple-700 dark:text-purple-300 border border-purple-200/70 dark:border-purple-800/60 text-[10px] font-medium"
                          >
                            <Sparkles className="w-2.5 h-2.5 shrink-0" />
                            {formatPredicateBadge(p, fieldLabelMap)}
                          </span>
                        ))
                      )}
                    </div>

                    {/* Rates & Formula */}
                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                      {parsedRates.map((r) => (
                        <span
                          key={r.code}
                          className="px-2 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200/70 dark:border-emerald-800/60 text-emerald-700 dark:text-emerald-300 font-mono text-[10px] font-bold"
                        >
                          {r.code}: ₱{Number(r.amount).toLocaleString()}
                        </span>
                      ))}
                      <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400 truncate">
                        {rule.formulaExpression}
                      </span>
                    </div>
                  </div>

                  {canManage && (
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingRule(rule);
                          setEditorOpen(true);
                        }}
                        className="p-1.5 rounded-lg text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-950/50"
                        title="Edit rule"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={deletingId === rule.id}
                        onClick={() => handleDeleteRule(rule.id)}
                        className="p-1.5 rounded-lg text-slate-500 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/50"
                        title="Delete rule"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}

          {rulesTotalCount > rulesPageSize && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden mt-2">
              <Pagination
                currentPage={rulesPage}
                totalItems={rulesTotalCount}
                pageSize={rulesPageSize}
                onPageChange={setRulesPage}
                onPageSizeChange={(size) => {
                  setRulesPageSize(size);
                  setRulesPage(1);
                }}
                pageSizeOptions={[10, 25, 50]}
              />
            </div>
          )}
        </div>
      )}

      <ComputationRuleEditorDialog
        open={editorOpen}
        onOpenChange={setEditorOpen}
        rule={editingRule}
        connectedFormId={bundle?.connectedFormId}
        connectedFormFields={connectedFields}
        syncIssues={syncIssues}
        onSave={handleSaveRule}
      />
    </div>
  );
}
