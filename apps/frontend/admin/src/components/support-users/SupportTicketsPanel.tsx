"use client";

import React, { useState } from "react";
import {
  Ticket,
  Search,
  RefreshCw,
  CheckCircle2,
  Clock,
  AlertTriangle,
  Loader2,
  Building2,
  Mail,
} from "lucide-react";
import { parseApiError, SupportTicketDto, SupportTicketStatus } from "@edge/api";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";

interface SupportTicketsPanelProps {
  tickets: SupportTicketDto[];
  loading: boolean;
  onRefresh: () => void;
  onUpdateTicketStatus: (
    ticketId: string,
    status: SupportTicketStatus,
    resolutionNotes: string
  ) => Promise<void>;
}

const STATUS_OPTIONS: readonly SupportTicketStatus[] = [
  "Open",
  "In Progress",
  "Resolved",
  "Closed",
];

function getStatusClass(status: SupportTicketStatus): string {
  switch (status) {
    case "Resolved":
    case "Closed":
      return "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30";
    case "In Progress":
      return "bg-blue-500/15 text-blue-700 dark:text-blue-300 border-blue-500/30";
    case "Open":
    default:
      return "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30";
  }
}

function getPriorityClass(priority: string): string {
  switch (priority) {
    case "Urgent":
      return "bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30";
    case "High":
      return "bg-orange-500/15 text-orange-700 dark:text-orange-300 border-orange-500/30";
    case "Medium":
      return "bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/30";
    default:
      return "bg-slate-500/15 text-slate-700 dark:text-slate-300 border-slate-500/30";
  }
}

