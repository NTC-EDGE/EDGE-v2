"use client";

import { useState, useRef, useEffect, type ChangeEvent, type DragEvent } from "react";
import {
  buildReportLogoUrl,
  normalizeReportLogoBaseUrl,
  safeAsync,
  type ReportLogoMetadataDto,
  type ReportLogoSlot,
} from "@edge/api";
import { useSystemConfigService } from "@/services/systemConfigService";
import {
  Image as ImageIcon,
  Upload,
  RotateCcw,
  CheckCircle2,
  FileText,
  Mail,
  Loader2,
  Check,
  X,
  AlertTriangle,
  RefreshCw,
} from "lucide-react";
import { ConfirmActionDialog } from "@/components/ui/confirm-action-dialog";
import { getErrorMessage, type ToastMessage } from "@/components/ui/toast-notification";

const MAX_LOGO_SIZE_BYTES = 2 * 1024 * 1024; // 2 MB
const ACCEPTED_MIME_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);

interface ReportLogoBrandingSectionProps {
  applyToEmails: boolean;
  isApplyToEmailsDirty: boolean;
  onToggleApplyToEmails: (nextEnabled: boolean) => void;
  onNotify: (toast: ToastMessage) => void;
  onLogoMutated?: () => void;
}

function resolveFullLogoUrl(logo: ReportLogoMetadataDto | undefined, fallbackSlot: ReportLogoSlot): string {
  if (logo !== undefined && logo.url.trim().length > 0) {
    if (logo.url.startsWith("http://") || logo.url.startsWith("https://")) {
      return logo.url;
    }
    const base = normalizeReportLogoBaseUrl();
    return base.length > 0 ? `${base}${logo.url}` : logo.url;
  }
  return buildReportLogoUrl(fallbackSlot, "default");
}

