"use client";

import { useState, useEffect, useMemo, useCallback } from "react";
import { useRouter } from "next/navigation";
import { useUser } from "@clerk/nextjs";
import { safeAsync } from "@edge/api";
import {
  useSystemConfigService,
  SystemConfig,
  SendTestEmailResult,
} from "@/services/systemConfigService";
import {
  Sliders,
  Shield,
  Mail,
  UploadCloud,
  Power,
  Save,
  Send,
  CheckCircle,
  Settings,
  Search,
  RefreshCw,
  AlertTriangle,
  RotateCcw,
  Lock,
  Unlock,
  Check,
  X,
  Server,
  Clock,
  FileCheck,
  Image as ImageIcon,
  ChevronDown,
  ChevronUp,
} from "lucide-react";
import { ToastNotification, ToastMessage, getErrorMessage } from "@/components/ui/toast-notification";
import { Button } from "@/components/ui/button";
import { ConfirmActionDialog } from "@/components/ui/confirm-action-dialog";
import { isForbiddenError, PageForbiddenState } from "@/components/PageForbiddenState";
import { ReportLogoBrandingSection } from "@/components/system-config/ReportLogoBrandingSection";
import { CollapsibleConfigGroup } from "@/components/system-config/CollapsibleConfigGroup";

type ConfigGroupId =
  | "General"
  | "ReportBranding"
  | "Renewal"
  | "Security"
  | "Email"
  | "Upload"
  | "Maintenance";

const CONFIG_GROUP_ORDER: readonly ConfigGroupId[] = [
  "General",
  "ReportBranding",
  "Renewal",
  "Security",
  "Email",
  "Upload",
  "Maintenance",
];

const GROUP_SEARCH_TERMS: Record<ConfigGroupId, string> = {
  General: "general settings portal name identity helpdesk support email",
  ReportBranding: "report document branding logo logos seal seals header bagong pilipinas ntc email",
  Renewal: "license renewal expiration reminder milestones validity years",
  Security: "security policies idle session timeout lockout failed logins",
  Email: "email smtp outbound mail server port ssl tls starttls sender portal url",
  Upload: "file upload limits storage attachment size mb extensions",
  Maintenance: "maintenance mode lockout global client internal portal switch",
};

const CATEGORY_KEYS: Record<string, string[]> = {
  General: ["SYSTEM_NAME", "SUPPORT_EMAIL"],
  Renewal: ["Renewal:DaysBeforeExpiration", "Renewal:DefaultValidityYears"],
  Security: ["SESSION_TIMEOUT_MINS", "MAX_FAILED_LOGINS"],
  Email: [
    "EMAIL_ENABLED",
    "SMTP_SERVER",
    "SMTP_PORT",
    "SMTP_USE_SSL",
    "SMTP_USERNAME",
    "SMTP_PASSWORD",
    "SMTP_FROM_EMAIL",
    "SMTP_FROM_NAME",
    "CLIENT_PORTAL_BASE_URL",
    "INTERNAL_PORTAL_BASE_URL",
  ],
  Upload: ["MAX_UPLOAD_SIZE_MB", "ALLOWED_FILE_TYPES"],
  ReportBranding: ["REPORT_LOGO_APPLY_TO_EMAILS"],
  Maintenance: ["MAINTENANCE_MODE", "CLIENT_MAINTENANCE_MODE", "INTERNAL_MAINTENANCE_MODE"],
};

const KEY_TO_CATEGORY: Record<string, string> = Object.entries(CATEGORY_KEYS).reduce<Record<string, string>>(
  (acc, [category, keys]) => {
    for (const k of keys) {
      acc[k] = category;
    }
    return acc;
  },
  {}
);

const DEFAULT_CONFIG_VALUES: Record<string, string> = {
  SYSTEM_NAME: "NTC EDGE Portal",
  SUPPORT_EMAIL: "support@ntc.gov.ph",
  MAINTENANCE_MODE: "false",
  CLIENT_MAINTENANCE_MODE: "false",
  INTERNAL_MAINTENANCE_MODE: "false",
  MAX_UPLOAD_SIZE_MB: "25",
  ALLOWED_FILE_TYPES: ".pdf,.jpg,.jpeg,.png,.zip",
  EMAIL_ENABLED: "true",
  SMTP_SERVER: "smtp.ntc.gov.ph",
  SMTP_PORT: "587",
  SMTP_USE_SSL: "true",
  SMTP_USERNAME: "",
  SMTP_PASSWORD: "",
  SMTP_FROM_EMAIL: "no-reply@ntc.gov.ph",
  SMTP_FROM_NAME: "NTC EDGE Portal",
  CLIENT_PORTAL_BASE_URL: "http://localhost:8081",
  INTERNAL_PORTAL_BASE_URL: "http://localhost:8082",
  SESSION_TIMEOUT_MINS: "30",
  MAX_FAILED_LOGINS: "5",
  "Renewal:DaysBeforeExpiration": "60,30,15,1,0",
  "Renewal:DefaultValidityYears": "1",
  REPORT_LOGO_APPLY_TO_EMAILS: "true",
};

const CONFIG_LABELS: Record<string, string> = {
  SYSTEM_NAME: "System Title / Portal Name",
  SUPPORT_EMAIL: "Support Helpdesk Email",
  "Renewal:DaysBeforeExpiration": "Renewal Reminder Milestones (Days)",
  "Renewal:DefaultValidityYears": "Default Renewal Validity (Years)",
  SESSION_TIMEOUT_MINS: "Idle Session Timeout (Minutes)",
  MAX_FAILED_LOGINS: "Max Failed Login Lockout Threshold",
  EMAIL_ENABLED: "Outbound Email Delivery",
  SMTP_SERVER: "SMTP Server Host",
  SMTP_PORT: "SMTP Server Port",
  SMTP_USE_SSL: "SMTP SSL / STARTTLS Encryption",
  SMTP_USERNAME: "SMTP Username",
  SMTP_PASSWORD: "SMTP Password",
  SMTP_FROM_EMAIL: "Sender From Email Address",
  SMTP_FROM_NAME: "Sender Display Name",
  CLIENT_PORTAL_BASE_URL: "Client Portal Base URL",
  INTERNAL_PORTAL_BASE_URL: "Internal Officer Portal Base URL",
  MAX_UPLOAD_SIZE_MB: "Maximum Upload File Size (MB)",
  ALLOWED_FILE_TYPES: "Allowed Attachment Extensions",
  MAINTENANCE_MODE: "Global Maintenance Mode (All Portals)",
  CLIENT_MAINTENANCE_MODE: "Client Portal Maintenance Mode",
  INTERNAL_MAINTENANCE_MODE: "Internal Officer Portal Maintenance Mode",
  REPORT_LOGO_APPLY_TO_EMAILS: "Apply NTC Agency Logo to Outbound Emails",
};

const CONFIG_DESCRIPTIONS: Record<string, string> = {
  SYSTEM_NAME: "The global title displayed across headers, browser tabs, and system emails.",
  SUPPORT_EMAIL: "Primary helpdesk email address shown to external applicants for inquiries.",
  "Renewal:DaysBeforeExpiration": "Comma-separated days before expiration to notify clients for renewal and enable renewal button.",
  "Renewal:DefaultValidityYears": "Default statutory validity duration in years added to original expiration date upon renewal.",
  SESSION_TIMEOUT_MINS: "Automatically logs out inactive users after the specified duration in minutes.",
  MAX_FAILED_LOGINS: "Number of consecutive failed sign-in attempts before temporary account lockout.",
  EMAIL_ENABLED: "Master switch to enable or disable outbound SMTP email delivery across the portal.",
  SMTP_SERVER: "Outbound SMTP server hostname (e.g. smtp.ntc.gov.ph or smtp.gmail.com).",
  SMTP_PORT: "Outbound SMTP server port (use 587 for STARTTLS; Port 465 implicit SSL is not supported).",
  SMTP_USE_SSL: "Enable SSL/TLS encryption for SMTP connections.",
  SMTP_USERNAME: "SMTP authentication username or account email address.",
  SMTP_PASSWORD: "SMTP authentication password or App Password.",
  SMTP_FROM_EMAIL: "Default sender From email address for automated notifications.",
  SMTP_FROM_NAME: "Default sender display name for automated notifications.",
  CLIENT_PORTAL_BASE_URL: "Base URL of the Client Portal used in email notification links.",
  INTERNAL_PORTAL_BASE_URL: "Base URL of the Internal Officer Portal used in internal queue assignment email links.",
  MAX_UPLOAD_SIZE_MB: "Maximum file size in megabytes allowed per document attachment upload.",
  ALLOWED_FILE_TYPES: "Comma-separated list of permitted file extensions for applicant requirement uploads.",
  MAINTENANCE_MODE: "Global Master Switch: When active, both the Client Portal and Internal Officer Portal are locked in Maintenance Mode and all user account interactions are disabled.",
  CLIENT_MAINTENANCE_MODE: "Client Portal Only: When active, locks the Client Portal and disables external applicant account interactions while allowing Internal Officers to continue working.",
  INTERNAL_MAINTENANCE_MODE: "Internal Officer Portal Only: When active, locks the Internal Officer Portal and disables staff evaluations, accounting, and cashier actions while keeping the Client Portal open.",
  REPORT_LOGO_APPLY_TO_EMAILS: "When enabled, outbound SMTP notification emails embed the configured NTC Official Agency Seal.",
};