export function SupportTicketsPanel({
  tickets,
  loading,
  onRefresh,
  onUpdateTicketStatus,
}: SupportTicketsPanelProps) {
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [priorityFilter, setPriorityFilter] = useState<string>("ALL");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [draftStatusById, setDraftStatusById] = useState<Record<string, SupportTicketStatus>>({});
  const [draftNotesById, setDraftNotesById] = useState<Record<string, string>>({});
  const [savingId, setSavingId] = useState<string | null>(null);

  const filtered = tickets.filter((t) => {
    const matchesStatus = statusFilter === "ALL" || t.status === statusFilter;
    const matchesPriority = priorityFilter === "ALL" || t.priority === priorityFilter;
    const q = search.trim().toLowerCase();
    const matchesSearch =
      q.length === 0 ||
      t.ticketNumber.toLowerCase().includes(q) ||
      t.subject.toLowerCase().includes(q) ||
      t.description.toLowerCase().includes(q) ||
      t.reporterName.toLowerCase().includes(q) ||
      t.reporterEmail.toLowerCase().includes(q) ||
      t.category.toLowerCase().includes(q);
    return matchesStatus && matchesPriority && matchesSearch;
  });

  const handleToggleExpand = (ticket: SupportTicketDto) => {
    if (expandedId === ticket.id) {
      setExpandedId(null);
      return;
    }
    setExpandedId(ticket.id);
    setDraftStatusById((prev) => ({
      ...prev,
      [ticket.id]: prev[ticket.id] ?? ticket.status,
    }));
    setDraftNotesById((prev) => ({
      ...prev,
      [ticket.id]: prev[ticket.id] ?? ticket.resolutionNotes ?? "",
    }));
  };

  const handleSave = async (ticket: SupportTicketDto) => {
    const nextStatus = draftStatusById[ticket.id] ?? ticket.status;
    const nextNotes = draftNotesById[ticket.id] ?? ticket.resolutionNotes ?? "";
    setSavingId(ticket.id);
    try {
      await onUpdateTicketStatus(ticket.id, nextStatus, nextNotes);
      toast.success(`Ticket ${ticket.ticketNumber} updated to ${nextStatus}.`);
    } catch (err: unknown) {
      console.error("[SupportTicketsPanel] Ticket update failed:", err);
      toast.error(parseApiError(err, "Failed to update ticket."));
    } finally {
      setSavingId(null);
    }
  };

  return (
    <div className="space-y-4">
      {/* Filter Toolbar */}
      <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-col md:flex-row gap-3 items-stretch md:items-center justify-between">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by ticket #, subject, reporter name/email, or category..."
            className="w-full pl-9 pr-3 py-2 text-xs rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-cyan-500"
          />
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="w-full sm:w-auto max-w-full min-w-0 px-3 py-2 text-xs rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white"
          >
            <option value="ALL">All Statuses</option>
            {STATUS_OPTIONS.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>

          <select
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value)}
            className="w-full sm:w-auto max-w-full min-w-0 px-3 py-2 text-xs rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white"
          >
            <option value="ALL">All Priorities</option>
            <option value="Urgent">Urgent</option>
            <option value="High">High</option>
            <option value="Medium">Medium</option>
            <option value="Low">Low</option>
          </select>

          <Button
            variant="outline"
            size="sm"
            onClick={onRefresh}
            className="text-xs rounded-xl flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </Button>
        </div>
      </div>

      {/* Tickets List */}
      {loading && tickets.length === 0 ? (
        <div className="p-12 text-center rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <Loader2 className="w-6 h-6 animate-spin text-cyan-500 mx-auto" />
          <p className="text-xs text-slate-500 mt-2">Loading support tickets...</p>
        </div>
      ) : filtered.length === 0 ? (
        <div className="p-12 text-center rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2">
          <Ticket className="w-8 h-8 text-slate-400 mx-auto" />
          <p className="text-sm font-semibold text-slate-900 dark:text-white">
            No support tickets found
          </p>
          <p className="text-xs text-slate-500">
            Staff tickets submitted from Manage Account -&gt; Help &amp; Support will appear here for Central IT triage.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((ticket) => {
            const isExpanded = expandedId === ticket.id;
            const draftStatus = draftStatusById[ticket.id] ?? ticket.status;
            const draftNotes = draftNotesById[ticket.id] ?? ticket.resolutionNotes ?? "";
            const isSaving = savingId === ticket.id;

            return (
              <div
                key={ticket.id}
                className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden transition-colors"
              >
                <button
                  type="button"
                  onClick={() => handleToggleExpand(ticket)}
                  className="w-full p-4 text-left flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                >
                  <div className="space-y-1 flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono text-xs font-bold text-purple-600 dark:text-purple-400">
                        {ticket.ticketNumber}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border ${getStatusClass(
                          ticket.status
                        )}`}
                      >
                        {ticket.status}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border ${getPriorityClass(
                          ticket.priority
                        )}`}
                      >
                        {ticket.priority}
                      </span>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400">
                        {ticket.category}
                      </span>
                    </div>

                    <h4 className="text-sm font-bold text-slate-900 dark:text-white truncate">
                      {ticket.subject}
                    </h4>

                    <div className="flex items-center gap-4 flex-wrap text-[11px] text-slate-500 dark:text-slate-400">
                      <span className="flex items-center gap-1">
                        <Mail className="w-3 h-3" />
                        {ticket.reporterName} ({ticket.reporterEmail})
                      </span>
                      {ticket.tenantName && (
                        <span className="flex items-center gap-1">
                          <Building2 className="w-3 h-3" />
                          {ticket.tenantName}
                        </span>
                      )}
                      <span className="flex items-center gap-1">
                        <Clock className="w-3 h-3" />
                        {new Date(ticket.createdAt).toLocaleString()}
                      </span>
                    </div>
                  </div>

                  <span className="text-xs font-semibold text-cyan-600 dark:text-cyan-400 shrink-0">
                    {isExpanded ? "Hide Details" : "Triage / Resolve"}
                  </span>
                </button>

                {isExpanded && (
                  <div className="p-4 pt-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 space-y-4">
                    <div className="space-y-1">
                      <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                        Reported Issue {ticket.affectedModule ? `• Module: ${ticket.affectedModule}` : ""}
                        {ticket.reporterRole ? ` • Role: ${ticket.reporterRole}` : ""}
                      </p>
                      <p className="text-xs text-slate-800 dark:text-slate-200 whitespace-pre-wrap leading-relaxed bg-white dark:bg-slate-900 p-3 rounded-xl border border-slate-200 dark:border-slate-800">
                        {ticket.description}
                      </p>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-start">
                      <div className="space-y-1">
                        <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                          Ticket Status
                        </label>
                        <select
                          value={draftStatus}
                          onChange={(e) => {
                            const val = e.target.value;
                            if (
                              val === "Open" ||
                              val === "In Progress" ||
                              val === "Resolved" ||
                              val === "Closed"
                            ) {
                              setDraftStatusById((prev) => ({ ...prev, [ticket.id]: val }));
                            }
                          }}
                          className="w-full px-3 py-2 text-xs rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white"
                        >
                          {STATUS_OPTIONS.map((st) => (
                            <option key={st} value={st}>
                              {st}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="md:col-span-2 space-y-1">
                        <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                          IT Resolution Notes (visible to reporter)
                        </label>
                        <textarea
                          rows={2}
                          value={draftNotes}
                          onChange={(e) =>
                            setDraftNotesById((prev) => ({
                              ...prev,
                              [ticket.id]: e.target.value,
                            }))
                          }
                          placeholder="Record troubleshooting steps or resolution details..."
                          className="w-full p-2.5 text-xs rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-cyan-500"
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
                        {ticket.status === "Resolved" || ticket.status === "Closed" ? (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                        ) : (
                          <AlertTriangle className="w-3.5 h-3.5 text-amber-500" />
                        )}
                        <span>
                          Last updated: {new Date(ticket.lastUpdatedAt).toLocaleString()}
                        </span>
                      </div>

                      <Button
                        size="sm"
                        disabled={isSaving}
                        onClick={() => {
                          void handleSave(ticket);
                        }}
                        className="bg-cyan-600 hover:bg-cyan-500 text-white text-xs rounded-xl px-4"
                      >
                        {isSaving ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" />
                        ) : null}
                        Save Ticket Update
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