function formatUpdatedTimestamp(updatedAt: string | null): string | null {
  if (updatedAt === null || updatedAt.trim().length === 0) {
    return null;
  }
  const parsed = new Date(updatedAt);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }
  return parsed.toLocaleString("en-PH", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function validateSelectedLogoFile(file: File): string | null {
  if (file.size === 0) {
    return "The selected file is empty. Please choose a valid PNG, JPEG, or WebP image.";
  }
  if (file.size > MAX_LOGO_SIZE_BYTES) {
    return "Logo image exceeds the 2 MB limit. Please upload a smaller image.";
  }
  const normalizedType = file.type.toLowerCase();
  const lowerName = file.name.toLowerCase();
  const hasAllowedExtension =
    lowerName.endsWith(".png") ||
    lowerName.endsWith(".jpg") ||
    lowerName.endsWith(".jpeg") ||
    lowerName.endsWith(".webp");

  if (!ACCEPTED_MIME_TYPES.has(normalizedType) && !hasAllowedExtension) {
    return "Unsupported image format. Please upload a PNG, JPEG, or WebP file.";
  }
  return null;
}

export function ReportLogoBrandingSection({
  applyToEmails,
  isApplyToEmailsDirty,
  onToggleApplyToEmails,
  onNotify,
  onLogoMutated,
}: ReportLogoBrandingSectionProps) {
  const { useReportLogosConfiguration, uploadReportLogo, resetReportLogo } =
    useSystemConfigService();

  const { data: configData, error: configError, isLoading, mutate } = useReportLogosConfiguration();

  const [uploadingSlot, setUploadingSlot] = useState<ReportLogoSlot | null>(null);
  const [resettingSlot, setResettingSlot] = useState<ReportLogoSlot | null>(null);
  const [confirmResetSlot, setConfirmResetSlot] = useState<ReportLogoSlot | null>(null);
  const [dragOverSlot, setDragOverSlot] = useState<ReportLogoSlot | null>(null);
  const [failedPreviewUrls, setFailedPreviewUrls] = useState<Record<ReportLogoSlot, string | null>>({
    left_seal: null,
    agency_seal: null,
  });

  const leftFileInputRef = useRef<HTMLInputElement | null>(null);
  const agencyFileInputRef = useRef<HTMLInputElement | null>(null);

  const logos = Array.isArray(configData?.logos) ? configData.logos : [];
  const leftLogo = logos.find((item) => item.slot === "left_seal");
  const agencyLogo = logos.find((item) => item.slot === "agency_seal");

  const leftPreviewUrl = resolveFullLogoUrl(leftLogo, "left_seal");
  const agencyPreviewUrl = resolveFullLogoUrl(agencyLogo, "agency_seal");

  useEffect(() => {
    setFailedPreviewUrls((prev) =>
      prev.left_seal === leftPreviewUrl ? prev : { ...prev, left_seal: null }
    );
  }, [leftPreviewUrl]);

  useEffect(() => {
    setFailedPreviewUrls((prev) =>
      prev.agency_seal === agencyPreviewUrl ? prev : { ...prev, agency_seal: null }
    );
  }, [agencyPreviewUrl]);

  const leftImageFailed = failedPreviewUrls.left_seal === leftPreviewUrl;
  const agencyImageFailed = failedPreviewUrls.agency_seal === agencyPreviewUrl;

  const markPreviewFailed = (slot: ReportLogoSlot, url: string) => {
    setFailedPreviewUrls((prev) => ({ ...prev, [slot]: url }));
  };

  const applyUpdatedSlotToCache = async (updated: ReportLogoMetadataDto) => {
    await mutate(
      (current) => {
        if (current === undefined) {
          return {
            logos: [updated],
            applyToEmails,
          };
        }
        const existingLogos = Array.isArray(current.logos) ? current.logos : [];
        const hasSlot = existingLogos.some((item) => item.slot === updated.slot);
        const nextLogos = hasSlot
          ? existingLogos.map((item) => (item.slot === updated.slot ? updated : item))
          : [...existingLogos, updated];
        return {
          ...current,
          logos: nextLogos,
        };
      },
      { revalidate: true }
    );
  };

  const handleUploadFile = async (slot: ReportLogoSlot, file: File) => {
    const validationError = validateSelectedLogoFile(file);
    if (validationError !== null) {
      onNotify({ message: validationError, type: "error" });
      return;
    }

    setUploadingSlot(slot);
    const [updated, err] = await safeAsync(uploadReportLogo(slot, file));
    setUploadingSlot(null);

    if (err !== null || updated === null) {
      onNotify({
        message: getErrorMessage(err, "Failed to upload report logo image."),
        type: "error",
      });
      return;
    }

    setFailedPreviewUrls((prev) => ({ ...prev, [slot]: null }));
    await applyUpdatedSlotToCache(updated);
    if (onLogoMutated !== undefined) {
      onLogoMutated();
    }

    const slotLabel = slot === "left_seal" ? "Left Header Seal" : "NTC Official Agency Seal";
    onNotify({
      message: `${slotLabel} updated successfully. All generated reports will now use "${updated.fileName}".`,
      type: "success",
    });
  };

  const handleFileInputChange = (slot: ReportLogoSlot) => (e: ChangeEvent<HTMLInputElement>) => {
    const selected = e.target.files?.[0];
    e.target.value = "";
    if (selected !== undefined) {
      void handleUploadFile(slot, selected);
    }
  };

  const handleDrop = (slot: ReportLogoSlot) => (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragOverSlot(null);
    const dropped = e.dataTransfer.files?.[0];
    if (dropped !== undefined) {
      void handleUploadFile(slot, dropped);
    }
  };

  const executeResetSlot = async () => {
    if (confirmResetSlot === null) {
      return;
    }

    const targetSlot = confirmResetSlot;
    setResettingSlot(targetSlot);
    const [updated, err] = await safeAsync(resetReportLogo(targetSlot));
    setResettingSlot(null);
    setConfirmResetSlot(null);

    if (err !== null || updated === null) {
      onNotify({
        message: getErrorMessage(err, "Failed to reset report logo to default."),
        type: "error",
      });
      return;
    }

    setFailedPreviewUrls((prev) => ({ ...prev, [targetSlot]: null }));
    await applyUpdatedSlotToCache(updated);
    if (onLogoMutated !== undefined) {
      onLogoMutated();
    }

    const slotLabel = targetSlot === "left_seal" ? "Left Header Seal" : "NTC Official Agency Seal";
    onNotify({
      message: `${slotLabel} has been restored to the built-in default image.`,
      type: "success",
    });
  };

  const slotCards: Array<{
    slot: ReportLogoSlot;
    title: string;
    subtitle: string;
    recommendedTip: string;
    defaultName: string;
    metadata: ReportLogoMetadataDto | undefined;
    previewUrl: string;
    inputRef: typeof leftFileInputRef;
  }> = [
    {
      slot: "left_seal",
      title: "Left Header Seal",
      subtitle: "PH Seal, Bagong Pilipinas, or government seal on document headers.",
      recommendedTip: "PNG, JPG, or WebP (max 2 MB). Transparent PNG recommended.",
      defaultName: "ph-seal.png",
      metadata: leftLogo,
      previewUrl: leftPreviewUrl,
      inputRef: leftFileInputRef,
    },
    {
      slot: "agency_seal",
      title: "Right Header Seal (NTC Logo)",
      subtitle: "NTC seal on document headers, watermarks, and emails.",
      recommendedTip: "PNG, JPG, or WebP (max 2 MB). Transparent PNG recommended.",
      defaultName: "ntc-Logo.png",
      metadata: agencyLogo,
      previewUrl: agencyPreviewUrl,
      inputRef: agencyFileInputRef,
    },
  ];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="border-b border-slate-100 dark:border-slate-800 pb-4">
        <h2 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
          <ImageIcon className="h-5 w-5 text-indigo-500" />
          <span>Report &amp; Document Logos</span>
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
          Changes apply immediately across all reports, issued accountable forms, and emails.
        </p>
      </div>

      {configError !== undefined && configError !== null && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50/70 dark:bg-rose-950/30 px-4 py-3 text-xs text-rose-700 dark:text-rose-300">
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span className="truncate">
              {getErrorMessage(configError, "Could not load report logo settings.")}
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              setFailedPreviewUrls({ left_seal: null, agency_seal: null });
              void mutate();
            }}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg font-semibold bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-800 hover:bg-rose-50 dark:hover:bg-rose-950/50 shrink-0"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Retry</span>
          </button>
        </div>
      )}

      {/* Live Document Header Mockup Preview */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-4 sm:p-5 space-y-3">
        <div className="flex items-center gap-2">
          <FileText className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
          <span className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
            Header Preview
          </span>
        </div>

        <div className="bg-white rounded-xl border border-slate-300 shadow-sm p-4 sm:p-5 max-w-3xl mx-auto">
          <div className="flex items-center justify-between gap-3 sm:gap-6 border-b-2 border-slate-900 pb-3.5">
            <div className="h-14 w-14 sm:h-16 sm:w-16 shrink-0 flex items-center justify-center rounded-lg bg-slate-50 border border-slate-200/80 p-1">
              {isLoading ? (
                <Loader2 className="h-5 w-5 text-slate-400 animate-spin" />
              ) : leftImageFailed ? (
                <ImageIcon className="h-5 w-5 text-slate-400" aria-label="Left header seal unavailable" />
              ) : (
                <img
                  src={leftPreviewUrl}
                  alt="Active Left Header Seal"
                  onError={() => markPreviewFailed("left_seal", leftPreviewUrl)}
                  className="max-h-full max-w-full object-contain"
                />
              )}
            </div>

            <div className="flex-1 text-center min-w-0">
              <p className="text-[10px] sm:text-xs font-serif font-semibold text-slate-800 uppercase tracking-wide">
                Republic of the Philippines
              </p>
              <p className="text-[9px] sm:text-[11px] font-serif text-slate-600 uppercase truncate">
                Department of Information and Communications Technology
              </p>
              <p className="text-xs sm:text-sm font-serif font-bold text-slate-950 uppercase tracking-wide mt-0.5">
                National Telecommunications Commission
              </p>
              <p className="text-[10px] sm:text-xs font-bold text-blue-900 uppercase mt-1">
                Statutory Report / Statement of Account Header
              </p>
            </div>

            <div className="h-14 w-14 sm:h-16 sm:w-16 shrink-0 flex items-center justify-center rounded-lg bg-slate-50 border border-slate-200/80 p-1">
              {isLoading ? (
                <Loader2 className="h-5 w-5 text-slate-400 animate-spin" />
              ) : agencyImageFailed ? (
                <ImageIcon className="h-5 w-5 text-slate-400" aria-label="Agency seal unavailable" />
              ) : (
                <img
                  src={agencyPreviewUrl}
                  alt="Active Right Agency Seal"
                  onError={() => markPreviewFailed("agency_seal", agencyPreviewUrl)}
                  className="max-h-full max-w-full object-contain"
                />
              )}
            </div>
          </div>
        </div>
      </div>

      {/* 2 Seal Management Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {slotCards.map((card) => {
          const isCustom = card.metadata?.isCustom === true;
          const isUploading = uploadingSlot === card.slot;
          const isResetting = resettingSlot === card.slot;
          const isBusy = isUploading || isResetting;
          const isDragging = dragOverSlot === card.slot;
          const updatedLabel = formatUpdatedTimestamp(card.metadata?.updatedAt ?? null);

          return (
            <div
              key={card.slot}
              onDragOver={(e) => {
                e.preventDefault();
                setDragOverSlot(card.slot);
              }}
              onDragLeave={() => setDragOverSlot(null)}
              onDrop={handleDrop(card.slot)}
              className={`rounded-2xl border p-5 transition-all flex flex-col justify-between gap-4 ${
                isDragging
                  ? "border-indigo-500 bg-indigo-50/60 dark:bg-indigo-950/30 ring-2 ring-indigo-500/20"
                  : "border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50"
              }`}
            >
              <div className="space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="space-y-1 min-w-0 flex-1">
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                      {card.title}
                    </h3>
                    <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                      {card.subtitle}
                    </p>
                  </div>
                  {isCustom ? (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 shrink-0">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span>Custom Logo</span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-slate-200/80 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700 shrink-0">
                      <span>Built-in Default</span>
                    </span>
                  )}
                </div>

                {/* Current Logo Preview Box */}
                <div className="flex flex-col sm:flex-row items-center gap-4 p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                  <div
                    className="h-24 w-24 shrink-0 rounded-xl border border-slate-200 dark:border-slate-700 flex items-center justify-center p-2 overflow-hidden"
                    style={{
                      backgroundImage:
                        "linear-gradient(45deg, #f1f5f9 25%, transparent 25%), linear-gradient(-45deg, #f1f5f9 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #f1f5f9 75%), linear-gradient(-45deg, transparent 75%, #f1f5f9 75%)",
                      backgroundSize: "12px 12px",
                      backgroundPosition: "0 0, 0 6px, 6px -6px, -6px 0px",
                      backgroundColor: "#ffffff",
                    }}
                  >
                    {isLoading || isBusy ? (
                      <Loader2 className="h-6 w-6 text-indigo-500 animate-spin" />
                    ) : failedPreviewUrls[card.slot] === card.previewUrl ? (
                      <ImageIcon className="h-6 w-6 text-slate-400" aria-label={`${card.title} unavailable`} />
                    ) : (
                      <img
                        src={card.previewUrl}
                        alt={card.title}
                        onError={() => markPreviewFailed(card.slot, card.previewUrl)}
                        className="max-h-full max-w-full object-contain"
                      />
                    )}
                  </div>

                  <div className="flex-1 min-w-0 text-center sm:text-left space-y-1.5">
                    <p className="text-xs font-semibold text-slate-800 dark:text-slate-200 truncate">
                      Active File:{" "}
                      <span className="font-mono text-indigo-600 dark:text-indigo-400">
                        {isCustom ? card.metadata?.fileName : card.defaultName}
                      </span>
                    </p>
                    {updatedLabel !== null && isCustom && (
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Last updated: {updatedLabel}
                      </p>
                    )}
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                      {card.recommendedTip}
                    </p>
                  </div>
                </div>
              </div>

              {/* Action Controls */}
              <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-slate-200/70 dark:border-slate-800/70">
                <input
                  ref={card.inputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={handleFileInputChange(card.slot)}
                  className="hidden"
                />

                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => card.inputRef.current?.click()}
                  className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold bg-indigo-600 hover:bg-indigo-500 text-white shadow-sm transition-all disabled:opacity-50"
                >
                  {isUploading ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Upload className="h-4 w-4" />
                  )}
                  <span>
                    {isUploading
                      ? "Uploading..."
                      : isCustom
                      ? "Replace Logo Image"
                      : "Upload Custom Logo"}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={!isCustom || isBusy}
                  onClick={() => setConfirmResetSlot(card.slot)}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs font-semibold bg-slate-200/80 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 transition-all disabled:opacity-40 disabled:cursor-not-allowed"
                  title={
                    isCustom
                      ? "Remove custom upload and restore built-in default seal"
                      : "Already using built-in default seal"
                  }
                >
                  {isResetting ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <RotateCcw className="h-3.5 w-3.5" />
                  )}
                  <span>Reset to Default</span>
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Email Branding Sync Toggle */}
      <div
        className={`p-5 rounded-2xl border transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
          isApplyToEmailsDirty
            ? "bg-amber-50/50 dark:bg-amber-950/25 border-amber-400/70"
            : "bg-slate-50 dark:bg-slate-950/60 border-slate-200 dark:border-slate-800"
        }`}
      >
        <div className="flex items-start gap-3">
          <div className="p-2.5 rounded-xl bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5">
            <Mail className="h-5 w-5" />
          </div>
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm font-bold text-slate-900 dark:text-white">
                Apply NTC Agency Logo to Outbound System Emails
              </p>
              {isApplyToEmailsDirty && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30">
                  <span className="h-1.5 w-1.5 rounded-full bg-amber-500 animate-pulse" />
                  Unsaved Change
                </span>
              )}
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Use the configured NTC seal in outbound system emails.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5 shrink-0 self-end sm:self-center">
          <span
            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold border ${
              applyToEmails
                ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30"
                : "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30"
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full ${
                applyToEmails ? "bg-emerald-500" : "bg-amber-500"
              }`}
            />
            {applyToEmails ? "ENABLED" : "DISABLED"}
          </span>

          <button
            type="button"
            role="switch"
            aria-checked={applyToEmails}
            onClick={() => onToggleApplyToEmails(!applyToEmails)}
            className={`relative inline-flex h-8 w-16 shrink-0 cursor-pointer items-center rounded-full border p-1 transition-all duration-300 ${
              applyToEmails
                ? "bg-gradient-to-r from-emerald-500 to-emerald-600 border-emerald-500/50"
                : "bg-amber-500/20 border-amber-500/40"
            }`}
          >
            <span
              className={`pointer-events-none flex h-6 w-6 transform items-center justify-center rounded-full bg-white shadow-md transition-transform duration-300 ${
                applyToEmails ? "translate-x-8" : "translate-x-0"
              }`}
            >
              {applyToEmails ? (
                <Check className="h-3.5 w-3.5 stroke-[3] text-emerald-600" />
              ) : (
                <X className="h-3.5 w-3.5 stroke-[3] text-amber-600" />
              )}
            </span>
          </button>
        </div>
      </div>

      {/* Reset Confirmation Modal */}
      <ConfirmActionDialog
        isOpen={confirmResetSlot !== null}
        onClose={() => resettingSlot === null && setConfirmResetSlot(null)}
        onConfirm={executeResetSlot}
        title="Reset Report Logo to Default?"
        description={
          confirmResetSlot === "left_seal"
            ? "This will remove the custom Left Header Seal image and immediately restore the built-in Republic of the Philippines Seal (ph-seal.png) across all reports."
            : "This will remove the custom NTC Official Agency Seal image and immediately restore the built-in NTC Seal (ntc-Logo.png) across all reports and emails."
        }
        confirmLabel="Reset to Built-in Default"
        cancelLabel="Cancel"
        loading={resettingSlot !== null}
      />
    </div>
  );
}