interface ConfigSliderSwitchProps {
  enabled: boolean;
  onChange: (nextEnabled: boolean) => void;
  disabled?: boolean;
  /**
   * "feature" = Green when enabled, Orange/Red when disabled (e.g. Email Delivery, SSL).
   * "maintenance" = Orange/Red warning when maintenance lock is enabled, Green when disabled/normal operation.
   */
  variant?: "feature" | "maintenance";
  enabledLabel?: string;
  disabledLabel?: string;
  lockedByGlobal?: boolean;
}

function ConfigSliderSwitch({
  enabled,
  onChange,
  disabled = false,
  variant = "feature",
  enabledLabel = "ENABLED",
  disabledLabel = "DISABLED",
  lockedByGlobal = false,
}: ConfigSliderSwitchProps) {
  const effectiveEnabled = enabled || lockedByGlobal;

  // Color semantics:
  // For "feature": Enabled = Emerald Green, Disabled = Amber/Rose
  // For "maintenance": Enabled (Locked) = Rose/Amber Alert, Disabled (Operational) = Emerald Green
  const isGreenState = variant === "feature" ? effectiveEnabled : !effectiveEnabled;

  const badgeClasses = isGreenState
    ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30"
    : variant === "maintenance"
    ? "bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30"
    : "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30";

  const dotClasses = isGreenState
    ? "bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.75)]"
    : variant === "maintenance"
    ? "bg-rose-500 shadow-[0_0_8px_rgba(244,63,94,0.75)] animate-pulse"
    : "bg-amber-500 shadow-[0_0_8px_rgba(245,158,11,0.75)]";

  const sliderTrackClasses = effectiveEnabled
    ? variant === "maintenance"
      ? "bg-gradient-to-r from-amber-500 to-rose-600 border-rose-500/50 shadow-md shadow-rose-500/20"
      : "bg-gradient-to-r from-emerald-500 to-emerald-600 border-emerald-500/50 shadow-md shadow-emerald-500/20"
    : variant === "maintenance"
    ? "bg-emerald-600/20 dark:bg-emerald-500/20 border-emerald-500/40"
    : "bg-amber-500/20 dark:bg-rose-500/20 border-amber-500/40 dark:border-rose-500/40";

  const statusText = lockedByGlobal
    ? "LOCKED BY GLOBAL"
    : effectiveEnabled
    ? enabledLabel
    : disabledLabel;

  return (
    <div className="flex flex-wrap items-center gap-2 sm:gap-3 shrink-0">
      {/* Live Color Status Pill (Green vs Orange/Red) */}
      <div
        className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-bold border transition-all duration-200 ${badgeClasses}`}
      >
        <span className={`h-2.5 w-2.5 rounded-full ${dotClasses}`} />
        <span>{statusText}</span>
      </div>

      {/* Animated Slider Toggle Control */}
      <button
        type="button"
        role="switch"
        aria-checked={effectiveEnabled}
        disabled={disabled || lockedByGlobal}
        onClick={() => onChange(!enabled)}
        className={`relative inline-flex h-8 w-16 shrink-0 cursor-pointer items-center rounded-full border p-1 transition-all duration-300 focus:outline-none focus:ring-2 focus:ring-indigo-500/40 disabled:opacity-60 disabled:cursor-not-allowed ${sliderTrackClasses}`}
        title={effectiveEnabled ? "Click to Disable" : "Click to Enable"}
      >
        <span
          className={`pointer-events-none flex h-6 w-6 transform items-center justify-center rounded-full bg-white shadow-md transition-transform duration-300 ${
            effectiveEnabled ? "translate-x-8" : "translate-x-0"
          }`}
        >
          {effectiveEnabled ? (
            <Check
              className={`h-3.5 w-3.5 stroke-[3] ${
                variant === "maintenance" ? "text-rose-600" : "text-emerald-600"
              }`}
            />
          ) : (
            <X
              className={`h-3.5 w-3.5 stroke-[3] ${
                variant === "maintenance" ? "text-emerald-600" : "text-amber-600"
              }`}
            />
          )}
        </span>
      </button>
    </div>
  );
}

type PendingNavigationTarget = { type: "route"; href: string } | null;

export default function SystemConfigPage() {
  const router = useRouter();
  const { useSystemConfigs, updateSystemConfig, sendTestEmail } = useSystemConfigService();
  const { user: clerkUser } = useUser();
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [expandedGroups, setExpandedGroups] = useState<Set<ConfigGroupId>>(() => new Set<ConfigGroupId>());
  const [searchCollapsedGroups, setSearchCollapsedGroups] = useState<Set<ConfigGroupId>>(() => new Set<ConfigGroupId>());
  const [searchTerm, setSearchTerm] = useState<string>("");

  // Baseline saved state vs currently edited state
  const [savedConfigsState, setSavedConfigsState] = useState<Record<string, string>>(DEFAULT_CONFIG_VALUES);
  const [configsState, setConfigsState] = useState<Record<string, string>>(DEFAULT_CONFIG_VALUES);
  const [hasInitializedFromApi, setHasInitializedFromApi] = useState(false);

  const [isSaving, setIsSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [isConfirmSaveOpen, setIsConfirmSaveOpen] = useState(false);

  // Test email diagnostic state
  const [testRecipientEmail, setTestRecipientEmail] = useState("");
  const [isSendingTestEmail, setIsSendingTestEmail] = useState(false);
  const [testEmailResult, setTestEmailResult] = useState<SendTestEmailResult | null>(null);

  useEffect(() => {
    const primaryEmail = clerkUser?.primaryEmailAddress?.emailAddress ?? "";
    if (primaryEmail.length > 0 && testRecipientEmail.length === 0) {
      setTestRecipientEmail(primaryEmail);
    }
  }, [clerkUser?.primaryEmailAddress?.emailAddress, testRecipientEmail.length]);

  // Unsaved changes navigation guard modal state
  const [pendingNavigation, setPendingNavigation] = useState<PendingNavigationTarget>(null);

  // Fetch all system configuration records at once so dirty tracking works across all tabs
  const { data: responseData, mutate, error } = useSystemConfigs(1, 500);

  const configs: SystemConfig[] = useMemo(() => {
    if (Array.isArray(responseData)) return responseData;
    if (responseData && Array.isArray(responseData.data)) return responseData.data;
    return [];
  }, [responseData]);

  useEffect(() => {
    if (configs.length > 0) {
      const stateMap: Record<string, string> = {};
      for (const c of configs) {
        stateMap[c.key] = c.value;
      }
      const merged: Record<string, string> = {
        ...DEFAULT_CONFIG_VALUES,
        ...stateMap,
      };
      setSavedConfigsState(merged);
      if (!hasInitializedFromApi) {
        setConfigsState(merged);
        setHasInitializedFromApi(true);
      }
    }
  }, [configs, hasInitializedFromApi]);

  // Compute all modified keys compared to savedConfigsState
  const dirtyKeys = useMemo(() => {
    const allKeys = Object.keys(DEFAULT_CONFIG_VALUES);
    return allKeys.filter(
      (key) => (configsState[key] ?? DEFAULT_CONFIG_VALUES[key] ?? "") !== (savedConfigsState[key] ?? DEFAULT_CONFIG_VALUES[key] ?? "")
    );
  }, [configsState, savedConfigsState]);

  const hasUnsavedChanges = dirtyKeys.length > 0;

  const dirtyCountByCategory = useMemo(() => {
    const counts: Record<ConfigGroupId, number> = {
      General: 0,
      ReportBranding: 0,
      Renewal: 0,
      Security: 0,
      Email: 0,
      Upload: 0,
      Maintenance: 0,
    };
    for (const key of dirtyKeys) {
      const cat = KEY_TO_CATEGORY[key];
      if (cat !== undefined && cat in counts) {
        const groupId = CONFIG_GROUP_ORDER.find((id) => id === cat);
        if (groupId !== undefined) {
          counts[groupId] += 1;
        }
      }
    }
    return counts;
  }, [dirtyKeys]);

  const isKeyDirty = useCallback(
    (key: string): boolean => {
      return (configsState[key] ?? DEFAULT_CONFIG_VALUES[key] ?? "") !== (savedConfigsState[key] ?? DEFAULT_CONFIG_VALUES[key] ?? "");
    },
    [configsState, savedConfigsState]
  );

  // Browser tab close / refresh protection when there are unsaved changes
  useEffect(() => {
    if (!hasUnsavedChanges) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [hasUnsavedChanges]);

  // Intercept sidebar / navbar anchor link clicks when there are unsaved changes
  useEffect(() => {
    if (!hasUnsavedChanges) return;

    const handleDocumentClick = (e: MouseEvent) => {
      const target = e.target;
      if (!(target instanceof Element)) return;
      const anchor = target.closest("a[href]");
      if (!anchor) return;
      const href = anchor.getAttribute("href");
      if (!href || href.startsWith("#") || href.startsWith("javascript:") || href === "/system-config") {
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      setPendingNavigation({ type: "route", href });
    };

    document.addEventListener("click", handleDocumentClick, true);
    return () => document.removeEventListener("click", handleDocumentClick, true);
  }, [hasUnsavedChanges]);

  const handleChange = (key: string, val: string) => {
    setConfigsState((prev) => ({ ...prev, [key]: val }));
  };

  const handleDiscardAllChanges = () => {
    setConfigsState({ ...savedConfigsState });
    setToast({
      message: "Unsaved configuration edits have been discarded.",
      type: "info",
    });
  };

  const isSearching = searchTerm.trim().length > 0;

  useEffect(() => {
    setSearchCollapsedGroups(new Set<ConfigGroupId>());
  }, [searchTerm]);

  const matchingGroupsForSearch = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return null;
    const matched = new Set<ConfigGroupId>();
    for (const groupId of CONFIG_GROUP_ORDER) {
      if (GROUP_SEARCH_TERMS[groupId].includes(q)) {
        matched.add(groupId);
        continue;
      }
      const keys = CATEGORY_KEYS[groupId] ?? [];
      for (const k of keys) {
        const label = (CONFIG_LABELS[k] ?? k).toLowerCase();
        const desc = (CONFIG_DESCRIPTIONS[k] ?? "").toLowerCase();
        if (k.toLowerCase().includes(q) || label.includes(q) || desc.includes(q)) {
          matched.add(groupId);
          break;
        }
      }
    }
    return matched;
  }, [searchTerm]);

  const visibleGroupIds = useMemo<ConfigGroupId[]>(() => {
    if (matchingGroupsForSearch === null) {
      return [...CONFIG_GROUP_ORDER];
    }
    return CONFIG_GROUP_ORDER.filter((id) => matchingGroupsForSearch.has(id));
  }, [matchingGroupsForSearch]);

  const isGroupExpanded = useCallback(
    (groupId: ConfigGroupId): boolean => {
      if (isSearching) {
        return !searchCollapsedGroups.has(groupId);
      }
      return expandedGroups.has(groupId);
    },
    [isSearching, searchCollapsedGroups, expandedGroups]
  );

  const toggleGroup = useCallback(
    (groupId: ConfigGroupId) => {
      if (isSearching) {
        setSearchCollapsedGroups((prev) => {
          const next = new Set(prev);
          if (next.has(groupId)) {
            next.delete(groupId);
          } else {
            next.add(groupId);
          }
          return next;
        });
        return;
      }
      setExpandedGroups((prev) => {
        const next = new Set(prev);
        if (next.has(groupId)) {
          next.delete(groupId);
        } else {
          next.add(groupId);
        }
        return next;
      });
    },
    [isSearching]
  );

  const expandAllGroups = useCallback(() => {
    if (isSearching) {
      setSearchCollapsedGroups(new Set<ConfigGroupId>());
      return;
    }
    setExpandedGroups(new Set<ConfigGroupId>(CONFIG_GROUP_ORDER));
  }, [isSearching]);

  const collapseAllGroups = useCallback(() => {
    if (isSearching) {
      setSearchCollapsedGroups(new Set<ConfigGroupId>(visibleGroupIds));
      return;
    }
    setExpandedGroups(new Set<ConfigGroupId>());
  }, [isSearching, visibleGroupIds]);

  const allVisibleExpanded =
    visibleGroupIds.length > 0 && visibleGroupIds.every((id) => isGroupExpanded(id));
  const anyVisibleExpanded = visibleGroupIds.some((id) => isGroupExpanded(id));

  const jumpToGroup = useCallback(
    (groupId: ConfigGroupId) => {
      if (matchingGroupsForSearch !== null && !matchingGroupsForSearch.has(groupId)) {
        setSearchTerm("");
      }
      setExpandedGroups((prev) => {
        const next = new Set(prev);
        next.add(groupId);
        return next;
      });
      setSearchCollapsedGroups((prev) => {
        if (!prev.has(groupId)) return prev;
        const next = new Set(prev);
        next.delete(groupId);
        return next;
      });
      window.requestAnimationFrame(() => {
        const el = document.getElementById(`config-group-${groupId}`);
        if (el !== null) {
          el.scrollIntoView({ behavior: "smooth", block: "start" });
        }
      });
    },
    [matchingGroupsForSearch]
  );

  const validatePendingEmailConfigs = useCallback(
    (keys: string[]): string | null => {
      if (keys.includes("SMTP_PORT")) {
        const rawPort = (configsState["SMTP_PORT"] ?? "").trim();
        if (rawPort.length > 0) {
          const parsed = Number.parseInt(rawPort, 10);
          if (!Number.isFinite(parsed) || String(parsed) !== rawPort || parsed < 1 || parsed > 65535) {
            return "SMTP Port must be a number between 1 and 65535.";
          }
          if (parsed === 465) {
            return "Port 465 (Implicit SSL) is not supported. Use Port 587 with STARTTLS.";
          }
        }
      }

      if (keys.includes("SMTP_FROM_EMAIL")) {
        const rawFrom = (configsState["SMTP_FROM_EMAIL"] ?? "").trim();
        if (rawFrom.length > 0 && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawFrom)) {
          return "Sender From Email Address must be a valid email address.";
        }
      }

      for (const urlKey of ["CLIENT_PORTAL_BASE_URL", "INTERNAL_PORTAL_BASE_URL"]) {
        if (keys.includes(urlKey)) {
          const rawUrl = (configsState[urlKey] ?? "").trim();
          if (rawUrl.length > 0) {
            try {
              const parsed = new URL(rawUrl);
              if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
                return `${CONFIG_LABELS[urlKey] ?? urlKey} must start with http:// or https://.`;
              }
            } catch {
              return `${CONFIG_LABELS[urlKey] ?? urlKey} must be a valid http:// or https:// URL.`;
            }
          }
        }
      }

      return null;
    },
    [configsState]
  );

  const executeSaveDirtyConfigs = async (afterSaveNavigation?: PendingNavigationTarget) => {
    const existingDbKeys = new Set(configs.map((c) => c.key));
    const hasAnyEmailEdit = dirtyKeys.some((k) => KEY_TO_CATEGORY[k] === "Email");
    const missingEmailDefaults = hasAnyEmailEdit
      ? (CATEGORY_KEYS.Email ?? []).filter(
          (k) => k !== "SMTP_PASSWORD" && !existingDbKeys.has(k) && !dirtyKeys.includes(k)
        )
      : [];
    const keysToPersist = [...dirtyKeys, ...missingEmailDefaults].filter(
      (k) => !(k === "SMTP_PASSWORD" && (configsState[k] ?? "").trim() === "********")
    );

    if (keysToPersist.length === 0) {
      setIsConfirmSaveOpen(false);
      return;
    }

    const validationError = validatePendingEmailConfigs(keysToPersist);
    if (validationError !== null) {
      setIsConfirmSaveOpen(false);
      setToast({ message: validationError, type: "error" });
      return;
    }

    setIsSaving(true);
    setSaveSuccess(false);

    let hasError = false;
    let lastErrorMsg = "";

    const results = await Promise.all(
      keysToPersist.map(async (key) => {
        const valueToSave = configsState[key] ?? DEFAULT_CONFIG_VALUES[key];
        const categoryForKey = KEY_TO_CATEGORY[key] ?? "General";
        if (valueToSave === undefined) {
          return null;
        }
        const existingItem = configs.find((c) => c.key === key);
        const [, err] = await safeAsync(
          updateSystemConfig({
            key,
            value: valueToSave,
            category: categoryForKey,
            description:
              CONFIG_DESCRIPTIONS[key] ??
              existingItem?.description ??
              `Global ${categoryForKey} configuration`,
          })
        );
        return err;
      })
    );

    for (const err of results) {
      if (err) {
        hasError = true;
        lastErrorMsg = getErrorMessage(err, "Failed to update configuration setting.");
      }
    }

    await mutate();
    setIsSaving(false);
    setIsConfirmSaveOpen(false);

    if (hasError) {
      setToast({ message: lastErrorMsg, type: "error" });
      return;
    }

    setSavedConfigsState({ ...configsState });
    setToast({
      message: `Confirmed: ${keysToPersist.length} system configuration setting(s) saved successfully.`,
      type: "success",
    });
    setSaveSuccess(true);
    setTimeout(() => setSaveSuccess(false), 3500);

    if (afterSaveNavigation) {
      setPendingNavigation(null);
      router.push(afterSaveNavigation.href);
    }
  };

  const handleSkipAndLeave = () => {
    const target = pendingNavigation;
    setConfigsState({ ...savedConfigsState });
    setPendingNavigation(null);
    if (!target) return;
    router.push(target.href);
  };

  const isGlobalMaint = configsState["MAINTENANCE_MODE"] === "true";
  const isClientMaint = isGlobalMaint || configsState["CLIENT_MAINTENANCE_MODE"] === "true";
  const isInternalMaint = isGlobalMaint || configsState["INTERNAL_MAINTENANCE_MODE"] === "true";
  const isEmailEnabled = (configsState["EMAIL_ENABLED"] ?? "true") === "true";
  const isSmtpSslEnabled = (configsState["SMTP_USE_SSL"] ?? "true") === "true";

  const handleSendTestEmail = async () => {
    const trimmedRecipient = testRecipientEmail.trim();
    if (trimmedRecipient.length === 0 || !trimmedRecipient.includes("@")) {
      setToast({ message: "Enter a valid recipient email address.", type: "error" });
      return;
    }

    setIsSendingTestEmail(true);
    setTestEmailResult(null);

    const parsedPort = Number.parseInt((configsState["SMTP_PORT"] ?? "587").trim(), 10);
    if (parsedPort === 465 && isSmtpSslEnabled) {
      setToast({
        message: "Port 465 (Implicit SSL) is not supported. Use Port 587 with STARTTLS.",
        type: "error",
      });
      return;
    }

    const rawPasswordInput = configsState["SMTP_PASSWORD"] ?? "";
    const passwordOverride =
      rawPasswordInput.length > 0 && rawPasswordInput.trim() !== "********"
        ? rawPasswordInput
        : undefined;

    const [res, err] = await safeAsync(
      sendTestEmail({
        recipientEmail: trimmedRecipient,
        emailEnabled: isEmailEnabled,
        smtpServer: (configsState["SMTP_SERVER"] ?? "").trim() || undefined,
        smtpPort: Number.isFinite(parsedPort) && parsedPort > 0 ? parsedPort : 587,
        useSsl: isSmtpSslEnabled,
        smtpUsername: (configsState["SMTP_USERNAME"] ?? "").trim() || undefined,
        smtpPassword: passwordOverride,
        fromEmail: (configsState["SMTP_FROM_EMAIL"] ?? "").trim() || undefined,
        fromName: (configsState["SMTP_FROM_NAME"] ?? "").trim() || undefined,
      })
    );

    setIsSendingTestEmail(false);

    if (err !== null || res === null) {
      const errMsg = getErrorMessage(err, "Failed to send test email.");
      setTestEmailResult({
        succeeded: false,
        simulated: false,
        message: errMsg,
        errorDetail: null,
        resolvedHost: (configsState["SMTP_SERVER"] ?? "").trim() || null,
        resolvedPort: Number.isFinite(parsedPort) ? parsedPort : 587,
        useSsl: isSmtpSslEnabled,
        fromAddress: (configsState["SMTP_FROM_EMAIL"] ?? "").trim() || null,
        hasCredentials: Boolean((configsState["SMTP_USERNAME"] ?? "").trim()),
        durationMs: 0,
      });
      setToast({ message: errMsg, type: "error" });
      return;
    }

    setTestEmailResult(res);
    if (res.succeeded && !res.simulated) {
      setToast({ message: `Test email sent to ${trimmedRecipient}.`, type: "success" });
    } else {
      setToast({ message: res.message, type: "error" });
    }
  };

  const renewalMilestonesCount = (configsState["Renewal:DaysBeforeExpiration"] ?? "60,30,15,1,0")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean).length;
  const renewalValidityYears = configsState["Renewal:DefaultValidityYears"] || "1";

  // Build human-readable confirmation summary of modified fields
  const confirmationSummaryDescription = useMemo(() => {
    if (dirtyKeys.length === 0) {
      return "Are you sure you want to save these system configuration settings?";
    }
    const previewLines = dirtyKeys.slice(0, 5).map((key) => {
      const label = CONFIG_LABELS[key] ?? key;
      const oldVal = key === "SMTP_PASSWORD" ? "••••••" : (savedConfigsState[key] || "(empty)");
      const newVal = key === "SMTP_PASSWORD" ? "••••••" : (configsState[key] || "(empty)");
      return `${label}: "${oldVal}" → "${newVal}"`;
    });
    const moreSuffix = dirtyKeys.length > 5 ? ` (+${dirtyKeys.length - 5} more)` : "";
    return `Please confirm applying ${dirtyKeys.length} configuration change(s): ${previewLines.join(" | ")}${moreSuffix}. These updates will take effect immediately across the NTC EDGE portals.`;
  }, [dirtyKeys, savedConfigsState, configsState]);

  const renderModifiedBadge = (key: string) => {
    if (!isKeyDirty(key)) return null;
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30">
        <span className="h-1.5 w-1.5 rounded-full bg-amber-500 animate-pulse" />
        Unsaved Change
      </span>
    );
  };

  return (
    <div className="w-full pb-28 space-y-6 transition-colors duration-200">
      {/* ── 1. Page Header ─────────────────────────────────────────────────── */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 sm:gap-5 bg-gradient-to-br from-white via-white to-indigo-50/40 dark:from-slate-900 dark:via-slate-900 dark:to-indigo-950/30 p-4 sm:p-6 md:p-7 rounded-2xl border border-slate-200/90 dark:border-slate-800 backdrop-blur-md shadow-sm">
        <div className="flex items-start sm:items-center gap-4">
          <div className="p-3.5 bg-gradient-to-br from-indigo-600 to-indigo-500 text-white rounded-2xl shadow-lg shadow-indigo-600/25 shrink-0">
            <Sliders className="h-7 w-7" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
                System Configuration Center
              </h1>
              {hasUnsavedChanges ? (
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30">
                  <span className="h-2 w-2 rounded-full bg-amber-500 animate-pulse" />
                  {dirtyKeys.length} Unsaved {dirtyKeys.length === 1 ? "Change" : "Changes"}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
                  <span className="h-2 w-2 rounded-full bg-emerald-500" />
                  All Changes Saved
                </span>
              )}
            </div>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
              Manage global portal settings and configurations.
            </p>
          </div>
        </div>

        {/* Save Changes & Discard Buttons — Only visible when changes are made */}
        {hasUnsavedChanges && (
          <div className="flex flex-wrap items-center gap-2 sm:gap-3 self-end lg:self-center">
            <button
              type="button"
              onClick={handleDiscardAllChanges}
              disabled={isSaving}
              className="flex items-center gap-2 px-4 py-2.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 rounded-xl text-sm font-semibold transition-all disabled:opacity-50"
            >
              <RotateCcw className="h-4 w-4" />
              <span>Discard</span>
            </button>
            <button
              type="button"
              onClick={() => setIsConfirmSaveOpen(true)}
              disabled={isSaving}
              className="flex items-center justify-center gap-2 px-6 py-2.5 bg-gradient-to-r from-indigo-600 to-indigo-500 hover:from-indigo-500 hover:to-indigo-600 text-white rounded-xl text-sm font-bold transition-all shadow-lg shadow-indigo-600/25 disabled:opacity-50"
            >
              <Save className="h-4 w-4" />
              <span>{isSaving ? "Saving..." : `Save Changes (${dirtyKeys.length})`}</span>
            </button>
          </div>
        )}
      </div>

      {/* ── 2. Live System Health & Status Strip ───────────────────────────── */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {/* Card 1: Client Portal Status */}
        <div
          onClick={() => jumpToGroup("Maintenance")}
          className={`cursor-pointer p-4 rounded-2xl border transition-all duration-200 flex items-center justify-between ${
            isClientMaint
              ? "bg-rose-500/10 border-rose-500/30 hover:border-rose-500/50"
              : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-emerald-500/40"
          }`}
        >
          <div className="space-y-1">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Client Applicant Portal
            </p>
            <div className="flex items-center gap-2">
              <span
                className={`h-2.5 w-2.5 rounded-full ${
                  isClientMaint
                    ? "bg-rose-500 shadow-[0_0_8px_rgba(244,63,94,0.8)] animate-pulse"
                    : "bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.8)]"
                }`}
              />
              <p
                className={`text-sm font-bold ${
                  isClientMaint ? "text-rose-600 dark:text-rose-400" : "text-emerald-600 dark:text-emerald-400"
                }`}
              >
                {isClientMaint ? "Locked (Maintenance)" : "Enabled & Operational"}
              </p>
            </div>
          </div>
          <div
            className={`p-2.5 rounded-xl ${
              isClientMaint
                ? "bg-rose-500/20 text-rose-600 dark:text-rose-400"
                : "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
            }`}
          >
            {isClientMaint ? <Lock className="h-5 w-5" /> : <Unlock className="h-5 w-5" />}
          </div>
        </div>

        {/* Card 2: Internal Officer Portal Status */}
        <div
          onClick={() => jumpToGroup("Maintenance")}
          className={`cursor-pointer p-4 rounded-2xl border transition-all duration-200 flex items-center justify-between ${
            isInternalMaint
              ? "bg-rose-500/10 border-rose-500/30 hover:border-rose-500/50"
              : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-emerald-500/40"
          }`}
        >
          <div className="space-y-1">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Internal Officer Portal
            </p>
            <div className="flex items-center gap-2">
              <span
                className={`h-2.5 w-2.5 rounded-full ${
                  isInternalMaint
                    ? "bg-rose-500 shadow-[0_0_8px_rgba(244,63,94,0.8)] animate-pulse"
                    : "bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.8)]"
                }`}
              />
              <p
                className={`text-sm font-bold ${
                  isInternalMaint ? "text-rose-600 dark:text-rose-400" : "text-emerald-600 dark:text-emerald-400"
                }`}
              >
                {isInternalMaint ? "Locked (Maintenance)" : "Enabled & Operational"}
              </p>
            </div>
          </div>
          <div
            className={`p-2.5 rounded-xl ${
              isInternalMaint
                ? "bg-rose-500/20 text-rose-600 dark:text-rose-400"
                : "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
            }`}
          >
            {isInternalMaint ? <Lock className="h-5 w-5" /> : <Unlock className="h-5 w-5" />}
          </div>
        </div>

        {/* Card 3: Outbound Email / SMTP Status */}
        <div
          onClick={() => jumpToGroup("Email")}
          className={`cursor-pointer p-4 rounded-2xl border transition-all duration-200 flex items-center justify-between ${
            !isEmailEnabled
              ? "bg-amber-500/10 border-amber-500/30 hover:border-amber-500/50"
              : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-emerald-500/40"
          }`}
        >
          <div className="space-y-1">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Outbound Email Gateway
            </p>
            <div className="flex items-center gap-2">
              <span
                className={`h-2.5 w-2.5 rounded-full ${
                  isEmailEnabled
                    ? "bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.8)]"
                    : "bg-amber-500 shadow-[0_0_8px_rgba(245,158,11,0.8)]"
                }`}
              />
              <p
                className={`text-sm font-bold ${
                  isEmailEnabled ? "text-emerald-600 dark:text-emerald-400" : "text-amber-600 dark:text-amber-400"
                }`}
              >
                {isEmailEnabled
                  ? `Enabled (${configsState["SMTP_SERVER"] || "smtp.ntc.gov.ph"})`
                  : "Disabled (Paused)"}
              </p>
            </div>
          </div>
          <div
            className={`p-2.5 rounded-xl ${
              isEmailEnabled
                ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                : "bg-amber-500/20 text-amber-600 dark:text-amber-400"
            }`}
          >
            <Mail className="h-5 w-5" />
          </div>
        </div>

        {/* Card 4: Security & Upload Policy Summary */}
        <div
          onClick={() => jumpToGroup("Security")}
          className="cursor-pointer p-4 rounded-2xl border bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-indigo-500/40 transition-all duration-200 flex items-center justify-between"
        >
          <div className="space-y-1">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Session &amp; Upload Limits
            </p>
            <p className="text-sm font-bold text-slate-900 dark:text-white">
              {configsState["SESSION_TIMEOUT_MINS"] || "30"}m Timeout • {configsState["MAX_UPLOAD_SIZE_MB"] || "25"} MB Max
            </p>
          </div>
          <div className="p-2.5 rounded-xl bg-indigo-500/10 text-indigo-600 dark:text-indigo-400">
            <Shield className="h-5 w-5" />
          </div>
        </div>
      </div>

      {saveSuccess && (
        <div className="p-4 bg-emerald-500/10 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 rounded-xl flex items-center gap-3 text-sm font-medium shadow-sm">
          <CheckCircle className="h-5 w-5 text-emerald-500 shrink-0" />
          <span>System configuration settings have been confirmed and applied across all portals.</span>
        </div>
      )}

      {/* ── 3. Search Bar & Expand/Collapse Controls ───────────────────────── */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative w-full sm:max-w-sm">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="text"
            placeholder="Filter configuration settings..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full pl-9 pr-8 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-800 rounded-xl text-sm text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:border-indigo-500 transition-colors"
          />
          {searchTerm.length > 0 && (
            <button
              type="button"
              onClick={() => setSearchTerm("")}
              className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600"
              aria-label="Clear filter"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-2 self-end sm:self-center">
          <button
            type="button"
            onClick={expandAllGroups}
            disabled={allVisibleExpanded || visibleGroupIds.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-45 disabled:cursor-not-allowed transition-colors"
          >
            <ChevronDown className="h-3.5 w-3.5" />
            <span>Expand All</span>
          </button>
          <button
            type="button"
            onClick={collapseAllGroups}
            disabled={!anyVisibleExpanded}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-45 disabled:cursor-not-allowed transition-colors"
          >
            <ChevronUp className="h-3.5 w-3.5" />
            <span>Collapse All</span>
          </button>
        </div>
      </div>

      {/* ── 4. Settings Form Content ───────────────────────────────────────── */}
      {!!error && isForbiddenError(error) && <PageForbiddenState />}
      {!!error && !isForbiddenError(error) && (
        <div className="p-12 text-center bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xl">
          <p className="text-rose-500 font-medium text-base">Failed to load system configuration</p>
          <button
            type="button"
            onClick={() => mutate()}
            className="mt-4 px-4 py-2 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 rounded-xl text-sm hover:bg-slate-200 dark:hover:bg-slate-700 font-medium"
          >
            Retry
          </button>
        </div>
      )}

      {!error && (
        <div className="space-y-3">
          {visibleGroupIds.length === 0 && (
            <div className="p-10 text-center bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl">
              <p className="text-sm font-medium text-slate-600 dark:text-slate-400">
                No configuration groups match &ldquo;{searchTerm}&rdquo;.
              </p>
              <button
                type="button"
                onClick={() => setSearchTerm("")}
                className="mt-3 px-4 py-1.5 rounded-xl text-xs font-semibold bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 transition-colors"
              >
                Clear Filter
              </button>
            </div>
          )}

          {/* ── GROUP 1: GENERAL SETTINGS ───────────────────────────────────── */}
          {visibleGroupIds.includes("General") && (
            <CollapsibleConfigGroup
              id="General"
              title="General Settings"
              icon={Settings}
              summaryLabel={configsState["SYSTEM_NAME"] || "NTC EDGE Portal"}
              dirtyCount={dirtyCountByCategory.General}
              isExpanded={isGroupExpanded("General")}
              onToggle={() => toggleGroup("General")}
            >
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                <div
                  className={`p-5 rounded-2xl border transition-all ${
                    isKeyDirty("SYSTEM_NAME")
                      ? "bg-amber-50/40 dark:bg-amber-950/20 border-amber-400/60"
                      : "bg-slate-50/70 dark:bg-slate-950/60 border-slate-200 dark:border-slate-800"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                      System Title / Portal Name
                    </label>
                    {renderModifiedBadge("SYSTEM_NAME")}
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mb-3">
                    {CONFIG_DESCRIPTIONS["SYSTEM_NAME"]}
                  </p>
                  <input
                    type="text"
                    value={configsState["SYSTEM_NAME"] ?? "NTC EDGE Portal"}
                    onChange={(e) => handleChange("SYSTEM_NAME", e.target.value)}
                    className="w-full px-4 py-2.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-800 rounded-xl text-sm text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500"
                  />
                </div>

                <div
                  className={`p-5 rounded-2xl border transition-all ${
                    isKeyDirty("SUPPORT_EMAIL")
                      ? "bg-amber-50/40 dark:bg-amber-950/20 border-amber-400/60"
                      : "bg-slate-50/70 dark:bg-slate-950/60 border-slate-200 dark:border-slate-800"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                      Support Email Address
                    </label>
                    {renderModifiedBadge("SUPPORT_EMAIL")}
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mb-3">
                    {CONFIG_DESCRIPTIONS["SUPPORT_EMAIL"]}
                  </p>
                  <input
                    type="email"
                    value={configsState["SUPPORT_EMAIL"] ?? "support@ntc.gov.ph"}
                    onChange={(e) => handleChange("SUPPORT_EMAIL", e.target.value)}
                    className="w-full px-4 py-2.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-800 rounded-xl text-sm text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500"
                  />
                </div>
              </div>
            </CollapsibleConfigGroup>
          )}

          {/* ── GROUP 2: REPORT & DOCUMENT BRANDING ────────────────────────── */}
          {visibleGroupIds.includes("ReportBranding") && (
            <CollapsibleConfigGroup
              id="ReportBranding"
              title="Report & Document Branding"
              icon={ImageIcon}
              summaryLabel="2 Seals"
              dirtyCount={dirtyCountByCategory.ReportBranding}
              isExpanded={isGroupExpanded("ReportBranding")}
              onToggle={() => toggleGroup("ReportBranding")}
            >
              <ReportLogoBrandingSection
                applyToEmails={(configsState["REPORT_LOGO_APPLY_TO_EMAILS"] ?? "true") === "true"}
                isApplyToEmailsDirty={isKeyDirty("REPORT_LOGO_APPLY_TO_EMAILS")}
                onToggleApplyToEmails={(next) =>
                  handleChange("REPORT_LOGO_APPLY_TO_EMAILS", next ? "true" : "false")
                }
                onNotify={(nextToast) => setToast(nextToast)}
                onLogoMutated={() => {
                  void mutate();
                }}
              />
            </CollapsibleConfigGroup>
          )}

          {/* ── GROUP 3: LICENSE & RENEWAL ─────────────────────────────────── */}
          {visibleGroupIds.includes("Renewal") && (
            <CollapsibleConfigGroup
              id="Renewal"
              title="License & Renewal"
              icon={RefreshCw}
              summaryLabel={`${renewalValidityYears} yr • ${renewalMilestonesCount} reminders`}
              dirtyCount={dirtyCountByCategory.Renewal}
              isExpanded={isGroupExpanded("Renewal")}
              onToggle={() => toggleGroup("Renewal")}
            >
              <div className="space-y-4">
                <div
                  className={`p-5 rounded-2xl border space-y-3 transition-all ${
                    isKeyDirty("Renewal:DaysBeforeExpiration")
                      ? "bg-amber-50/40 dark:bg-amber-950/20 border-amber-400/60"
                      : "bg-indigo-50/40 dark:bg-slate-950 border-indigo-100 dark:border-slate-800"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                      Notification Milestones (Days Before Expiration)
                    </label>
                    {renderModifiedBadge("Renewal:DaysBeforeExpiration")}
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Comma-separated days before expiration to send renewal reminders and enable renewal.
                  </p>
                  <div className="flex flex-wrap gap-2 pt-1 pb-1">
                    {(configsState["Renewal:DaysBeforeExpiration"] ?? "60,30,15,1,0")
                      .split(",")
                      .map((s) => s.trim())
                      .filter(Boolean)
                      .map((d) => (
                        <span
                          key={d}
                          className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-bold bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/25"
                        >
                          <Clock className="h-3 w-3" />
                          {d === "0" ? "On Day of Expiry" : `${d} Days Prior`}
                        </span>
                      ))}
                  </div>
                  <input
                    type="text"
                    value={configsState["Renewal:DaysBeforeExpiration"] ?? "60,30,15,1,0"}
                    onChange={(e) => handleChange("Renewal:DaysBeforeExpiration", e.target.value)}
                    placeholder="e.g. 60,30,15,1,0"
                    className="w-full px-4 py-2.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-800 rounded-xl text-sm text-slate-900 dark:text-white font-mono focus:outline-none focus:border-indigo-500"
                  />
                </div>

                <div
                  className={`p-5 rounded-2xl border space-y-3 transition-all ${
                    isKeyDirty("Renewal:DefaultValidityYears")
                      ? "bg-amber-50/40 dark:bg-amber-950/20 border-amber-400/60"
                      : "bg-indigo-50/40 dark:bg-slate-950 border-indigo-100 dark:border-slate-800"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                      Default Renewal Validity Duration (Years)
                    </label>
                    {renderModifiedBadge("Renewal:DefaultValidityYears")}
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Default years added to the previous expiration date on renewal.
                  </p>
                  <input
                    type="number"
                    min="1"
                    max="5"
                    value={configsState["Renewal:DefaultValidityYears"] ?? "1"}
                    onChange={(e) => handleChange("Renewal:DefaultValidityYears", e.target.value)}
                    className="w-full px-4 py-2.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-800 rounded-xl text-sm text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500"
                  />
                </div>
              </div>
            </CollapsibleConfigGroup>
          )}

          {/* ── GROUP 4: SECURITY & POLICIES ───────────────────────────────── */}
          {visibleGroupIds.includes("Security") && (
            <CollapsibleConfigGroup
              id="Security"
              title="Security & Policies"
              icon={Shield}
              summaryLabel={`${configsState["SESSION_TIMEOUT_MINS"] || "30"}m • ${configsState["MAX_FAILED_LOGINS"] || "5"} attempts`}
              dirtyCount={dirtyCountByCategory.Security}
              isExpanded={isGroupExpanded("Security")}
              onToggle={() => toggleGroup("Security")}
            >
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                <div
                  className={`p-5 rounded-2xl border transition-all ${
                    isKeyDirty("SESSION_TIMEOUT_MINS")
                      ? "bg-amber-50/40 dark:bg-amber-950/20 border-amber-400/60"
                      : "bg-slate-50/70 dark:bg-slate-950/60 border-slate-200 dark:border-slate-800"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                      Idle Session Timeout (Minutes)
                    </label>
                    {renderModifiedBadge("SESSION_TIMEOUT_MINS")}
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mb-3">
                    {CONFIG_DESCRIPTIONS["SESSION_TIMEOUT_MINS"]}
                  </p>
                  <input
                    type="number"
                    min="1"
                    value={configsState["SESSION_TIMEOUT_MINS"] ?? "30"}
                    onChange={(e) => handleChange("SESSION_TIMEOUT_MINS", e.target.value)}
                    className="w-full px-4 py-2.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-800 rounded-xl text-sm text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500"
                  />
                </div>

                <div
                  className={`p-5 rounded-2xl border transition-all ${
                    isKeyDirty("MAX_FAILED_LOGINS")
                      ? "bg-amber-50/40 dark:bg-amber-950/20 border-amber-400/60"
                      : "bg-slate-50/70 dark:bg-slate-950/60 border-slate-200 dark:border-slate-800"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                      Max Failed Login Lockout Threshold
                    </label>
                    {renderModifiedBadge("MAX_FAILED_LOGINS")}
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mb-3">
                    {CONFIG_DESCRIPTIONS["MAX_FAILED_LOGINS"]}
                  </p>
                  <input
                    type="number"
                    min="1"
                    value={configsState["MAX_FAILED_LOGINS"] ?? "5"}
                    onChange={(e) => handleChange("MAX_FAILED_LOGINS", e.target.value)}
                    className="w-full px-4 py-2.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-800 rounded-xl text-sm text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500"
                  />
                </div>
              </div>
            </CollapsibleConfigGroup>
          )}

          {/* ── GROUP 5: EMAIL / SMTP ──────────────────────────────────────── */}
          {visibleGroupIds.includes("Email") && (
            <CollapsibleConfigGroup
              id="Email"
              title="Email / SMTP"
              icon={Mail}
              summaryLabel={isEmailEnabled ? "Enabled" : "Disabled"}
              summaryTone={isEmailEnabled ? "success" : "warning"}
              dirtyCount={dirtyCountByCategory.Email}
              isExpanded={isGroupExpanded("Email")}
              onToggle={() => toggleGroup("Email")}
            >
              <div className="space-y-6 w-full">
                {/* Master Email Delivery Slider Card */}
                <div
                  className={`p-5 rounded-2xl border transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
                    isKeyDirty("EMAIL_ENABLED")
                      ? "bg-amber-50/40 dark:bg-amber-950/20 border-amber-400/60"
                      : isEmailEnabled
                      ? "bg-emerald-500/5 border-emerald-500/25"
                      : "bg-amber-500/10 border-amber-500/30"
                  }`}
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Mail
                        className={`h-5 w-5 ${
                          isEmailEnabled ? "text-emerald-600 dark:text-emerald-400" : "text-amber-600 dark:text-amber-400"
                        }`}
                      />
                      <h2 className="text-base font-bold text-slate-900 dark:text-white">
                        Outbound Email Notification Delivery
                      </h2>
                      {renderModifiedBadge("EMAIL_ENABLED")}
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-400">
                      Master switch for automated SMTP emails across portals.
                    </p>
                  </div>

                  <ConfigSliderSwitch
                    enabled={isEmailEnabled}
                    variant="feature"
                    enabledLabel="ENABLED"
                    disabledLabel="DISABLED"
                    onChange={(next) => handleChange("EMAIL_ENABLED", next ? "true" : "false")}
                  />
                </div>

                {/* SMTP Connection Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {[
                    {
                      key: "SMTP_SERVER",
                      label: "SMTP Server Host",
                      placeholder: "e.g. smtp.ntc.gov.ph or smtp.gmail.com",
                      type: "text",
                    },
                    {
                      key: "SMTP_PORT",
                      label: "SMTP Port",
                      placeholder: "587",
                      type: "text",
                    },
                    {
                      key: "SMTP_USERNAME",
                      label: "SMTP Username / Account Email",
                      placeholder: "e.g. notifications@ntc.gov.ph",
                      type: "text",
                    },
                    {
                      key: "SMTP_PASSWORD",
                      label: "SMTP Password / App Password",
                      placeholder: "Leave blank to keep saved password, or enter a new password",
                      type: "password",
                    },
                    {
                      key: "SMTP_FROM_EMAIL",
                      label: "Sender From Email Address",
                      placeholder: "no-reply@ntc.gov.ph",
                      type: "email",
                    },
                    {
                      key: "SMTP_FROM_NAME",
                      label: "Sender Display Name",
                      placeholder: "NTC EDGE Portal",
                      type: "text",
                    },
                    {
                      key: "CLIENT_PORTAL_BASE_URL",
                      label: "Client Portal Base URL (Email Action Links)",
                      placeholder: "https://client.edge.ntc.gov.ph",
                      type: "text",
                    },
                    {
                      key: "INTERNAL_PORTAL_BASE_URL",
                      label: "Internal Officer Portal Base URL",
                      placeholder: "https://internal.edge.ntc.gov.ph",
                      type: "text",
                    },
                  ].map((field) => (
                    <div
                      key={field.key}
                      className={`p-4 rounded-xl border transition-all ${
                        isKeyDirty(field.key)
                          ? "bg-amber-50/40 dark:bg-amber-950/20 border-amber-400/60"
                          : "bg-slate-50/70 dark:bg-slate-950/60 border-slate-200 dark:border-slate-800"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                          {field.label}
                        </label>
                        {renderModifiedBadge(field.key)}
                      </div>
                      <input
                        type={field.type}
                        placeholder={field.placeholder}
                        value={configsState[field.key] ?? DEFAULT_CONFIG_VALUES[field.key] ?? ""}
                        onChange={(e) => handleChange(field.key, e.target.value)}
                        className="w-full px-3.5 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-800 rounded-xl text-sm text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500"
                      />
                    </div>
                  ))}
                </div>

                {/* SSL / STARTTLS Slider Switch Card */}
                <div
                  className={`flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-5 rounded-2xl border transition-all ${
                    isKeyDirty("SMTP_USE_SSL")
                      ? "bg-amber-50/40 dark:bg-amber-950/20 border-amber-400/60"
                      : "bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800"
                  }`}
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <Server className="h-4 w-4 text-indigo-500" />
                      <p className="text-sm font-bold text-slate-900 dark:text-white">
                        Use SSL / STARTTLS Transport Encryption
                      </p>
                      {renderModifiedBadge("SMTP_USE_SSL")}
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Encrypts outbound SMTP traffic using STARTTLS (recommended: Port 587; Port 465 implicit SSL is unsupported).
                    </p>
                  </div>

                  <ConfigSliderSwitch
                    enabled={isSmtpSslEnabled}
                    variant="feature"
                    enabledLabel="ENABLED"
                    disabledLabel="DISABLED"
                    onChange={(next) => handleChange("SMTP_USE_SSL", next ? "true" : "false")}
                  />
                </div>

                {/* Test Email Delivery Card */}
                <div className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-bold text-slate-900 dark:text-white">
                        Test Email Delivery
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {dirtyCountByCategory.Email > 0
                          ? "Tests your current form settings before saving."
                          : "Sends a live test email using the active SMTP settings."}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                    <input
                      type="email"
                      placeholder="Recipient email address"
                      value={testRecipientEmail}
                      onChange={(e) => setTestRecipientEmail(e.target.value)}
                      className="flex-1 px-3.5 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-800 rounded-xl text-sm text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500"
                    />
                    <Button
                      type="button"
                      onClick={() => void handleSendTestEmail()}
                      loading={isSendingTestEmail}
                      loadingText="Sending..."
                      className="bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl px-4 h-10 shrink-0"
                    >
                      <Send className="h-4 w-4 mr-2" />
                      Send Test Email
                    </Button>
                  </div>

                  {testEmailResult !== null && (
                    <div
                      className={`p-3.5 rounded-xl border text-xs space-y-1 ${
                        testEmailResult.succeeded && !testEmailResult.simulated
                          ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-800 dark:text-emerald-300"
                          : "bg-rose-500/10 border-rose-500/30 text-rose-800 dark:text-rose-300"
                      }`}
                    >
                      <div className="flex items-center gap-2 font-semibold">
                        {testEmailResult.succeeded && !testEmailResult.simulated ? (
                          <CheckCircle className="h-4 w-4 shrink-0" />
                        ) : (
                          <AlertTriangle className="h-4 w-4 shrink-0" />
                        )}
                        <span>{testEmailResult.message}</span>
                      </div>
                      {testEmailResult.errorDetail !== null && testEmailResult.errorDetail.length > 0 && (
                        <p className="opacity-90 break-words">{testEmailResult.errorDetail}</p>
                      )}
                      {testEmailResult.resolvedHost !== null && testEmailResult.resolvedHost.length > 0 && (
                        <p className="opacity-75 font-mono text-[11px]">
                          {testEmailResult.resolvedHost}:{testEmailResult.resolvedPort} ·{" "}
                          {testEmailResult.useSsl ? "TLS" : "Plain"} · From{" "}
                          {testEmailResult.fromAddress ?? "n/a"} · {testEmailResult.durationMs}ms
                        </p>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </CollapsibleConfigGroup>
          )}

          {/* ── GROUP 6: FILE UPLOAD LIMITS ────────────────────────────────── */}
          {visibleGroupIds.includes("Upload") && (
            <CollapsibleConfigGroup
              id="Upload"
              title="File Upload Limits"
              icon={UploadCloud}
              summaryLabel={`${configsState["MAX_UPLOAD_SIZE_MB"] || "25"} MB max`}
              dirtyCount={dirtyCountByCategory.Upload}
              isExpanded={isGroupExpanded("Upload")}
              onToggle={() => toggleGroup("Upload")}
            >
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                <div
                  className={`p-5 rounded-2xl border transition-all ${
                    isKeyDirty("MAX_UPLOAD_SIZE_MB")
                      ? "bg-amber-50/40 dark:bg-amber-950/20 border-amber-400/60"
                      : "bg-slate-50/70 dark:bg-slate-950/60 border-slate-200 dark:border-slate-800"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                      Maximum Upload File Size (MB)
                    </label>
                    {renderModifiedBadge("MAX_UPLOAD_SIZE_MB")}
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mb-3">
                    {CONFIG_DESCRIPTIONS["MAX_UPLOAD_SIZE_MB"]}
                  </p>
                  <input
                    type="number"
                    min="1"
                    max="100"
                    value={configsState["MAX_UPLOAD_SIZE_MB"] ?? "25"}
                    onChange={(e) => handleChange("MAX_UPLOAD_SIZE_MB", e.target.value)}
                    className="w-full px-4 py-2.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-800 rounded-xl text-sm text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500"
                  />
                </div>

                <div
                  className={`p-5 rounded-2xl border transition-all ${
                    isKeyDirty("ALLOWED_FILE_TYPES")
                      ? "bg-amber-50/40 dark:bg-amber-950/20 border-amber-400/60"
                      : "bg-slate-50/70 dark:bg-slate-950/60 border-slate-200 dark:border-slate-800"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                      Allowed Attachment Extensions
                    </label>
                    {renderModifiedBadge("ALLOWED_FILE_TYPES")}
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mb-2">
                    {CONFIG_DESCRIPTIONS["ALLOWED_FILE_TYPES"]}
                  </p>
                  <div className="flex flex-wrap gap-1.5 mb-3">
                    {(configsState["ALLOWED_FILE_TYPES"] ?? ".pdf,.jpg,.jpeg,.png,.zip")
                      .split(",")
                      .map((ext) => ext.trim())
                      .filter(Boolean)
                      .map((ext) => (
                        <span
                          key={ext}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-mono font-bold bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 border border-indigo-500/20"
                        >
                          <FileCheck className="h-3 w-3" />
                          {ext}
                        </span>
                      ))}
                  </div>
                  <input
                    type="text"
                    value={configsState["ALLOWED_FILE_TYPES"] ?? ".pdf,.jpg,.jpeg,.png,.zip"}
                    onChange={(e) => handleChange("ALLOWED_FILE_TYPES", e.target.value)}
                    className="w-full px-4 py-2.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-800 rounded-xl text-sm text-slate-900 dark:text-white font-mono focus:outline-none focus:border-indigo-500"
                  />
                </div>
              </div>
            </CollapsibleConfigGroup>
          )}

          {/* ── GROUP 7: MAINTENANCE MODE ──────────────────────────────────── */}
          {visibleGroupIds.includes("Maintenance") && (
            <CollapsibleConfigGroup
              id="Maintenance"
              title="Maintenance Mode"
              icon={Power}
              summaryLabel={isClientMaint || isInternalMaint ? "Active" : "Open"}
              summaryTone={isClientMaint || isInternalMaint ? "danger" : "success"}
              dirtyCount={dirtyCountByCategory.Maintenance}
              isExpanded={isGroupExpanded("Maintenance")}
              onToggle={() => toggleGroup("Maintenance")}
            >
              <div className="space-y-4 w-full">
                {/* 1. Global Master Maintenance Switch */}
                <div
                  className={`p-5 rounded-2xl border transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
                    isKeyDirty("MAINTENANCE_MODE")
                      ? "bg-amber-50/50 dark:bg-amber-950/25 border-amber-400/70"
                      : isGlobalMaint
                      ? "bg-rose-500/10 border-rose-500/35"
                      : "bg-emerald-500/5 border-emerald-500/25"
                  }`}
                >
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-bold text-slate-900 dark:text-white">
                        Global Maintenance Mode (Client &amp; Internal Portals)
                      </p>
                      <span className="px-2.5 py-0.5 text-[10px] font-extrabold uppercase rounded-full bg-amber-500/20 text-amber-700 dark:text-amber-300 border border-amber-500/30">
                        Master Switch
                      </span>
                      {renderModifiedBadge("MAINTENANCE_MODE")}
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-400">
                      Locks both Client and Internal portals and blocks all user actions.
                    </p>
                  </div>

                  <ConfigSliderSwitch
                    enabled={isGlobalMaint}
                    variant="maintenance"
                    enabledLabel="ENABLED (ALL LOCKED)"
                    disabledLabel="DISABLED (OPEN)"
                    onChange={(next) => handleChange("MAINTENANCE_MODE", next ? "true" : "false")}
                  />
                </div>

                {/* 2. Client Portal Only Maintenance Switch */}
                <div
                  className={`p-5 rounded-2xl border transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
                    isKeyDirty("CLIENT_MAINTENANCE_MODE")
                      ? "bg-amber-50/50 dark:bg-amber-950/25 border-amber-400/70"
                      : isClientMaint
                      ? "bg-rose-500/10 border-rose-500/35"
                      : "bg-slate-50 dark:bg-slate-950/60 border-slate-200 dark:border-slate-800"
                  }`}
                >
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-bold text-slate-900 dark:text-white">
                        Client Portal Maintenance Mode
                      </p>
                      <span className="px-2.5 py-0.5 text-[10px] font-extrabold uppercase rounded-full bg-blue-500/15 text-blue-700 dark:text-blue-300 border border-blue-500/25">
                        Applicants Only
                      </span>
                      {renderModifiedBadge("CLIENT_MAINTENANCE_MODE")}
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-400">
                      Locks only the Client Portal while Internal Officers keep working.
                    </p>
                  </div>

                  <ConfigSliderSwitch
                    enabled={configsState["CLIENT_MAINTENANCE_MODE"] === "true"}
                    lockedByGlobal={isGlobalMaint}
                    variant="maintenance"
                    enabledLabel="ENABLED (CLIENT LOCKED)"
                    disabledLabel="DISABLED (CLIENT OPEN)"
                    onChange={(next) => handleChange("CLIENT_MAINTENANCE_MODE", next ? "true" : "false")}
                  />
                </div>

                {/* 3. Internal Officer Portal Only Maintenance Switch */}
                <div
                  className={`p-5 rounded-2xl border transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
                    isKeyDirty("INTERNAL_MAINTENANCE_MODE")
                      ? "bg-amber-50/50 dark:bg-amber-950/25 border-amber-400/70"
                      : isInternalMaint
                      ? "bg-rose-500/10 border-rose-500/35"
                      : "bg-slate-50 dark:bg-slate-950/60 border-slate-200 dark:border-slate-800"
                  }`}
                >
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-bold text-slate-900 dark:text-white">
                        Internal Officer Portal Maintenance Mode
                      </p>
                      <span className="px-2.5 py-0.5 text-[10px] font-extrabold uppercase rounded-full bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border border-indigo-500/25">
                        Internal Staff Only
                      </span>
                      {renderModifiedBadge("INTERNAL_MAINTENANCE_MODE")}
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-400">
                      Locks only the Internal Portal while keeping the Client Portal open.
                    </p>
                  </div>

                  <ConfigSliderSwitch
                    enabled={configsState["INTERNAL_MAINTENANCE_MODE"] === "true"}
                    lockedByGlobal={isGlobalMaint}
                    variant="maintenance"
                    enabledLabel="ENABLED (INTERNAL LOCKED)"
                    disabledLabel="DISABLED (INTERNAL OPEN)"
                    onChange={(next) => handleChange("INTERNAL_MAINTENANCE_MODE", next ? "true" : "false")}
                  />
                </div>
              </div>
            </CollapsibleConfigGroup>
          )}
        </div>
      )}

      {/* ── 5. Sticky Bottom Unsaved Changes Bar (Only visible when changes exist) ─ */}
      {hasUnsavedChanges && (
        <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-40 w-[calc(100%-2rem)] max-w-3xl bg-slate-900/95 dark:bg-slate-950/95 text-white border border-amber-500/40 rounded-2xl px-5 py-3.5 shadow-2xl backdrop-blur-md flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-xl bg-amber-500/20 text-amber-400 shrink-0">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div>
              <p className="text-sm font-bold text-white">
                You have {dirtyKeys.length} unsaved configuration {dirtyKeys.length === 1 ? "change" : "changes"}
              </p>
              <p className="text-xs text-slate-300">
                Review and save your changes to apply them across the NTC EDGE portals, or discard to revert.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:gap-2.5 self-end sm:self-center shrink-0">
            <button
              type="button"
              onClick={handleDiscardAllChanges}
              disabled={isSaving}
              className="px-3.5 py-2 rounded-xl text-xs font-bold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition-all"
            >
              Discard Changes
            </button>
            <button
              type="button"
              onClick={() => setIsConfirmSaveOpen(true)}
              disabled={isSaving}
              className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-gradient-to-r from-emerald-500 to-emerald-600 hover:from-emerald-400 hover:to-emerald-500 text-white shadow-lg shadow-emerald-600/25 transition-all"
            >
              <Save className="h-3.5 w-3.5" />
              <span>{isSaving ? "Saving..." : "Save Changes"}</span>
            </button>
          </div>
        </div>
      )}

      {/* ── 6. Save Confirmation Modal ─────────────────────────────────────── */}
      <ConfirmActionDialog
        isOpen={isConfirmSaveOpen}
        onClose={() => !isSaving && setIsConfirmSaveOpen(false)}
        onConfirm={() => executeSaveDirtyConfigs()}
        title="Confirm System Configuration Changes"
        description={confirmationSummaryDescription}
        confirmLabel="Confirm & Save Changes"
        cancelLabel="Cancel"
        loading={isSaving}
      />

      {/* ── 7. Unsaved Changes Navigation Guard Modal (Save vs Skip/Discard) ─ */}
      {pendingNavigation !== null && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 dark:bg-slate-950/80 backdrop-blur-sm animate-in fade-in duration-200"
          onClick={() => !isSaving && setPendingNavigation(null)}
        >
          <div
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto shadow-2xl animate-in zoom-in-95 duration-200"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-4 sm:p-6">
              <div className="flex items-start gap-3 sm:gap-4">
                <div className="p-3 rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30 shrink-0">
                  <AlertTriangle className="h-6 w-6" />
                </div>
                <div className="flex-1 min-w-0">
                  <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                    Unsaved Configuration Changes
                  </h3>
                  <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                    You have <strong>{dirtyKeys.length}</strong> unsaved configuration{" "}
                    {dirtyKeys.length === 1 ? "change" : "changes"}. Would you like to save your changes before leaving, or skip and discard them?
                  </p>

                  {/* List of modified settings */}
                  <div className="mt-3 p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 max-h-36 overflow-y-auto space-y-1.5">
                    {dirtyKeys.map((k) => (
                      <div key={k} className="flex flex-wrap items-center justify-between text-xs gap-1 sm:gap-2">
                        <span className="font-semibold text-slate-700 dark:text-slate-300 break-words">
                          {CONFIG_LABELS[k] ?? k}
                        </span>
                        <span className="font-mono text-[11px] text-amber-600 dark:text-amber-400 break-all">
                          {k === "SMTP_PASSWORD"
                            ? "Updated"
                            : `${savedConfigsState[k] || "(empty)"} → ${configsState[k] || "(empty)"}`}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              <div className="mt-6 flex flex-wrap items-center justify-end gap-2.5">
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() => setPendingNavigation(null)}
                  className="px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 rounded-xl transition-colors"
                >
                  Stay on Page
                </button>
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={handleSkipAndLeave}
                  className="px-4 py-2 text-xs font-bold text-rose-700 dark:text-rose-300 bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 rounded-xl transition-colors"
                >
                  Skip &amp; Discard Changes
                </button>
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() => executeSaveDirtyConfigs(pendingNavigation)}
                  className="flex items-center gap-1.5 px-5 py-2 text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-500 rounded-xl shadow-lg shadow-indigo-600/20 transition-all disabled:opacity-50"
                >
                  <Save className="h-3.5 w-3.5" />
                  <span>{isSaving ? "Saving..." : "Save & Continue"}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <ToastNotification toast={toast} onClose={() => setToast(null)} />
    </div>
  );
}
