"use client";

import { useState, useMemo } from "react";
import {
  Megaphone,
  Plus,
  Search,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Info,
  Wrench,
  AlertOctagon,
  Trash2,
  Edit,
  Globe,
  Building2,
  Bell,
  Calendar,
  Users,
  Clock,
} from "lucide-react";
import {
  safeAsync,
  AnnouncementAudience,
  AnnouncementScope,
  AnnouncementType,
  normalizeAnnouncementAudience,
  normalizeAnnouncementScope,
  normalizeAnnouncementType,
  getAnnouncementAudienceLabel,
  getAnnouncementScopeLabel,
  getAnnouncementScheduleStatus,
} from "@edge/api";
import { useAnnouncementService, SystemAnnouncement } from "@/services/announcementService";
import { useTenantService } from "@/services/tenantService";
import { ConfirmActionDialog } from "@/components/ui/confirm-action-dialog";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ToastNotification, ToastMessage, getErrorMessage } from "@/components/ui/toast-notification";
import { isForbiddenError, PageForbiddenState } from "@/components/PageForbiddenState";

function toDateInputValue(isoStr?: string | null): string {
  if (isoStr === null || isoStr === undefined || isoStr.trim().length === 0) return "";
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function toIsoOrNull(localDateTime: string): string | null {
  const trimmed = localDateTime.trim();
  if (trimmed.length === 0) return null;
  const d = new Date(trimmed);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString();
}

function formatScheduleDate(isoStr?: string | null): string {
  if (isoStr === null || isoStr === undefined || isoStr.trim().length === 0) return "—";
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return isoStr;
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

export default function AnnouncementsPage() {
  const {
    useAnnouncements,
    createAnnouncement,
    updateAnnouncement,
    togglePublishStatus,
    deleteAnnouncement,
  } = useAnnouncementService();
  const { useTenants } = useTenantService();

  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [searchTerm, setSearchTerm] = useState("");
  const [filterType, setFilterType] = useState<string>("ALL");
  const [filterScope, setFilterScope] = useState<string>("ALL");
  const [filterTenantId, setFilterTenantId] = useState<string>("ALL");
  const [filterAudience, setFilterAudience] = useState<string>("ALL");
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingAnnouncement, setEditingAnnouncement] = useState<SystemAnnouncement | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Form states
  const [title, setTitle] = useState("");
  const [message, setMessage] = useState("");
  const [type, setType] = useState<AnnouncementType>("Info");
  const [scope, setScope] = useState<AnnouncementScope>("SystemWide");
  const [tenantId, setTenantId] = useState<string>("");
  const [targetAudience, setTargetAudience] = useState<AnnouncementAudience>("All");
  const [startDateInput, setStartDateInput] = useState("");
  const [endDateInput, setEndDateInput] = useState("");
  const [isActive, setIsActive] = useState(true);
  const [formValidationError, setFormValidationError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const { data: tenantsResponse } = useTenants(1, 200);
  const activeTenants = useMemo(() => {
    const raw = Array.isArray(tenantsResponse?.data) ? tenantsResponse.data : [];
    return raw.filter((t) => t.isActive);
  }, [tenantsResponse]);

  const { data: responseData, mutate, isLoading, error } = useAnnouncements({
    pageNumber: 1,
    pageSize: 100,
    searchTerm,
    type: filterType,
    scope: filterScope,
    tenantId: filterScope === "SystemWide" ? undefined : filterTenantId,
    targetAudience: filterAudience,
  });

  const announcements: SystemAnnouncement[] = useMemo(() => {
    if (Array.isArray(responseData)) return responseData;
    if (responseData !== undefined && responseData !== null && Array.isArray(responseData.data)) {
      return responseData.data;
    }
    return [];
  }, [responseData]);

  const handleOpenCreateModal = () => {
    setEditingAnnouncement(null);
    setTitle("");
    setMessage("");
    setType("Info");
    setScope("SystemWide");
    setTenantId(activeTenants[0]?.id ?? "");
    setTargetAudience("All");
    setStartDateInput("");
    setEndDateInput("");
    setIsActive(true);
    setFormValidationError(null);
    setIsModalOpen(true);
  };

  const handleOpenEditModal = (a: SystemAnnouncement) => {
    const normalizedScope = normalizeAnnouncementScope(a.scope, a.tenantId);
    setEditingAnnouncement(a);
    setTitle(a.title);
    setMessage(a.message);
    setType(normalizeAnnouncementType(a.type));
    setScope(normalizedScope);
    setTenantId(a.tenantId ?? activeTenants[0]?.id ?? "");
    setTargetAudience(normalizeAnnouncementAudience(a.targetAudience));
    setStartDateInput(toDateInputValue(a.startDate));
    setEndDateInput(toDateInputValue(a.endDate));
    setIsActive(a.isActive);
    setFormValidationError(null);
    setIsModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormValidationError(null);

    if (title.trim().length === 0 || message.trim().length === 0) {
      setFormValidationError("Please enter both an announcement title and message.");
      return;
    }

    if (scope === "Regional" && tenantId.trim().length === 0) {
      setFormValidationError("Please select a target regional office (tenant) for regional announcements.");
      return;
    }

    const startDate = toIsoOrNull(startDateInput);
    const endDate = toIsoOrNull(endDateInput);
    if (startDate !== null && endDate !== null && new Date(endDate) < new Date(startDate)) {
      setFormValidationError("End date must be on or after the start date.");
      return;
    }

    const payload = {
      title: title.trim(),
      message: message.trim(),
      type,
      isActive,
      startDate,
      endDate,
      targetAudience,
      scope,
      tenantId: scope === "Regional" ? tenantId : null,
    };

    setIsSubmitting(true);

    if (editingAnnouncement !== null) {
      const [res, err] = await safeAsync(updateAnnouncement(editingAnnouncement.id, payload));
      if (res !== null) {
        setToast({ message: "Announcement updated successfully.", type: "success" });
        mutate();
        setIsModalOpen(false);
      } else {
        setToast({ message: getErrorMessage(err, "Failed to update announcement."), type: "error" });
      }
    } else {
      const [res, err] = await safeAsync(createAnnouncement(payload));
      if (res !== null) {
        setToast({
          message: isActive
            ? "Announcement published successfully."
            : "Announcement saved as draft.",
          type: "success",
        });
        mutate();
        setIsModalOpen(false);
      } else {
        setToast({ message: getErrorMessage(err, "Failed to create announcement."), type: "error" });
      }
    }

    setIsSubmitting(false);
  };

  const [togglingId, setTogglingId] = useState<string | null>(null);

  const handleTogglePublish = async (a: SystemAnnouncement) => {
    if (togglingId === a.id) return;
    setTogglingId(a.id);
    try {
      const [res, err] = await safeAsync(togglePublishStatus(a.id, !a.isActive));
      if (res !== null) {
        await mutate();
        setToast({
          message: `Announcement status changed to ${!a.isActive ? "Published" : "Draft"}.`,
          type: "success",
        });
      } else {
        setToast({ message: getErrorMessage(err, "Failed to update publish status."), type: "error" });
      }
    } finally {
      setTogglingId((curr) => (curr === a.id ? null : curr));
    }
  };

  const handleDeleteConfirm = async () => {
    if (deletingId === null) return;
    const [, err] = await safeAsync(deleteAnnouncement(deletingId));
    if (err !== null) {
      setToast({ message: getErrorMessage(err, "Failed to delete announcement."), type: "error" });
    } else {
      await mutate();
      setToast({ message: "Announcement deleted successfully.", type: "success" });
    }
    setDeletingId(null);
  };

  const getTypeBadge = (announcementType: string) => {
    const norm = normalizeAnnouncementType(announcementType);
    switch (norm) {
      case "Reminder":
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-teal-500/10 text-teal-700 dark:text-teal-400 border border-teal-500/20">
            <Bell className="h-3 w-3" /> Reminder
          </span>
        );
      case "Warning":
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-amber-500/10 text-amber-700 dark:text-amber-400 border border-amber-500/20">
            <AlertTriangle className="h-3 w-3" /> Warning
          </span>
        );
      case "Maintenance":
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-purple-500/10 text-purple-700 dark:text-purple-400 border border-purple-500/20">
            <Wrench className="h-3 w-3" /> Maintenance
          </span>
        );
      case "Emergency":
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-rose-500/10 text-rose-700 dark:text-rose-400 border border-rose-500/20">
            <AlertOctagon className="h-3 w-3" /> Emergency
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-cyan-500/10 text-cyan-700 dark:text-cyan-400 border border-cyan-500/20">
            <Info className="h-3 w-3" /> Info
          </span>
        );
    }
  };

  const renderStatusPill = (a: SystemAnnouncement) => {
    const status = getAnnouncementScheduleStatus(a);
    const pillStyles =
      status === "Published"
        ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20"
        : status === "Scheduled"
        ? "bg-blue-500/10 text-blue-700 dark:text-blue-400 border border-blue-500/20"
        : status === "Expired"
        ? "bg-amber-500/10 text-amber-700 dark:text-amber-400 border border-amber-500/20"
        : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-700";

    return (
      <button
        type="button"
        disabled={togglingId === a.id}
        onClick={() => void handleTogglePublish(a)}
        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium transition-all disabled:opacity-60 disabled:cursor-not-allowed ${pillStyles}`}
        title={a.isActive ? "Click to unpublish" : "Click to publish"}
      >
        {togglingId === a.id ? (
          "Updating..."
        ) : (
          <>
            {status === "Published" ? (
              <CheckCircle2 className="h-3 w-3" />
            ) : status === "Scheduled" ? (
              <Clock className="h-3 w-3" />
            ) : (
              <XCircle className="h-3 w-3" />
            )}
            {status}
          </>
        )}
      </button>
    );
  };

  return (
    <div className="w-full space-y-6 sm:space-y-8 transition-colors duration-200">
      {/* Header Banner */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white/90 dark:bg-slate-900/60 p-4 sm:p-6 rounded-2xl border border-slate-200 dark:border-slate-800 backdrop-blur-md shadow-sm">
        <div className="flex items-center gap-4">
          <div className="p-3 bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 rounded-xl border border-indigo-500/20 shrink-0">
            <Megaphone className="h-8 w-8" />
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white">
              Announcements & Reminders
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Publish system-wide notices or target specific NTC regional offices, their officers, and clients with regional transactions.
            </p>
          </div>
        </div>
        <button
          onClick={handleOpenCreateModal}
          className="flex items-center justify-center gap-2 px-5 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl font-medium transition-all shadow-lg shadow-indigo-600/20 shrink-0"
        >
          <Plus className="h-4 w-4" />
          <span>New Announcement</span>
        </button>
      </div>

      {/* Filter & Search Bar */}
      <div className="space-y-3 bg-white dark:bg-slate-900/60 p-4 rounded-2xl border border-slate-200 dark:border-slate-800">
        <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3">
          <div className="relative flex-1 min-w-0 lg:max-w-sm">
            <Search className="absolute left-3 py-0.5 top-2.5 h-4 w-4 text-slate-400" />
            <input
              type="text"
              placeholder="Search title, message, or region..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-9 pr-4 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-xl text-sm text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:border-indigo-500 transition-colors"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Scope Filter */}
            <select
              value={filterScope}
              onChange={(e) => {
                setFilterScope(e.target.value);
                if (e.target.value === "SystemWide") {
                  setFilterTenantId("ALL");
                }
              }}
              aria-label="Filter by scope"
              className="px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-xl text-xs font-medium text-slate-700 dark:text-slate-300 focus:outline-none focus:border-indigo-500"
            >
              <option value="ALL">All Scopes</option>
              <option value="SystemWide">System-Wide Only</option>
              <option value="Regional">Regional Offices Only</option>
            </select>

            {/* Tenant Filter */}
            {filterScope !== "SystemWide" && (
              <select
                value={filterTenantId}
                onChange={(e) => setFilterTenantId(e.target.value)}
                aria-label="Filter by regional office"
                className="px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-xl text-xs font-medium text-slate-700 dark:text-slate-300 focus:outline-none focus:border-indigo-500 max-w-[220px]"
              >
                <option value="ALL">All Regional Offices</option>
                {activeTenants.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            )}

            {/* Audience Filter */}
            <select
              value={filterAudience}
              onChange={(e) => setFilterAudience(e.target.value)}
              aria-label="Filter by audience"
              className="px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-xl text-xs font-medium text-slate-700 dark:text-slate-300 focus:outline-none focus:border-indigo-500"
            >
              <option value="ALL">All Audiences</option>
              <option value="All">Officers & Clients</option>
              <option value="Staff">Officers / Employees Only</option>
              <option value="Clients">Clients Only</option>
            </select>
          </div>
        </div>

        {/* Type Pills */}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          {(["ALL", "Info", "Reminder", "Warning", "Maintenance", "Emergency"] as const).map((t) => (
            <button
              key={t}
              onClick={() => setFilterType(t)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all ${
                filterType === t
                  ? "bg-indigo-600 text-white shadow-sm"
                  : "bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
              }`}
            >
              {t === "ALL" ? "All Types" : t}
            </button>
          ))}
        </div>
      </div>

      {/* Grid of Announcements */}
      {Boolean(error) && isForbiddenError(error) && <PageForbiddenState />}
      {Boolean(error) && !isForbiddenError(error) && (
        <div className="p-12 text-center bg-white dark:bg-slate-900/40 rounded-2xl border border-slate-200 dark:border-slate-800">
          <AlertTriangle className="h-10 w-10 text-rose-500 mx-auto mb-3" />
          <p className="text-rose-500 font-medium text-base">Failed to load announcements</p>
          <button
            onClick={() => mutate()}
            className="mt-4 px-4 py-2 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 rounded-xl text-sm hover:bg-slate-200 dark:hover:bg-slate-700 font-medium"
          >
            Retry
          </button>
        </div>
      )}
      {!error && (
        <>
          {isLoading ? (
            <div className="p-12 text-center text-slate-500 font-mono text-sm">
              Loading announcements...
            </div>
          ) : announcements.length === 0 ? (
            <div className="p-12 text-center bg-white dark:bg-slate-900/40 rounded-2xl border border-slate-200 dark:border-slate-800">
              <Megaphone className="h-10 w-10 text-slate-400 dark:text-slate-600 mx-auto mb-3" />
              <p className="text-slate-900 dark:text-white font-medium text-base">No announcements found</p>
              <p className="text-slate-600 dark:text-slate-400 text-xs mt-1">
                Create a system-wide or regional announcement/reminder to notify users.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {announcements.map((a) => {
                const isRegional = normalizeAnnouncementScope(a.scope, a.tenantId) === "Regional";
                const scopeLabel = getAnnouncementScopeLabel(a);
                const audienceLabel = getAnnouncementAudienceLabel(a.targetAudience, a.scope);
                const hasSchedule =
                  (a.startDate !== null && a.startDate !== undefined && a.startDate.length > 0) ||
                  (a.endDate !== null && a.endDate !== undefined && a.endDate.length > 0);

                return (
                  <div
                    key={a.id}
                    className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 flex flex-col justify-between hover:border-indigo-500/40 dark:hover:border-slate-700 transition-all shadow-sm group"
                  >
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {getTypeBadge(a.type)}
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium border ${
                              isRegional
                                ? "bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 border-indigo-500/20"
                                : "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700"
                            }`}
                          >
                            {isRegional ? (
                              <Building2 className="h-3 w-3" />
                            ) : (
                              <Globe className="h-3 w-3" />
                            )}
                            <span className="truncate max-w-[160px]">{scopeLabel}</span>
                          </span>
                        </div>
                        {renderStatusPill(a)}
                      </div>

                      <h3 className="font-bold text-slate-900 dark:text-white text-lg group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition-colors">
                        {a.title}
                      </h3>
                      <p className="text-slate-600 dark:text-slate-400 text-sm line-clamp-3 leading-relaxed">
                        {a.message}
                      </p>

                      {hasSchedule && (
                        <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-950 px-2.5 py-1.5 rounded-lg border border-slate-200/80 dark:border-slate-800">
                          <Calendar className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                          <span>
                            {a.startDate ? formatScheduleDate(a.startDate) : "Immediate"} –{" "}
                            {a.endDate ? formatScheduleDate(a.endDate) : "No expiry"}
                          </span>
                        </div>
                      )}
                    </div>

                    <div className="pt-4 mt-4 border-t border-slate-200 dark:border-slate-800/80 flex items-center justify-between gap-2 text-xs text-slate-500">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <Users className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                        <span className="truncate" title={audienceLabel}>
                          {audienceLabel}
                        </span>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          onClick={() => handleOpenEditModal(a)}
                          className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-all"
                          title="Edit"
                        >
                          <Edit className="h-4 w-4" />
                        </button>
                        <button
                          onClick={() => setDeletingId(a.id)}
                          className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-all"
                          title="Delete"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* Create / Edit Modal */}
      <Dialog open={isModalOpen} onOpenChange={setIsModalOpen}>
        <DialogContent className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white max-w-xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-xl font-bold text-slate-900 dark:text-white">
              {editingAnnouncement !== null ? "Edit Announcement" : "New Announcement / Reminder"}
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSubmit} className="space-y-4 mt-2">
            {formValidationError !== null && (
              <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-600 dark:text-rose-400 text-xs font-medium">
                {formValidationError}
              </div>
            )}

            {/* Scope Selector */}
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1.5">
                Broadcast Scope
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setScope("SystemWide")}
                  className={`flex items-start gap-2.5 p-3 rounded-xl border text-left transition-all ${
                    scope === "SystemWide"
                      ? "bg-indigo-500/10 border-indigo-500 text-indigo-700 dark:text-indigo-300"
                      : "bg-slate-50 dark:bg-slate-950 border-slate-300 dark:border-slate-800 text-slate-700 dark:text-slate-300"
                  }`}
                >
                  <Globe className="h-4 w-4 mt-0.5 shrink-0" />
                  <div>
                    <div className="text-xs font-semibold">System-Wide</div>
                    <div className="text-[11px] opacity-80">All regional offices</div>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setScope("Regional");
                    if (tenantId.length === 0 && activeTenants.length > 0) {
                      setTenantId(activeTenants[0].id);
                    }
                  }}
                  className={`flex items-start gap-2.5 p-3 rounded-xl border text-left transition-all ${
                    scope === "Regional"
                      ? "bg-indigo-500/10 border-indigo-500 text-indigo-700 dark:text-indigo-300"
                      : "bg-slate-50 dark:bg-slate-950 border-slate-300 dark:border-slate-800 text-slate-700 dark:text-slate-300"
                  }`}
                >
                  <Building2 className="h-4 w-4 mt-0.5 shrink-0" />
                  <div>
                    <div className="text-xs font-semibold">Specific Regional Office</div>
                    <div className="text-[11px] opacity-80">Single region</div>
                  </div>
                </button>
              </div>
            </div>

            {/* Specific Regional Office Selector */}
            {scope === "Regional" && (
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                  Regional Office
                </label>
                <select
                  value={tenantId}
                  onChange={(e) => setTenantId(e.target.value)}
                  required
                  className="w-full px-3.5 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-xl text-sm text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500 cursor-pointer"
                >
                  <option value="">Select regional office...</option>
                  {activeTenants.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} ({t.code})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                Title
              </label>
              <input
                type="text"
                required
                maxLength={200}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Scheduled System Maintenance or Permit Renewal Reminder"
                className="w-full px-3.5 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-xl text-sm text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:border-indigo-500"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                  Category / Type
                </label>
                <select
                  value={type}
                  onChange={(e) => setType(normalizeAnnouncementType(e.target.value))}
                  className="w-full px-3.5 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-xl text-sm text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500 cursor-pointer"
                >
                  <option value="Info">Info / Official Notice</option>
                  <option value="Reminder">Reminder</option>
                  <option value="Warning">Warning / Advisory</option>
                  <option value="Maintenance">Maintenance</option>
                  <option value="Emergency">Emergency</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                  Target Audience
                </label>
                <select
                  value={targetAudience}
                  onChange={(e) => setTargetAudience(normalizeAnnouncementAudience(e.target.value))}
                  className="w-full px-3.5 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-xl text-sm text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500 cursor-pointer"
                >
                  {scope === "Regional" ? (
                    <>
                      <option value="All">Regional Officers & Transacting Clients</option>
                      <option value="Staff">Regional Officers / Employees Only</option>
                      <option value="Clients">Clients with Transactions in This Region Only</option>
                    </>
                  ) : (
                    <>
                      <option value="All">All Users (Officers & Clients)</option>
                      <option value="Staff">Internal Officers / Employees Only</option>
                      <option value="Clients">Clients / Applicants Only</option>
                    </>
                  )}
                </select>
              </div>
            </div>

            {scope === "Regional" && (targetAudience === "Clients" || targetAudience === "All") && (
              <p className="text-[11px] text-indigo-600 dark:text-indigo-400 bg-indigo-500/5 border border-indigo-500/15 rounded-xl px-3 py-2">
                Regional client delivery automatically reaches only authenticated clients who have submitted/active transactions with the selected regional office.
              </p>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                Message
              </label>
              <textarea
                required
                rows={4}
                maxLength={4000}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Detailed announcement or reminder text..."
                className="w-full px-3.5 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-xl text-sm text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:border-indigo-500"
              />
            </div>

            {/* Optional Schedule Window */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                  Start Date & Time (Optional)
                </label>
                <input
                  type="datetime-local"
                  value={startDateInput}
                  onChange={(e) => setStartDateInput(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-xl text-xs text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                  End Date & Time (Optional)
                </label>
                <input
                  type="datetime-local"
                  value={endDateInput}
                  min={startDateInput.length > 0 ? startDateInput : undefined}
                  onChange={(e) => setEndDateInput(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-xl text-xs text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500"
                />
              </div>
            </div>

            <div className="flex items-center gap-2 pt-1">
              <input
                type="checkbox"
                id="isActive"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
                className="rounded border-slate-300 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-indigo-600 focus:ring-indigo-500"
              />
              <label htmlFor="isActive" className="text-xs text-slate-700 dark:text-slate-300">
                Publish immediately (or at scheduled start date)
              </label>
            </div>

            <div className="flex flex-col-reverse sm:flex-row justify-end gap-2 sm:gap-3 pt-4 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="px-4 py-2 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700 rounded-xl text-sm hover:bg-slate-100 dark:hover:bg-slate-700 font-medium"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="px-5 py-2 bg-indigo-600 text-white rounded-xl text-sm hover:bg-indigo-500 font-medium disabled:opacity-50"
              >
                {isSubmitting
                  ? "Saving..."
                  : editingAnnouncement !== null
                  ? "Update Announcement"
                  : "Create Announcement"}
              </button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Modal */}
      <ConfirmActionDialog
        isOpen={deletingId !== null}
        title="Delete Announcement"
        description="Are you sure you want to permanently delete this announcement? This action cannot be undone."
        confirmLabel="Delete Announcement"
        onConfirm={handleDeleteConfirm}
        onClose={() => setDeletingId(null)}
      />

      <ToastNotification toast={toast} onClose={() => setToast(null)} />
    </div>
  );
}
