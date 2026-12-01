"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRightLeft,
  Loader2,
  UserMinus,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { SearchableSelect, SelectOption } from "@/components/ui/searchable-select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  FieldOffice,
  Role,
  TenantMember,
  VacateTenantMemberPositionCommand,
} from "@edge/api";

const VACANCY_REASONS: ReadonlyArray<SelectOption> = [
  { value: "Promotion", label: "Promotion" },
  { value: "Reassignment / Change of Position", label: "Reassignment / Change of Position" },
  { value: "Transfer to Another Office / Region", label: "Transfer to Another Office / Region" },
  { value: "Resignation / Retirement", label: "Resignation / Retirement" },
  { value: "Relief / Administrative Action", label: "Relief / Administrative Action" },
  { value: "Medical / Extended Leave", label: "Medical / Extended Leave" },
  { value: "Other", label: "Other" },
];

export interface VacatePositionModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tenantId: string;
  tenantName: string;
  member: TenantMember | null;
  vacantSeats: TenantMember[];
  rolesList: Role[];
  fieldOfficesList: FieldOffice[];
  loadingRoles: boolean;
  loadingFieldOffices: boolean;
  isSubmitting: boolean;
  onConfirm: (command: VacateTenantMemberPositionCommand) => Promise<void>;
}

type DispositionMode = "release" | "reassign_vacant" | "reassign_new";

