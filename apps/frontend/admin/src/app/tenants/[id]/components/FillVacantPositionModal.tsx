"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  Loader2,
  UserCheck,
  UserPlus,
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
  FillVacantPositionCommand,
  Role,
  TenantMember,
  User,
} from "@edge/api";

export interface FillVacantPositionModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tenantId: string;
  tenantName: string;
  vacantSeat: TenantMember | null;
  occupiedMembers: TenantMember[];
  allUsers: User[];
  rolesList: Role[];
  loadingUsers: boolean;
  isSubmitting: boolean;
  onConfirm: (command: FillVacantPositionCommand) => Promise<void>;
}

type FillSourceMode = "platform_user" | "promote_internal";

export function FillVacantPositionModal({
  open,
  onOpenChange,
  tenantId,
  tenantName,
  vacantSeat,
  occupiedMembers,
  allUsers,
  rolesList,
  loadingUsers,
  isSubmitting,
  onConfirm,
}: FillVacantPositionModalProps) {
  const [sourceMode, setSourceMode] = useState<FillSourceMode>("platform_user");
  const [selectedUserId, setSelectedUserId] = useState<string>("");
  const [previousSeatVacateReason, setPreviousSeatVacateReason] = useState<string>("Promotion");
  const [designation, setDesignation] = useState<string>("");
  const [jobTitle, setJobTitle] = useState<string>("");
  const [level, setLevel] = useState<string>("");
  const [validationError, setValidationError] = useState<string | null>(null);

  const occupiedUserIds = useMemo(() => {
    const ids = new Set<string>();
    for (const m of occupiedMembers) {
      if (typeof m.userId === "string" && m.userId.length > 0) {
        ids.add(m.userId);
      }
    }
    return ids;
  }, [occupiedMembers]);

  const externalUserOptions = useMemo<SelectOption[]>(() => {
    return allUsers
      .filter((u) => !occupiedUserIds.has(u.id))
      .map((u) => {
        const fullName = `${u.firstName || ""} ${u.lastName || ""}`.trim() || "Platform User";
        return {
          value: u.id,
          label: `${fullName} (${u.email || "No email"})`,
          description: u.email ? `Email: ${u.email}` : `User ID: ${u.id.substring(0, 8)}...`,
        };
      });
  }, [allUsers, occupiedUserIds]);

  const internalMemberOptions = useMemo<SelectOption[]>(() => {
    return occupiedMembers
      .filter((m) => typeof m.userId === "string" && m.userId.length > 0)
      .map((m) => {
        const fullName = `${m.userFirstName} ${m.userLastName}`.trim() || m.userEmail;
        return {
          value: m.userId ?? "",
          label: `${fullName} — ${m.position}`,
          description: `${m.division} • ${m.fieldOfficeName ?? "Regional Main Office"}`,
          badge: m.roleName || undefined,
        };
      });
  }, [occupiedMembers]);

  useEffect(() => {
    if (!open || vacantSeat === null) {
      return;
    }
    setSourceMode("platform_user");
    setSelectedUserId(externalUserOptions[0]?.value ?? "");
    setPreviousSeatVacateReason("Promotion");
    setDesignation(vacantSeat.designation ?? "");
    setJobTitle(vacantSeat.jobTitle ?? "");
    setLevel(vacantSeat.level ?? "");
    setValidationError(null);
  }, [open, vacantSeat, externalUserOptions]);

  useEffect(() => {
    if (!open) return;
    if (sourceMode === "platform_user") {
      setSelectedUserId(externalUserOptions[0]?.value ?? "");
    } else {
      setSelectedUserId(internalMemberOptions[0]?.value ?? "");
    }
  }, [sourceMode, open, externalUserOptions, internalMemberOptions]);

  if (vacantSeat === null) {
    return null;
  }

  const roleName =
    vacantSeat.roleName && vacantSeat.roleName.length > 0
      ? vacantSeat.roleName
      : rolesList.find((r) => r.id === vacantSeat.roleId)?.name ?? "Assigned Role";

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setValidationError(null);

    if (selectedUserId.trim().length === 0) {
      setValidationError("Please select an employee or platform user to fill this position.");
      return;
    }

    await onConfirm({
      tenantId,
      memberId: vacantSeat.id,
      userId: selectedUserId,
      vacatePreviousSeatIfInSameTenant: sourceMode === "promote_internal",
      previousSeatVacateReason:
        sourceMode === "promote_internal"
          ? previousSeatVacateReason.trim() || "Promotion / Internal Reassignment"
          : null,
      designation: designation.trim() || null,
      jobTitle: jobTitle.trim() || null,
      level: level.trim() || null,
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[calc(100vw-24px)] sm:w-full sm:max-w-[560px] max-h-[92vh] overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white p-5 sm:p-6">
        <DialogHeader>
          <DialogTitle className="text-xl font-extrabold text-emerald-600 dark:text-emerald-400 flex items-center gap-2">
            <UserCheck className="w-5 h-5" /> Fill Vacant Position
          </DialogTitle>
          <DialogDescription className="text-xs text-slate-600 dark:text-slate-400">
            Assign an officer or Officer-in-Charge to fill this open seat in <span className="font-semibold text-slate-800 dark:text-slate-200">{tenantName}</span>.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={(e) => { void handleSubmit(e); }} className="space-y-4 pt-2">
          {/* Target Vacant Position Banner */}
          <div className="p-3.5 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/60 space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-bold text-slate-900 dark:text-white">
                {vacantSeat.position}
              </span>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 border border-emerald-500/30">
                {roleName}
              </span>
            </div>
            <p className="text-xs text-slate-700 dark:text-slate-300">
              {vacantSeat.division} • {vacantSeat.fieldOfficeName ?? "Regional Main Office"}
            </p>
            {vacantSeat.previousOccupantName && (
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Previously held by <span className="font-semibold">{vacantSeat.previousOccupantName}</span>
                {vacantSeat.vacatedReason ? ` (${vacantSeat.vacatedReason})` : ""}
              </p>
            )}
          </div>

          {/* Mode Tabs */}
          <div className="flex items-center gap-2 p-1 bg-slate-100 dark:bg-slate-950 rounded-xl border border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setSourceMode("platform_user")}
              className={`flex-1 py-1.5 px-3 rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-1.5 ${
                sourceMode === "platform_user"
                  ? "bg-white dark:bg-slate-800 text-emerald-600 dark:text-emerald-400 shadow-sm"
                  : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
              }`}
            >
              <UserPlus className="w-3.5 h-3.5" /> Assign Platform User
            </button>
            <button
              type="button"
              onClick={() => setSourceMode("promote_internal")}
              className={`flex-1 py-1.5 px-3 rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-1.5 ${
                sourceMode === "promote_internal"
                  ? "bg-white dark:bg-slate-800 text-indigo-600 dark:text-indigo-400 shadow-sm"
                  : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
              }`}
            >
              <ArrowUpRight className="w-3.5 h-3.5" /> Promote / Move Staff ({internalMemberOptions.length})
            </button>
          </div>

          {sourceMode === "platform_user" ? (
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Select Available Platform User <span className="text-rose-500">*</span>
              </label>
              {loadingUsers ? (
                <div className="flex items-center gap-2 p-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-xs text-slate-500">
                  <Loader2 className="w-4 h-4 animate-spin text-emerald-500" />
                  <span>Loading platform users...</span>
                </div>
              ) : (
                <SearchableSelect
                  value={selectedUserId}
                  onChange={setSelectedUserId}
                  options={externalUserOptions}
                  placeholder="Search user by name or email..."
                  searchPlaceholder="Type name or email..."
                  maxHeight="max-h-52"
                />
              )}
            </div>
          ) : (
            <div className="space-y-3">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Select Current Employee in {tenantName} <span className="text-rose-500">*</span>
                </label>
                <SearchableSelect
                  value={selectedUserId}
                  onChange={setSelectedUserId}
                  options={internalMemberOptions}
                  placeholder="Select employee to promote or reassign..."
                  searchPlaceholder="Search employee or position..."
                  maxHeight="max-h-52"
                />
                <p className="text-[11px] text-indigo-600 dark:text-indigo-400">
                  Their current position will automatically be marked as Vacant when they move into this seat.
                </p>
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Reason for Vacating Their Previous Seat
                </label>
                <input
                  type="text"
                  maxLength={100}
                  value={previousSeatVacateReason}
                  onChange={(e) => setPreviousSeatVacateReason(e.target.value)}
                  placeholder="e.g. Promotion / OIC Designation"
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-lg text-xs text-slate-900 dark:text-white"
                />
              </div>
            </div>
          )}

          {/* Optional Position Adjustments (e.g. OIC Designation) */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Job Title</label>
              <input
                type="text"
                value={jobTitle}
                onChange={(e) => setJobTitle(e.target.value)}
                placeholder="Optional"
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-lg text-xs text-slate-900 dark:text-white"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Salary Grade</label>
              <input
                type="text"
                value={level}
                onChange={(e) => setLevel(e.target.value)}
                placeholder="e.g. SG-26"
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-lg text-xs text-slate-900 dark:text-white"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Designation</label>
              <input
                type="text"
                value={designation}
                onChange={(e) => setDesignation(e.target.value)}
                placeholder="e.g. OIC-Regional Director"
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-lg text-xs text-slate-900 dark:text-white"
              />
            </div>
          </div>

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
              disabled={isSubmitting || selectedUserId.trim().length === 0}
              className="bg-emerald-600 hover:bg-emerald-500 text-white font-semibold"
            >
              {isSubmitting ? (
                <span className="flex items-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin" /> Assigning...
                </span>
              ) : sourceMode === "promote_internal" ? (
                "Confirm Promotion / Transfer"
              ) : (
                "Assign & Fill Position"
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