export function VacatePositionModal({
  open,
  onOpenChange,
  tenantId,
  tenantName,
  member,
  vacantSeats,
  rolesList,
  fieldOfficesList,
  loadingRoles,
  loadingFieldOffices,
  isSubmitting,
  onConfirm,
}: VacatePositionModalProps) {
  const [reason, setReason] = useState<string>("Promotion");
  const [remarks, setRemarks] = useState<string>("");
  const [clearSignatory, setClearSignatory] = useState<boolean>(true);
  const [disposition, setDisposition] = useState<DispositionMode>("release");

  const [targetVacantMemberId, setTargetVacantMemberId] = useState<string>("");
  const [newRoleId, setNewRoleId] = useState<string>("");
  const [newFieldOfficeId, setNewFieldOfficeId] = useState<string>("");
  const [newDivision, setNewDivision] = useState<string>("");
  const [newPosition, setNewPosition] = useState<string>("");
  const [newJobTitle, setNewJobTitle] = useState<string>("");
  const [newLevel, setNewLevel] = useState<string>("");
  const [newDesignation, setNewDesignation] = useState<string>("");
  const [validationError, setValidationError] = useState<string | null>(null);

  const otherVacantSeats = useMemo(
    () => vacantSeats.filter((s) => member === null || s.id !== member.id),
    [vacantSeats, member]
  );

  const vacantSeatOptions = useMemo<SelectOption[]>(() => {
    return otherVacantSeats.map((s) => ({
      value: s.id,
      label: `${s.position}${s.roleName ? ` (${s.roleName})` : ""}`,
      description: `${s.division} • ${s.fieldOfficeName ?? "Regional Main Office"}`,
      badge: "Vacant",
    }));
  }, [otherVacantSeats]);

  const roleOptions = useMemo<SelectOption[]>(() => {
    return rolesList.map((r) => ({
      value: r.id,
      label: r.name,
      description: r.description || undefined,
    }));
  }, [rolesList]);

  const fieldOfficeOptions = useMemo<SelectOption[]>(() => {
    return fieldOfficesList.map((fo) => ({
      value: fo.id,
      label: fo.code ? `${fo.name} (${fo.code})` : fo.name,
      description: [fo.provinceName, fo.address].filter(Boolean).join(" • ") || undefined,
    }));
  }, [fieldOfficesList]);

  useEffect(() => {
    if (!open || member === null) {
      return;
    }
    setReason("Promotion");
    setRemarks("");
    setClearSignatory(true);
    setDisposition("release");
    setTargetVacantMemberId(otherVacantSeats[0]?.id ?? "");
    setNewRoleId(rolesList[0]?.id ?? member.roleId);
    setNewFieldOfficeId(member.fieldOfficeId ?? fieldOfficesList[0]?.id ?? "");
    setNewDivision(member.division);
    setNewPosition("");
    setNewJobTitle("");
    setNewLevel(member.level ?? "");
    setNewDesignation("");
    setValidationError(null);
  }, [open, member, otherVacantSeats, rolesList, fieldOfficesList]);

  if (member === null) {
    return null;
  }

  const occupantName = `${member.userFirstName} ${member.userLastName}`.trim() || member.userEmail;
  const currentRoleLabel =
    member.roleName && member.roleName.length > 0
      ? member.roleName
      : rolesList.find((r) => r.id === member.roleId)?.name ?? "Assigned Role";

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setValidationError(null);

    if (reason.trim().length === 0) {
      setValidationError("Please select a reason for vacating this position.");
      return;
    }

    if (disposition === "reassign_vacant") {
      if (targetVacantMemberId.trim().length === 0) {
        setValidationError("Please select an existing vacant position to move this employee into.");
        return;
      }
      await onConfirm({
        tenantId,
        memberId: member.id,
        reason: reason.trim(),
        remarks: remarks.trim() || null,
        clearMatchingRegionalSignatory: clearSignatory,
        reassignInTenant: true,
        targetVacantMemberId,
      });
      return;
    }

    if (disposition === "reassign_new") {
      if (!newRoleId || newDivision.trim().length === 0 || newPosition.trim().length === 0) {
        setValidationError("Security Role, Division, and Position are required for internal reassignment.");
        return;
      }
      await onConfirm({
        tenantId,
        memberId: member.id,
        reason: reason.trim(),
        remarks: remarks.trim() || null,
        clearMatchingRegionalSignatory: clearSignatory,
        reassignInTenant: true,
        newRoleId,
        newFieldOfficeId: newFieldOfficeId || null,
        newDivision: newDivision.trim(),
        newPosition: newPosition.trim(),
        newJobTitle: newJobTitle.trim() || null,
        newLevel: newLevel.trim() || null,
        newDesignation: newDesignation.trim() || null,
      });
      return;
    }

    await onConfirm({
      tenantId,
      memberId: member.id,
      reason: reason.trim(),
      remarks: remarks.trim() || null,
      clearMatchingRegionalSignatory: clearSignatory,
      reassignInTenant: false,
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[calc(100vw-24px)] sm:w-full sm:max-w-[580px] max-h-[92vh] overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white p-5 sm:p-6">
        <DialogHeader>
          <DialogTitle className="text-xl font-extrabold text-amber-600 dark:text-amber-400 flex items-center gap-2">
            <UserMinus className="w-5 h-5" /> Vacate Employee Position
          </DialogTitle>
          <DialogDescription className="text-xs text-slate-600 dark:text-slate-400">
            Relieve the current occupant from this position in <span className="font-semibold text-slate-800 dark:text-slate-200">{tenantName}</span> while keeping the seat visible as Vacant for replacement or OIC designation.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={(e) => { void handleSubmit(e); }} className="space-y-4 pt-2">
          {/* Current Position Summary */}
          <div className="p-3.5 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-bold text-slate-900 dark:text-white">{occupantName}</span>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/30">
                {currentRoleLabel}
              </span>
            </div>
            <p className="text-xs text-slate-700 dark:text-slate-300 font-medium">
              {member.position} • {member.division}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {member.fieldOfficeName ?? "Regional Main Office"} • {member.userEmail}
            </p>
          </div>

          {/* Vacancy Reason & Remarks */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              Reason for Vacancy <span className="text-rose-500">*</span>
            </label>
            <SearchableSelect
              value={reason}
              onChange={setReason}
              options={[...VACANCY_REASONS]}
              placeholder="Select vacancy reason..."
              searchPlaceholder="Filter reasons..."
              maxHeight="max-h-52"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              Remarks / Special Order Reference <span className="text-slate-400 font-normal">(Optional)</span>
            </label>
            <textarea
              rows={2}
              maxLength={500}
              placeholder="e.g. SO No. 2026-142 — Promoted / Transferred effective immediately"
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-lg text-xs text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-amber-500 resize-none"
            />
          </div>

          {/* Disposition Selector */}
          <div className="space-y-2">
            <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              What should happen to {occupantName}?
            </label>
            <div className="grid grid-cols-1 gap-2">
              <button
                type="button"
                onClick={() => setDisposition("release")}
                className={`text-left p-3 rounded-xl border transition-all ${
                  disposition === "release"
                    ? "border-amber-500 bg-amber-50/50 dark:bg-amber-950/30"
                    : "border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40"
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-900 dark:text-white">
                    Vacate Position &amp; Release from Tenant
                  </span>
                  <span className="text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                    Transfer / Retirement / Relief
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  Marks this seat Vacant and revokes the employee&apos;s access to {tenantName}. Their platform account stays intact for future assignment elsewhere.
                </p>
              </button>

              {otherVacantSeats.length > 0 && (
                <button
                  type="button"
                  onClick={() => setDisposition("reassign_vacant")}
                  className={`text-left p-3 rounded-xl border transition-all ${
                    disposition === "reassign_vacant"
                      ? "border-indigo-500 bg-indigo-50/50 dark:bg-indigo-950/30"
                      : "border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                      <ArrowRightLeft className="w-3.5 h-3.5 text-indigo-500" />
                      Move / Promote to an Existing Vacant Seat ({otherVacantSeats.length})
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    Atomically vacates their current seat and places them into an open vacant position in {tenantName}.
                  </p>
                </button>
              )}

              <button
                type="button"
                onClick={() => setDisposition("reassign_new")}
                className={`text-left p-3 rounded-xl border transition-all ${
                  disposition === "reassign_new"
                    ? "border-indigo-500 bg-indigo-50/50 dark:bg-indigo-950/30"
                    : "border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40"
                }`}
              >
                <span className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <ArrowRightLeft className="w-3.5 h-3.5 text-indigo-500" />
                  Vacate Seat &amp; Assign to a New Position in This Tenant
                </span>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  Leaves their current seat Vacant and assigns them a new role, division, and position in {tenantName}.
                </p>
              </button>
            </div>
          </div>

          {disposition === "reassign_vacant" && (
            <div className="space-y-1.5 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Target Vacant Position <span className="text-rose-500">*</span>
              </label>
              <SearchableSelect
                value={targetVacantMemberId}
                onChange={setTargetVacantMemberId}
                options={vacantSeatOptions}
                placeholder="Select vacant seat..."
                searchPlaceholder="Search vacant positions..."
                maxHeight="max-h-48"
              />
            </div>
          )}

          {disposition === "reassign_new" && (
            <div className="space-y-3 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
              <h4 className="text-xs font-bold text-slate-800 dark:text-slate-200 uppercase tracking-wider">
                New Position Assignment
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    New Security Role <span className="text-rose-500">*</span>
                  </label>
                  <SearchableSelect
                    value={newRoleId}
                    onChange={setNewRoleId}
                    options={roleOptions}
                    placeholder={loadingRoles ? "Loading roles..." : "Select role..."}
                    searchPlaceholder="Filter roles..."
                    maxHeight="max-h-44"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Field Office
                  </label>
                  <SearchableSelect
                    value={newFieldOfficeId}
                    onChange={setNewFieldOfficeId}
                    options={fieldOfficeOptions}
                    placeholder={loadingFieldOffices ? "Loading offices..." : "Select office..."}
                    searchPlaceholder="Filter offices..."
                    maxHeight="max-h-44"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    New Division <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={newDivision}
                    onChange={(e) => setNewDivision(e.target.value)}
                    placeholder="e.g. Office of the Regional Director"
                    className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-xs text-slate-900 dark:text-white"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    New Position <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={newPosition}
                    onChange={(e) => setNewPosition(e.target.value)}
                    placeholder="e.g. Regional Director"
                    className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-xs text-slate-900 dark:text-white"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Job Title</label>
                  <input
                    type="text"
                    value={newJobTitle}
                    onChange={(e) => setNewJobTitle(e.target.value)}
                    placeholder="Optional"
                    className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-xs text-slate-900 dark:text-white"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Salary Grade</label>
                  <input
                    type="text"
                    value={newLevel}
                    onChange={(e) => setNewLevel(e.target.value)}
                    placeholder="e.g. SG-26"
                    className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-xs text-slate-900 dark:text-white"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Designation</label>
                  <input
                    type="text"
                    value={newDesignation}
                    onChange={(e) => setNewDesignation(e.target.value)}
                    placeholder="e.g. OIC-Regional Director"
                    className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-xs text-slate-900 dark:text-white"
                  />
                </div>
              </div>
            </div>
          )}

          {/* Statutory Signatory Cleanup Toggle */}
          <label className="flex items-start gap-2.5 p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 cursor-pointer">
            <input
              type="checkbox"
              checked={clearSignatory}
              onChange={(e) => setClearSignatory(e.target.checked)}
              className="mt-0.5 rounded border-slate-300 dark:border-slate-700 text-amber-600 focus:ring-amber-500"
            />
            <span className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
              <strong className="font-semibold text-slate-900 dark:text-white">
                Clear matching Regional Statutory Report Signatory
              </strong>{" "}
              — automatically removes {occupantName} from this office&apos;s saved report signatories (e.g. Regional Director / Chief EOD / Accountant / Cashier) if currently listed.
            </span>
          </label>

          {validationError !== null && (
            <div className="flex items-center gap-2 p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-600 dark:text-rose-400">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{validationError}</span>
            </div>
          )}

          <DialogFooter className="pt-4 border-t border-slate-200 dark:border-slate-800 flex-col-reverse sm:flex-row gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={isSubmitting}
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={isSubmitting}
              className="bg-amber-600 hover:bg-amber-500 text-white font-semibold"
            >
              {isSubmitting ? (
                <span className="flex items-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin" /> Vacating...
                </span>
              ) : disposition === "release" ? (
                "Confirm & Vacate Position"
              ) : (
                "Vacate & Reassign Employee"
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
