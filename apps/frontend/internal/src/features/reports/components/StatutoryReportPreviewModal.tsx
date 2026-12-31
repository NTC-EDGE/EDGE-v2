import React, { useState, useMemo, useEffect, useCallback } from 'react';
import {
  StyleSheet,
  View,
  Text,
  Modal,
  ScrollView,
  Pressable,
  Platform,
  Linking,
  useWindowDimensions,
} from 'react-native';
import {
  COLORS,
  EdgeCircleSpinner,
  useTheme,
  Button,
  Icon as Lucide,
  SPACING,
  RADIUS,
  SHADOWS,
  TYPOGRAPHY,
  DatePickerInput,
  toast,
} from '@edge/ui';
import {
  StatutoryReportFormatId,
  StatutoryReportMetadata,
} from '../types/statutoryReports';
import { FieldOfficeFilterOption } from '../hooks/useReportsState';
import {
  ApplicationSummaryDto,
  parseApiError,
  TenantTransactionDto,
  OfficialReceiptDto,
  FeedbackDto,
  UacsAccountDto,
  reportService,
  PrintStatutoryReportParams,
  StaffProcessingReportDto,
  ExpiringAuthorizationsReportDto,
  ExpiryStatusFilterValue,
  RenewalStatusFilterValue,
  SoaReportDto,
  OpReportDto,
  SoaStatusFilterValue,
  FilingIntentFilterValue,
  OpStatusFilterValue,
  PaymentMethodFilterValue,
} from '@edge/api';
import {
  generateStatutoryCsv,
  downloadCsvFile,
  getPaidTransactions,
  resolveEvaluatorName,
  resolveServiceName,
  resolveEntityName,
  resolveApplicationFilingType,
  filterApplicationsForStatutoryReport,
} from '../utils/statutoryReportGenerator';

const EXPIRY_FILTER_OPTIONS: ReadonlyArray<{ id: ExpiryStatusFilterValue; label: string }> = [
  { id: 'all', label: 'All Expired & <=90d' },
  { id: 'expired', label: 'Expired Only' },
  { id: 'expiring-30', label: 'Expiring <= 30d' },
  { id: 'expiring-60', label: 'Expiring <= 60d' },
  { id: 'expiring-90', label: 'Expiring <= 90d' },
  { id: 'custom', label: 'Custom Date Range' },
];

const RENEWAL_FILTER_OPTIONS: ReadonlyArray<{ id: RenewalStatusFilterValue; label: string }> = [
  { id: 'unrenewed', label: 'Unrenewed Only' },
  { id: 'in-progress', label: 'Renewal In Progress' },
  { id: 'renewed', label: 'Already Renewed' },
  { id: 'all', label: 'All' },
];

const SOA_STATUS_OPTIONS: ReadonlyArray<{ id: SoaStatusFilterValue; label: string }> = [
  { id: 'all', label: 'All Statuses' },
  { id: 'Approved', label: 'Approved' },
  { id: 'ForOrderOfPayment', label: 'For OP' },
  { id: 'Pending', label: 'Pending' },
  { id: 'Returned', label: 'Returned' },
];

const FILING_INTENT_OPTIONS: ReadonlyArray<{ id: FilingIntentFilterValue; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'Regular', label: 'Regular' },
  { id: 'AssessmentOnly', label: 'Assessment Only' },
];

const OP_STATUS_OPTIONS: ReadonlyArray<{ id: OpStatusFilterValue; label: string }> = [
  { id: 'all', label: 'All Statuses' },
  { id: 'Paid', label: 'Paid' },
  { id: 'Processing', label: 'Processing' },
  { id: 'Billed', label: 'Billed (Unpaid)' },
  { id: 'Returned', label: 'Returned' },
];

const PAYMENT_METHOD_OPTIONS: ReadonlyArray<{ id: PaymentMethodFilterValue; label: string }> = [
  { id: 'all', label: 'All Methods' },
  { id: 'Cash', label: 'Cash' },
  { id: 'Check', label: 'Check' },
  { id: 'Online', label: 'Online' },
  { id: 'Unpaid', label: 'Unpaid' },
];

export interface StatutoryReportPreviewModalProps {
  visible: boolean;
  report: StatutoryReportMetadata | null;
  tenantName: string;
  tenantId?: string | null;
  period: string;
  startDate?: string;
  endDate?: string;
  onDateRangeChange?: (startDate: string, endDate: string) => void;
  fieldOfficeOptions?: FieldOfficeFilterOption[];
  selectedFieldOffices?: string[];
  isAllFieldOfficesSelected?: boolean;
  hasBackendFieldOfficeSupport?: boolean;
  onToggleFieldOffice?: (officeName: string) => void;
  onSelectAllFieldOffices?: () => void;
  fieldOfficesParam?: string;
  applications: ApplicationSummaryDto[];
  transactions: TenantTransactionDto[];
  officialReceipts?: OfficialReceiptDto[];
  uacsAccounts?: UacsAccountDto[];
  feedback: FeedbackDto[];
  userName?: string | null;
  onClose: () => void;
}

export function StatutoryReportPreviewModal({
  visible,
  report,
  tenantName,
  tenantId,
  period,
  startDate = new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString().slice(0, 10),
  endDate = new Date().toISOString().slice(0, 10),
  onDateRangeChange,
  fieldOfficeOptions = [],
  selectedFieldOffices = [],
  isAllFieldOfficesSelected = true,
  onToggleFieldOffice,
  onSelectAllFieldOffices,
  fieldOfficesParam,
  applications,
  transactions,
  officialReceipts,
  uacsAccounts,
  feedback,
  userName,
  onClose,
}: StatutoryReportPreviewModalProps) {
  const { colors, isDark } = useTheme();
  const { width } = useWindowDimensions();
  const isMobile = width < 768;
  const isCompact = width < 640;

  const [pdfBlobUrl, setPdfBlobUrl] = useState<string | null>(null);
  const [isLoadingPdf, setIsLoadingPdf] = useState<boolean>(false);
  const [isDownloadingPdf, setIsDownloadingPdf] = useState<boolean>(false);
  const [isDownloadingExcel, setIsDownloadingExcel] = useState<boolean>(false);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState<number>(0);
  const [showActionMenu, setShowActionMenu] = useState<boolean>(false);
  const [showMobileFilters, setShowMobileFilters] = useState<boolean>(false);

  // Local date range state for in-modal filtering
  const [localStartDate, setLocalStartDate] = useState<string>(startDate);
  const [localEndDate, setLocalEndDate] = useState<string>(endDate);
  const [activeDateRange, setActiveDateRange] = useState<{ start: string; end: string }>({
    start: startDate,
    end: endDate,
  });

  // Report-specific secondary filter (Evaluator / Officer / Service / Entity / Exam Class)
  const [selectedSecondaryFilter, setSelectedSecondaryFilter] = useState<string>('all');
  // Optional Service Type filter (Row 14: Application Summary Report by Service)
  const [selectedServiceTypeFilter, setSelectedServiceTypeFilter] = useState<string>('all');
  // Optional Role filter (NTC-STAFF-PROC: Staff Application Processing Summary Report)
  const [selectedRoleFilter, setSelectedRoleFilter] = useState<string>('all');
  // Live staff processing summary for filter options & 1:1 CSV export
  const [staffProcessingData, setStaffProcessingData] = useState<StaffProcessingReportDto | null>(null);
  // Expiry / Document Type / Renewal filters (NTC-EXP-AUTH)
  const [selectedExpiryStatus, setSelectedExpiryStatus] = useState<ExpiryStatusFilterValue>('all');
  const [selectedDocumentType, setSelectedDocumentType] = useState<string>('all');
  const [selectedRenewalStatus, setSelectedRenewalStatus] = useState<RenewalStatusFilterValue>('unrenewed');
  const [expiringAuthData, setExpiringAuthData] = useState<ExpiringAuthorizationsReportDto | null>(null);
  // SOA & OP Register filters (NTC-SOA-REG / NTC-OP-REG)
  const [selectedSoaStatus, setSelectedSoaStatus] = useState<SoaStatusFilterValue>('all');
  const [selectedFilingIntent, setSelectedFilingIntent] = useState<FilingIntentFilterValue>('all');
  const [soaReportData, setSoaReportData] = useState<SoaReportDto | null>(null);
  const [selectedOpStatus, setSelectedOpStatus] = useState<OpStatusFilterValue>('all');
  const [selectedPaymentMethod, setSelectedPaymentMethod] = useState<PaymentMethodFilterValue>('all');
  const [opReportData, setOpReportData] = useState<OpReportDto | null>(null);
  // Report Format selector (Existing Standard Statutory vs. NTC Sheet Format)
  const [selectedFormat, setSelectedFormat] = useState<StatutoryReportFormatId>('standard');

  useEffect(() => {
    setLocalStartDate(startDate);
    setLocalEndDate(endDate);
    setActiveDateRange({ start: startDate, end: endDate });
  }, [startDate, endDate, visible]);

  useEffect(() => {
    if (visible) {
      setSelectedSecondaryFilter('all');
      setSelectedServiceTypeFilter('all');
      setSelectedRoleFilter('all');
      setStaffProcessingData(null);
      setSelectedExpiryStatus('all');
      setSelectedDocumentType('all');
      setSelectedRenewalStatus('unrenewed');
      setExpiringAuthData(null);
      setSelectedSoaStatus('all');
      setSelectedFilingIntent('all');
      setSoaReportData(null);
      setSelectedOpStatus('all');
      setSelectedPaymentMethod('all');
      setOpReportData(null);
      setSelectedFormat('standard');
      setShowActionMenu(false);
      setShowMobileFilters(false);
      setPdfBlobUrl(null);
      setPdfError(null);
    }
  }, [report?.code, visible]);

  useEffect(() => {
    if (!visible || report === null || report.code !== 'NTC-STAFF-PROC') {
      return;
    }
    let cancelled = false;
    const loadStaffData = async () => {
      const [res] = await reportService.getStaffProcessingReport({
        tenantId: tenantId ?? undefined,
        startDate: activeDateRange.start,
        endDate: activeDateRange.end,
        fieldOffices: fieldOfficesParam,
        roleFilter: selectedRoleFilter !== 'all' ? selectedRoleFilter : undefined,
        officerName: selectedSecondaryFilter !== 'all' ? selectedSecondaryFilter : undefined,
        includeDetails: selectedFormat === 'ntc-sheet',
      });
      if (!cancelled && res && res.succeeded && res.data) {
        setStaffProcessingData(res.data);
      }
    };
    void loadStaffData();
    return () => {
      cancelled = true;
    };
  }, [
    visible,
    report,
    tenantId,
    activeDateRange.start,
    activeDateRange.end,
    fieldOfficesParam,
    selectedRoleFilter,
    selectedSecondaryFilter,
    selectedFormat,
    reloadKey,
  ]);

  useEffect(() => {
    if (!visible || report === null || report.code !== 'NTC-EXP-AUTH') {
      return;
    }
    let cancelled = false;
    const loadExpiringData = async () => {
      const [res] = await reportService.getExpiringAuthorizationsReport({
        tenantId: tenantId ?? undefined,
        expiryStatus: selectedExpiryStatus,
        startDate: selectedExpiryStatus === 'custom' ? activeDateRange.start : undefined,
        endDate: selectedExpiryStatus === 'custom' ? activeDateRange.end : undefined,
        fieldOffices: fieldOfficesParam,
        documentType: selectedDocumentType !== 'all' ? selectedDocumentType : undefined,
        serviceName: selectedSecondaryFilter !== 'all' ? selectedSecondaryFilter : undefined,
        renewalStatus: selectedRenewalStatus,
      });
      if (!cancelled && res && res.succeeded && res.data) {
        setExpiringAuthData(res.data);
      }
    };
    void loadExpiringData();
    return () => {
      cancelled = true;
    };
  }, [
    visible,
    report,
    tenantId,
    selectedExpiryStatus,
    activeDateRange.start,
    activeDateRange.end,
    fieldOfficesParam,
    selectedDocumentType,
    selectedSecondaryFilter,
    selectedRenewalStatus,
    reloadKey,
  ]);

  useEffect(() => {
    if (!visible || report === null || report.code !== 'NTC-SOA-REG') {
      return;
    }
    let cancelled = false;
    const loadSoaData = async () => {
      const [res] = await reportService.getSoaReport({
        tenantId: tenantId ?? undefined,
        startDate: activeDateRange.start,
        endDate: activeDateRange.end,
        fieldOffices: fieldOfficesParam,
        soaStatus: selectedSoaStatus,
        filingIntent: selectedFilingIntent,
        serviceName: selectedSecondaryFilter !== 'all' ? selectedSecondaryFilter : undefined,
      });
      if (!cancelled && res && res.succeeded && res.data) {
        setSoaReportData(res.data);
      }
    };
    void loadSoaData();
    return () => {
      cancelled = true;
    };
  }, [
    visible,
    report,
    tenantId,
    activeDateRange.start,
    activeDateRange.end,
    fieldOfficesParam,
    selectedSoaStatus,
    selectedFilingIntent,
    selectedSecondaryFilter,
    reloadKey,
  ]);

  useEffect(() => {
    if (!visible || report === null || report.code !== 'NTC-OP-REG') {
      return;
    }
    let cancelled = false;
    const loadOpData = async () => {
      const [res] = await reportService.getOpReport({
        tenantId: tenantId ?? undefined,
        startDate: activeDateRange.start,
        endDate: activeDateRange.end,
        fieldOffices: fieldOfficesParam,
        opStatus: selectedOpStatus,
        paymentMethod: selectedPaymentMethod,
        serviceName: selectedSecondaryFilter !== 'all' ? selectedSecondaryFilter : undefined,
      });
      if (!cancelled && res && res.succeeded && res.data) {
        setOpReportData(res.data);
      }
    };
    void loadOpData();
    return () => {
      cancelled = true;
    };
  }, [
    visible,
    report,
    tenantId,
    activeDateRange.start,
    activeDateRange.end,
    fieldOfficesParam,
    selectedOpStatus,
    selectedPaymentMethod,
    selectedSecondaryFilter,
    reloadKey,
  ]);

  useEffect(() => {
    if (!showActionMenu) return;
    const handleOutsideClick = () => {
      setShowActionMenu(false);
    };
    if (typeof window !== 'undefined') {
      const timer = setTimeout(() => {
        window.addEventListener('click', handleOutsideClick);
        window.addEventListener('blur', handleOutsideClick);
      }, 50);
      return () => {
        clearTimeout(timer);
        window.removeEventListener('click', handleOutsideClick);
        window.removeEventListener('blur', handleOutsideClick);
      };
    }
  }, [showActionMenu]);

  const effectivePeriod =
    activeDateRange.start && activeDateRange.end
      ? `${activeDateRange.start} to ${activeDateRange.end}`
      : period;

  const printParams = useMemo<PrintStatutoryReportParams | null>(() => {
    if (report === null) return null;
    const hasFormatOptions = Array.isArray(report.formatOptions) && report.formatOptions.length > 1;
    return {
      code: report.code,
      tenantId: tenantId ?? undefined,
      period: effectivePeriod,
      startDate: activeDateRange.start,
      endDate: activeDateRange.end,
      secondaryFilter: selectedSecondaryFilter,
      fieldOffices: fieldOfficesParam,
      format: hasFormatOptions ? selectedFormat : 'standard',
      serviceType:
        report.code === 'NTC-APP-SUM-SVC' && selectedServiceTypeFilter !== 'all'
          ? selectedServiceTypeFilter
          : undefined,
      roleFilter:
        report.code === 'NTC-STAFF-PROC' && selectedRoleFilter !== 'all'
          ? selectedRoleFilter
          : undefined,
      expiryStatus: report.code === 'NTC-EXP-AUTH' ? selectedExpiryStatus : undefined,
      documentType:
        report.code === 'NTC-EXP-AUTH' && selectedDocumentType !== 'all'
          ? selectedDocumentType
          : undefined,
      renewalStatus: report.code === 'NTC-EXP-AUTH' ? selectedRenewalStatus : undefined,
      billingStatus:
        report.code === 'NTC-SOA-REG'
          ? selectedSoaStatus !== 'all'
            ? selectedSoaStatus
            : undefined
          : report.code === 'NTC-OP-REG'
            ? selectedOpStatus !== 'all'
              ? selectedOpStatus
              : undefined
            : undefined,
      filingIntent:
        report.code === 'NTC-SOA-REG' && selectedFilingIntent !== 'all'
          ? selectedFilingIntent
          : undefined,
      paymentMethod:
        report.code === 'NTC-OP-REG' && selectedPaymentMethod !== 'all'
          ? selectedPaymentMethod
          : undefined,
    };
  }, [
    report,
    tenantId,
    effectivePeriod,
    activeDateRange.start,
    activeDateRange.end,
    selectedSecondaryFilter,
    selectedServiceTypeFilter,
    selectedRoleFilter,
    selectedExpiryStatus,
    selectedDocumentType,
    selectedRenewalStatus,
    selectedSoaStatus,
    selectedFilingIntent,
    selectedOpStatus,
    selectedPaymentMethod,
    selectedFormat,
    fieldOfficesParam,
  ]);

  // Always fetch the fixed-layout backend PDF whenever the modal opens or filters change
  useEffect(() => {
    let active = true;
    let createdUrl: string | null = null;

    if (visible && printParams !== null && Platform.OS === 'web') {
      setIsLoadingPdf(true);
      setPdfError(null);
      setPdfBlobUrl(null);

      const loadBlob = async () => {
        try {
          const [blob, err] = await reportService.previewStatutoryReportPdf(printParams);

          if (!active) return;

          if (err !== null || blob === null) {
            const errDetail =
              typeof err === 'string' && err.trim().length > 0
                ? err
                : `Failed to generate official ${printParams.code} PDF document.`;
            setPdfError(errDetail);
            setIsLoadingPdf(false);
            return;
          }

          if (typeof window !== 'undefined') {
            const pdfBlob =
              blob.type === 'application/pdf'
                ? blob
                : new Blob([blob], { type: 'application/pdf' });
            createdUrl = window.URL.createObjectURL(pdfBlob);
            setPdfBlobUrl(createdUrl);
            setIsLoadingPdf(false);
          }
        } catch (fetchErr: unknown) {
          if (!active) return;
          console.error('[StatutoryReportPreviewModal] PDF load failed:', fetchErr);
          setPdfError(parseApiError(fetchErr, 'Error generating official PDF report.'));
          setIsLoadingPdf(false);
        }
      };

      void loadBlob();
    } else {
      setIsLoadingPdf(false);
    }

    return () => {
      active = false;
      if (createdUrl !== null && typeof window !== 'undefined') {
        window.URL.revokeObjectURL(createdUrl);
      }
    };
  }, [visible, printParams, reloadKey]);

  // Filter records within active date range (for filter chips, CSV export, and native summary)
  const dateFilteredApps = useMemo(() => {
    if (!activeDateRange.start || !activeDateRange.end) return applications;
    const s = new Date(activeDateRange.start);
    s.setHours(0, 0, 0, 0);
    const e = new Date(activeDateRange.end);
    e.setHours(23, 59, 59, 999);

    return applications.filter((app) => {
      if (app.createdAt === null || app.createdAt === undefined || app.createdAt.trim().length === 0) {
        return false;
      }
      const d = new Date(app.createdAt);
      if (isNaN(d.getTime())) return false;
      return d >= s && d <= e;
    });
  }, [applications, activeDateRange]);

  const secondaryFilterOptions = useMemo(() => {
    if (!report) return [];
    const set = new Set<string>();
    if (report.code === 'NTC-APP-SUM-EVAL') {
      for (const app of dateFilteredApps) {
        const val = resolveEvaluatorName(app, userName);
        if (val.trim().length > 0 && val.trim() !== '—') set.add(val.trim());
      }
    } else if (report.code === 'NTC-APP-SUM-SVC') {
      for (const app of dateFilteredApps) {
        const val = resolveServiceName(app);
        if (val.trim().length > 0) set.add(val.trim());
      }
    } else if (report.code === 'NTC-APP-SUM-ENT') {
      for (const app of dateFilteredApps) {
        const val = resolveEntityName(app);
        if (val.trim().length > 0) set.add(val.trim());
      }
    } else if (report.code === 'NTC-EXAM-MST-01') {
      for (const app of dateFilteredApps) {
        const cat = `${app.serviceCategory ?? ''} ${app.serviceName ?? ''} ${app.serviceVariantName ?? ''}`.toLowerCase();
        if (
          cat.includes('exam') ||
          cat.includes('operator') ||
          cat.includes('roce') ||
          cat.includes('amateur') ||
          cat.includes('rroc')
        ) {
          const val = (app.serviceVariantName ?? app.element ?? app.serviceName ?? '').trim();
          if (val.length > 0) set.add(val);
        }
      }
    } else if (report.code === 'ARTA-CSM-EXT') {
      return ['csm-only', 'online', 'walk-in'];
    }
    return Array.from(set).sort();
  }, [report, dateFilteredApps, userName]);

  const dateFilteredFeedback = useMemo(() => {
    if (!activeDateRange.start || !activeDateRange.end) return feedback;
    const s = new Date(activeDateRange.start);
    s.setHours(0, 0, 0, 0);
    const e = new Date(activeDateRange.end);
    e.setHours(23, 59, 59, 999);

    return feedback.filter((fb) => {
      if (fb.createdAt === null || fb.createdAt === undefined || fb.createdAt.trim().length === 0) {
        return false;
      }
      const d = new Date(fb.createdAt);
      if (isNaN(d.getTime())) return false;
      return d >= s && d <= e;
    });
  }, [feedback, activeDateRange]);

  const serviceTypeOptions = useMemo(() => {
    if (!report || report.code !== 'NTC-APP-SUM-SVC') return [];
    const set = new Set<string>(['NEW', 'RENEWAL', 'DUPLICATE', 'MODIFICATION']);
    for (const app of dateFilteredApps) {
      const fType = resolveApplicationFilingType(app);
      if (fType.length > 0) set.add(fType);
    }
    return Array.from(set).sort();
  }, [report, dateFilteredApps]);

  const generatorOptions = useMemo(() => {
    return {
      startDate: activeDateRange.start,
      endDate: activeDateRange.end,
      evaluatorFilter:
        report?.code === 'NTC-APP-SUM-EVAL' || report?.code === 'ARTA-CSM-EXT'
          ? selectedSecondaryFilter
          : undefined,
      serviceFilter: report?.code === 'NTC-APP-SUM-SVC' ? selectedSecondaryFilter : undefined,
      serviceTypeFilter: report?.code === 'NTC-APP-SUM-SVC' ? selectedServiceTypeFilter : undefined,
      entityFilter: report?.code === 'NTC-APP-SUM-ENT' ? selectedSecondaryFilter : undefined,
      scheduleFilter: report?.code === 'NTC-EXAM-MST-01' ? selectedSecondaryFilter : undefined,
      fieldOfficeFilter: selectedFieldOffices.length > 0 ? selectedFieldOffices.join(', ') : undefined,
      format: selectedFormat,
      officialReceipts,
      uacsAccounts,
    };
  }, [
    activeDateRange,
    report?.code,
    selectedSecondaryFilter,
    selectedServiceTypeFilter,
    selectedFieldOffices,
    selectedFormat,
    officialReceipts,
    uacsAccounts,
  ]);

  const filteredApps = useMemo(() => {
    if (!report) return dateFilteredApps;
    return filterApplicationsForStatutoryReport(report.code, dateFilteredApps, generatorOptions, userName);
  }, [report, dateFilteredApps, generatorOptions, userName]);

  const filteredTx = useMemo(() => {
    if (!activeDateRange.start || !activeDateRange.end) return transactions;
    const s = new Date(activeDateRange.start);
    s.setHours(0, 0, 0, 0);
    const e = new Date(activeDateRange.end);
    e.setHours(23, 59, 59, 999);

    return transactions.filter((tx) => {
      if (tx.date === null || tx.date === undefined || tx.date.trim().length === 0) {
        return false;
      }
      const d = new Date(tx.date);
      if (isNaN(d.getTime())) return false;
      return d >= s && d <= e;
    });
  }, [transactions, activeDateRange]);

  const paidTx = useMemo(() => {
    return getPaidTransactions(filteredTx, filteredApps);
  }, [filteredTx, filteredApps]);

  const handleApplyDateRange = useCallback(() => {
    setActiveDateRange({
      start: localStartDate,
      end: localEndDate,
    });
    if (onDateRangeChange !== undefined) {
      onDateRangeChange(localStartDate, localEndDate);
    }
  }, [localStartDate, localEndDate, onDateRangeChange]);

  const handlePrint = useCallback(async () => {
    if (printParams === null) return;

    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      if (pdfBlobUrl !== null) {
        const printWindow = window.open(pdfBlobUrl, '_blank');
        if (printWindow !== null) {
          printWindow.focus();
          return;
        }
      }

      const [blob, err] = await reportService.previewStatutoryReportPdf(printParams);
      if (blob !== null && err === null) {
        const pdfBlob =
          blob.type === 'application/pdf'
            ? blob
            : new Blob([blob], { type: 'application/pdf' });
        const blobUrl = window.URL.createObjectURL(pdfBlob);
        const printWindow = window.open(blobUrl, '_blank');
        if (printWindow !== null) {
          printWindow.focus();
          return;
        }
      }

      toast.error(
        typeof err === 'string' && err.trim().length > 0
          ? err
          : `Unable to open official ${printParams.code} PDF for printing.`
      );
      return;
    }

    const url = reportService.getStatutoryReportPrintUrl(printParams);
    void Linking.openURL(url);
  }, [printParams, pdfBlobUrl]);

  const handleDownloadPdf = useCallback(async () => {
    if (printParams === null || isDownloadingPdf) return;

    setIsDownloadingPdf(true);
    try {
      if (Platform.OS === 'web' && typeof window !== 'undefined' && typeof document !== 'undefined') {
        const [blob, err] = await reportService.downloadStatutoryReportPdf(printParams);

        if (blob !== null && err === null) {
          const pdfBlob =
            blob.type === 'application/pdf'
              ? blob
              : new Blob([blob], { type: 'application/pdf' });
          const url = window.URL.createObjectURL(pdfBlob);
          const link = document.createElement('a');
          link.href = url;
          const formatPart = selectedFormat === 'ntc-sheet' ? '_ntc-sheet' : '';
          link.download = `${printParams.code}${formatPart}_${activeDateRange.start}_to_${activeDateRange.end}.pdf`;
          document.body.appendChild(link);
          link.click();
          document.body.removeChild(link);
          setTimeout(() => window.URL.revokeObjectURL(url), 10000);
          toast.success(`${printParams.code} PDF downloaded successfully.`);
          setIsDownloadingPdf(false);
          return;
        }

        toast.error(
          typeof err === 'string' && err.trim().length > 0
            ? err
            : `Unable to download official ${printParams.code} PDF.`
        );
        setIsDownloadingPdf(false);
        return;
      }

      const url = reportService.getStatutoryReportDownloadUrl(printParams);
      void Linking.openURL(url);
    } finally {
      setIsDownloadingPdf(false);
    }
  }, [printParams, isDownloadingPdf, selectedFormat, activeDateRange.start, activeDateRange.end]);

  const handleDownloadExcel = useCallback(async () => {
    if (printParams === null || isDownloadingExcel) return;

    setIsDownloadingExcel(true);
    try {
      if (Platform.OS === 'web' && typeof window !== 'undefined') {
        const [blob, err] = await reportService.downloadStatutoryReportExcel(printParams);
        if (blob !== null && err === null) {
          const excelBlob = new Blob([blob], {
            type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          });
          const url = window.URL.createObjectURL(excelBlob);
          const link = document.createElement('a');
          link.href = url;
          link.download = `${printParams.code}_${activeDateRange.start}_to_${activeDateRange.end}.xlsx`;
          document.body.appendChild(link);
          link.click();
          document.body.removeChild(link);
          setTimeout(() => window.URL.revokeObjectURL(url), 10000);
          toast.success(`${printParams.code} Excel workbook downloaded.`);
          setIsDownloadingExcel(false);
          return;
        }

        toast.error(
          typeof err === 'string' && err.trim().length > 0
            ? err
            : `Unable to download ${printParams.code} Excel workbook.`
        );
        setIsDownloadingExcel(false);
        return;
      }

      const url = reportService.getStatutoryReportExcelUrl(printParams);
      void Linking.openURL(url);
    } finally {
      setIsDownloadingExcel(false);
    }
  }, [printParams, isDownloadingExcel, activeDateRange.start, activeDateRange.end]);

  if (report === null || report === undefined) return null;

  const isCsmReport = report.code === 'ARTA-CSM-EXT' || report.code === 'NTC-CSMR-8888';
  const supportsExcelExport = isCsmReport || report.code === 'NTC-EXAM-MST-01';
  const isStaffProcessingReport = report.code === 'NTC-STAFF-PROC';
  const isExpiringAuthReport = report.code === 'NTC-EXP-AUTH';
  const isSoaReport = report.code === 'NTC-SOA-REG';
  const isOpReport = report.code === 'NTC-OP-REG';
  const totalApps = isSoaReport
    ? (soaReportData?.totalSoaCount ?? 0)
    : isOpReport
      ? (opReportData?.totalOpCount ?? 0)
      : isExpiringAuthReport
        ? (expiringAuthData?.totalMonitoredCount ?? 0)
        : isStaffProcessingReport
          ? (staffProcessingData?.totalDistinctApplications ?? filteredApps.length)
          : isCsmReport
            ? dateFilteredFeedback.length
            : filteredApps.length;
  const totalRevenue = isSoaReport
    ? (soaReportData?.totalAssessedAmount ?? 0)
    : isOpReport
      ? (opReportData?.totalAmountReceived ?? 0)
      : paidTx.reduce((sum, tx) => sum + (tx.amount ?? 0), 0);

  const handleCsvDownload = () => {
    const escapeCsv = (val: string | number): string => {
      const s = String(val);
      return s.includes(',') || s.includes('"') || s.includes('\n')
        ? `"${s.replace(/"/g, '""')}"`
        : s;
    };

    if (isSoaReport && soaReportData !== null) {
      const lines: string[] = [];
      if (selectedFormat === 'ntc-sheet') {
        lines.push(
          'SOA No.,Date Issued,Due Date,Application Ref #,Payor / Issued To,Issued To Type,Service,Field Office,Filing Intent,Status,Prepared By,Approved By,Linked OP No.,Linked OP Status,Line Items,Total Amount (PHP)'
        );
        for (const item of soaReportData.items) {
          lines.push(
            [
              item.soaNumber,
              item.createdAt.slice(0, 10),
              item.dueDate.slice(0, 10),
              item.referenceNumber,
              item.payorName,
              item.issuedToType,
              item.serviceName,
              item.fieldOfficeName,
              item.filingIntent,
              item.status,
              item.preparedByName,
              item.approvedByName,
              item.linkedOpNumber ?? '',
              item.linkedOpStatus ?? '',
              item.lineItemCount,
              item.totalAmount.toFixed(2),
            ]
              .map(escapeCsv)
              .join(',')
          );
        }
      } else {
        lines.push('Service / Application,SOAs Count,Approved (PHP),Pending / Other (PHP),Total Assessed (PHP)');
        for (const grp of soaReportData.serviceBreakdown) {
          lines.push(
            [
              grp.groupName,
              grp.count,
              grp.collectedAmount.toFixed(2),
              grp.balanceAmount.toFixed(2),
              grp.totalAmount.toFixed(2),
            ]
              .map(escapeCsv)
              .join(',')
          );
        }
      }
      const suffix = selectedFormat === 'ntc-sheet' ? '_register' : '_summary';
      downloadCsvFile(
        lines.join('\n'),
        `NTC-SOA-REG${suffix}_${activeDateRange.start}_to_${activeDateRange.end}.csv`
      );
      return;
    }

    if (isOpReport && opReportData !== null) {
      const lines: string[] = [];
      if (selectedFormat === 'ntc-sheet') {
        lines.push(
          'OP No.,SOA No.,Date Billed,Application Ref #,Payor,Service,Field Office,Status,Payment Method,OR No.,Date Paid,Verified By (Cashier),Amount Due (PHP),Amount Paid (PHP),Balance (PHP)'
        );
        for (const item of opReportData.items) {
          lines.push(
            [
              item.opNumber,
              item.soaNumber,
              item.createdAt.slice(0, 10),
              item.referenceNumber,
              item.payorName,
              item.serviceName,
              item.fieldOfficeName,
              item.status,
              item.paymentMethod,
              item.officialReceiptNumber ?? '',
              item.paidAt ? item.paidAt.slice(0, 10) : '',
              item.verifiedByCashierName,
              item.amountDue.toFixed(2),
              item.amountReceived.toFixed(2),
              item.balance.toFixed(2),
            ]
              .map(escapeCsv)
              .join(',')
          );
        }
      } else {
        lines.push('Service / Application,OPs Count,Amount Due (PHP),Collected (PHP),Outstanding Balance (PHP)');
        for (const grp of opReportData.serviceBreakdown) {
          lines.push(
            [
              grp.groupName,
              grp.count,
              grp.totalAmount.toFixed(2),
              grp.collectedAmount.toFixed(2),
              grp.balanceAmount.toFixed(2),
            ]
              .map(escapeCsv)
              .join(',')
          );
        }
      }
      const suffix = selectedFormat === 'ntc-sheet' ? '_register' : '_summary';
      downloadCsvFile(
        lines.join('\n'),
        `NTC-OP-REG${suffix}_${activeDateRange.start}_to_${activeDateRange.end}.csv`
      );
      return;
    }

    if (isExpiringAuthReport && expiringAuthData !== null) {
      const escapeCsv = (val: string | number): string => {
        const s = String(val);
        return s.includes(',') || s.includes('"') || s.includes('\n')
          ? `"${s.replace(/"/g, '""')}"`
          : s;
      };
      const lines: string[] = [];
      if (selectedFormat === 'ntc-sheet') {
        lines.push(
          'License / Permit No.,Form No.,Document Type,Application / Service,Category,Grantee / Entity,Call Sign,Application #,Field Office,Issue Date,Expiry Date,Days Until Expiry,Expiry Bucket,Renewal Status,Renewal Ref #,Email,Contact #'
        );
        for (const item of expiringAuthData.items) {
          lines.push(
            [
              item.licenseNumber,
              item.formNumber,
              item.documentType,
              item.serviceName,
              item.serviceCategory,
              item.granteeName,
              item.callSign,
              item.applicationNumber || item.referenceNumber,
              item.fieldOfficeName,
              item.issueDate.slice(0, 10),
              item.expiryDate.slice(0, 10),
              item.daysUntilExpiry,
              item.expiryBucket,
              item.renewalStatus,
              item.activeRenewalReferenceNumber ?? '',
              item.contactEmail,
              item.contactNumber,
            ]
              .map(escapeCsv)
              .join(',')
          );
        }
      } else {
        lines.push(
          'Document Type,Application / Service,Category,Expired,Expiring <= 30d,Expiring 31-60d,Expiring 61-90d,Renewal In Progress,Total'
        );
        for (const grp of expiringAuthData.summaryByApplication) {
          lines.push(
            [
              grp.documentType,
              grp.serviceName,
              grp.serviceCategory,
              grp.expiredCount,
              grp.expiring30Count,
              grp.expiring60Count,
              grp.expiring90Count,
              grp.renewalInProgressCount,
              grp.totalCount,
            ]
              .map(escapeCsv)
              .join(',')
          );
        }
      }
      const suffix = selectedFormat === 'ntc-sheet' ? '_ledger' : '_summary';
      downloadCsvFile(
        lines.join('\n'),
        `NTC-EXP-AUTH${suffix}_${expiringAuthData.asOfDate.slice(0, 10)}.csv`
      );
      return;
    }

    if (isStaffProcessingReport && staffProcessingData !== null) {
      const escapeCsv = (val: string | number): string => {
        const s = String(val);
        return s.includes(',') || s.includes('"') || s.includes('\n')
          ? `"${s.replace(/"/g, '""')}"`
          : s;
      };
      const lines: string[] = [];
      if (selectedFormat === 'ntc-sheet') {
        lines.push('Date,Application / Ref #,Service,Applicant,Field Office,Officer,Role,Stage,Action,Status,Amount');
        for (const d of staffProcessingData.details) {
          lines.push(
            [
              d.timestamp,
              d.applicationNumber || d.referenceNumber,
              d.serviceName,
              d.applicantName,
              d.fieldOfficeName,
              d.officerName,
              d.roleName,
              d.stage,
              d.action,
              d.currentStatus,
              d.amount.toFixed(2),
            ]
              .map(escapeCsv)
              .join(',')
          );
        }
      } else {
        lines.push(
          'Officer Name,Role,Position,Field Office,Evaluated,Endorsed,SOA Approved,Payments Verified,Issuance Approved,Issued / Released,Returned,Unique Applications,Total Actions,Collections (PHP)'
        );
        for (const o of staffProcessingData.officers) {
          lines.push(
            [
              o.officerName,
              o.roleName,
              o.position,
              o.fieldOfficeName || 'Regional Office',
              o.evaluatedCount,
              o.endorsedCount,
              o.soaApprovedCount,
              o.paymentsVerifiedCount,
              o.issuanceApprovedCount,
              o.issuedReleasedCount,
              o.returnedCount,
              o.uniqueApplicationsCount,
              o.totalActionsCount,
              o.totalAmountCollected.toFixed(2),
            ]
              .map(escapeCsv)
              .join(',')
          );
        }
      }
      const suffix = selectedFormat === 'ntc-sheet' ? '_ledger' : '_summary';
      downloadCsvFile(
        lines.join('\n'),
        `NTC-STAFF-PROC${suffix}_${activeDateRange.start}_to_${activeDateRange.end}.csv`
      );
      return;
    }

    const { content, filename } = generateStatutoryCsv(
      report.code,
      tenantName,
      effectivePeriod,
      filteredApps,
      filteredTx,
      dateFilteredFeedback,
      generatorOptions
    );
    downloadCsvFile(content, filename);
  };

  const activeFiltersCount =
    (selectedFieldOffices.length > 0 ? 1 : 0) +
    (selectedSecondaryFilter !== 'all' ? 1 : 0) +
    (selectedServiceTypeFilter !== 'all' ? 1 : 0) +
    (selectedRoleFilter !== 'all' ? 1 : 0) +
    (selectedFormat !== 'standard' ? 1 : 0);

  const availableFormats = report.formatOptions ?? [];
  const activeFormatOption = availableFormats.find((opt) => opt.id === selectedFormat);

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={[styles.modalOverlay, { padding: isMobile ? SPACING[8] : SPACING[16] }]}>
        <View
          style={[
            styles.modalContent,
            {
              width: isMobile ? '100%' : '96%',
              maxHeight: isMobile ? '96%' : '94%',
              backgroundColor: colors.cardBg,
              borderColor: colors.border,
            },
          ]}
        >
          {/* Modal Header — Aligned with SoaReportPreviewModal & ApplicationFormPdfPreviewModal */}
          <View
            style={[
              styles.modalHeader,
              {
                borderBottomColor: colors.border,
                paddingHorizontal: isMobile ? SPACING[12] : SPACING[20],
                paddingVertical: isMobile ? SPACING[10] : SPACING[12],
              },
            ]}
          >
            <View style={styles.headerLeft}>
              {!isCompact && (
                <View
                  style={[
                    styles.iconCircle,
                    { backgroundColor: isDark ? colors.brand[900] : colors.brand[50] },
                  ]}
                >
                  <Lucide
                    name="file-text"
                    size={20}
                    color={isDark ? colors.brand[400] : colors.brand[600]}
                  />
                </View>
              )}
              <View style={styles.headerTitleColumn}>
                <View style={styles.titleBadgeRow}>
                  <View
                    style={[
                      styles.codeBadge,
                      {
                        backgroundColor: `${report.badgeColor}20`,
                        borderColor: report.badgeColor,
                      },
                    ]}
                  >
                    <Text style={[styles.codeBadgeText, { color: report.badgeColor }]}>
                      {report.code}
                    </Text>
                  </View>
                  <Text
                    style={[styles.modalTitle, { color: colors.text, fontSize: isMobile ? 13 : 15 }]}
                    numberOfLines={1}
                  >
                    {report.title}
                  </Text>
                </View>
                <Text
                  style={[styles.modalSubtitle, { color: colors.textMuted, fontSize: isMobile ? 11 : 12 }]}
                  numberOfLines={1}
                >
                  {report.agency} • {report.frequency} • {effectivePeriod}
                </Text>
              </View>
            </View>

            <View style={styles.modalHeaderRightActions}>
              {isMobile && (
                <Pressable
                  style={[
                    styles.menuTriggerBtn,
                    {
                      borderColor:
                        showMobileFilters || activeFiltersCount > 0
                          ? isDark
                            ? colors.brand[500]
                            : colors.brand[600]
                          : isDark
                            ? colors.neutral[700]
                            : colors.neutral[300],
                      backgroundColor:
                        showMobileFilters
                          ? isDark
                            ? colors.brand[900]
                            : colors.brand[50]
                          : isDark
                            ? colors.neutral[900]
                            : COLORS.neutral.white,
                    },
                    Platform.select({ web: { cursor: 'pointer' } }),
                  ]}
                  onPress={() => setShowMobileFilters((prev) => !prev)}
                  accessibilityLabel="Toggle Report Filters"
                >
                  <Lucide
                    name="sliders"
                    size={15}
                    color={
                      showMobileFilters || activeFiltersCount > 0
                        ? isDark
                          ? colors.brand[400]
                          : colors.brand[600]
                        : isDark
                          ? colors.neutral[300]
                          : colors.neutral[700]
                    }
                  />
                </Pressable>
              )}

              {!isMobile && supportsExcelExport && (
                <Pressable
                  style={[
                    styles.downloadHeaderBtn,
                    {
                      backgroundColor: isDark ? '#064e3b' : '#ecfdf5',
                      borderColor: isDark ? '#047857' : '#a7f3d0',
                      opacity: isDownloadingExcel ? 0.6 : 1,
                    },
                    Platform.select({ web: { cursor: 'pointer' } }),
                  ]}
                  disabled={isDownloadingExcel}
                  onPress={() => {
                    setShowActionMenu(false);
                    void handleDownloadExcel();
                  }}
                >
                  <Lucide
                    name="table"
                    size={14}
                    color={isDark ? '#6ee7b7' : '#047857'}
                  />
                  <Text
                    style={[
                      styles.downloadHeaderBtnText,
                      { color: isDark ? '#6ee7b7' : '#047857' },
                    ]}
                  >
                    {isDownloadingExcel ? 'Exporting...' : 'Download Excel'}
                  </Text>
                </Pressable>
              )}

              {!isMobile && (
                <Pressable
                  style={[
                    styles.downloadHeaderBtn,
                    {
                      backgroundColor: isDark ? colors.neutral[800] : colors.neutral[100],
                      borderColor: isDark ? colors.neutral[700] : colors.neutral[200],
                      opacity: isDownloadingPdf ? 0.6 : 1,
                    },
                    Platform.select({ web: { cursor: 'pointer' } }),
                  ]}
                  disabled={isDownloadingPdf}
                  onPress={() => {
                    setShowActionMenu(false);
                    void handleDownloadPdf();
                  }}
                >
                  <Lucide
                    name="download"
                    size={14}
                    color={isDark ? colors.neutral[200] : colors.neutral[800]}
                  />
                  <Text
                    style={[
                      styles.downloadHeaderBtnText,
                      { color: isDark ? colors.neutral[200] : colors.neutral[800] },
                    ]}
                  >
                    {isDownloadingPdf ? 'Downloading...' : 'Download PDF'}
                  </Text>
                </Pressable>
              )}

              <Pressable
                style={[
                  styles.printHeaderBtn,
                  {
                    backgroundColor: isDark ? colors.brand[500] : colors.brand[700],
                    paddingHorizontal: isMobile ? 10 : 14,
                  },
                  Platform.select({ web: { cursor: 'pointer' } }),
                ]}
                onPress={() => {
                  setShowActionMenu(false);
                  void handlePrint();
                }}
              >
                <Lucide name="printer" size={14} color={COLORS.neutral.white} />
                {!isMobile && <Text style={styles.printHeaderBtnText}>Print</Text>}
              </Pressable>

              {/* 3-Dots More Options Menu Button */}
              <Pressable
                onPress={(e) => {
                  if ('stopPropagation' in e && typeof e.stopPropagation === 'function') {
                    e.stopPropagation();
                  }
                  setShowActionMenu((prev) => !prev);
                }}
                style={[
                  styles.menuTriggerBtn,
                  {
                    borderColor: isDark ? colors.neutral[700] : colors.neutral[300],
                    backgroundColor: showActionMenu
                      ? isDark
                        ? colors.neutral[800]
                        : colors.neutral[100]
                      : isDark
                        ? colors.neutral[900]
                        : COLORS.neutral.white,
                  },
                  Platform.select({ web: { cursor: 'pointer' } }),
                ]}
                accessibilityLabel="More options"
              >
                <Lucide
                  name="more-vertical"
                  size={17}
                  color={isDark ? colors.neutral[300] : colors.neutral[700]}
                />
              </Pressable>

              <Pressable
                style={({ pressed }) => [
                  styles.closeIconBtn,
                  pressed && { opacity: 0.7 },
                  Platform.select({ web: { cursor: 'pointer' } }),
                ]}
                onPress={() => {
                  setShowActionMenu(false);
                  onClose();
                }}
              >
                <Lucide name="x" size={20} color={colors.textMuted} />
              </Pressable>
            </View>

            {/* Dropdown Menu from 3-Dots */}
            {showActionMenu && (
              <View
                style={[
                  styles.dropdownMenu,
                  {
                    right: isMobile ? 12 : 20,
                    backgroundColor: isDark ? colors.neutral[900] : COLORS.neutral.white,
                    borderColor: isDark ? colors.neutral[700] : colors.neutral[300],
                  },
                ]}
                onTouchStart={(e) => {
                  if ('stopPropagation' in e && typeof e.stopPropagation === 'function') {
                    e.stopPropagation();
                  }
                }}
              >
                <View style={styles.dropdownSectionHeader}>
                  <Text
                    style={[
                      styles.dropdownSectionTitle,
                      { color: isDark ? colors.neutral[400] : colors.neutral[500] },
                    ]}
                  >
                    EXPORT & TEMPLATE OPTIONS
                  </Text>
                </View>

                <Pressable
                  style={styles.dropdownMenuItem}
                  onPress={() => {
                    setShowActionMenu(false);
                    void handleDownloadPdf();
                  }}
                >
                  <Lucide
                    name="file-text"
                    size={15}
                    color={isDark ? colors.brand[400] : colors.brand[600]}
                  />
                  <View style={styles.dropdownMenuTextContainer}>
                    <Text
                      style={[
                        styles.dropdownMenuItemText,
                        { color: isDark ? colors.neutral[100] : colors.neutral[900] },
                      ]}
                    >
                      Download Official PDF
                    </Text>
                    <Text
                      style={[
                        styles.dropdownMenuItemSubtext,
                        { color: isDark ? colors.neutral[400] : colors.neutral[500] },
                      ]}
                    >
                      Backend Vector PDF • {report.code}
                    </Text>
                  </View>
                  <Lucide
                    name="download"
                    size={13}
                    color={isDark ? colors.neutral[500] : colors.neutral[400]}
                  />
                </Pressable>

                {supportsExcelExport && (
                  <Pressable
                    style={styles.dropdownMenuItem}
                    disabled={isDownloadingExcel}
                    onPress={() => {
                      setShowActionMenu(false);
                      void handleDownloadExcel();
                    }}
                  >
                    <Lucide name="table" size={15} color={isDark ? '#34d399' : '#047857'} />
                    <View style={styles.dropdownMenuTextContainer}>
                      <Text
                        style={[
                          styles.dropdownMenuItemText,
                          { color: isDark ? colors.neutral[100] : colors.neutral[900] },
                        ]}
                      >
                        {isDownloadingExcel
                          ? 'Exporting Excel...'
                          : isCsmReport
                            ? 'Download ARTA Excel (.xlsx)'
                            : 'Download Exam Masterlist (.xlsx)'}
                      </Text>
                      <Text
                        style={[
                          styles.dropdownMenuItemSubtext,
                          { color: isDark ? colors.neutral[400] : colors.neutral[500] },
                        ]}
                      >
                        Official ARTA CSM template with formulas
                      </Text>
                    </View>
                    <Lucide
                      name="download"
                      size={13}
                      color={isDark ? colors.neutral[500] : colors.neutral[400]}
                    />
                  </Pressable>
                )}

                <Pressable
                  style={styles.dropdownMenuItem}
                  onPress={() => {
                    setShowActionMenu(false);
                    handleCsvDownload();
                  }}
                >
                  <Lucide name="table" size={15} color={isDark ? '#34d399' : '#059669'} />
                  <View style={styles.dropdownMenuTextContainer}>
                    <Text
                      style={[
                        styles.dropdownMenuItemText,
                        { color: isDark ? colors.neutral[100] : colors.neutral[900] },
                      ]}
                    >
                      Export CSV Spreadsheet
                    </Text>
                    <Text
                      style={[
                        styles.dropdownMenuItemSubtext,
                        { color: isDark ? colors.neutral[400] : colors.neutral[500] },
                      ]}
                    >
                      Comma-Separated Values • {totalApps} records
                    </Text>
                  </View>
                  <Lucide
                    name="download"
                    size={13}
                    color={isDark ? colors.neutral[500] : colors.neutral[400]}
                  />
                </Pressable>

                {Platform.OS === 'web' && (
                  <>
                    <View
                      style={[
                        styles.dropdownDivider,
                        { backgroundColor: isDark ? colors.neutral[800] : colors.neutral[200] },
                      ]}
                    />
                    <Pressable
                      style={styles.dropdownMenuItem}
                      onPress={() => {
                        setShowActionMenu(false);
                        setReloadKey((k) => k + 1);
                      }}
                    >
                      <Lucide
                        name="refresh-cw"
                        size={14}
                        color={isDark ? colors.neutral[400] : colors.neutral[500]}
                      />
                      <View style={styles.dropdownMenuTextContainer}>
                        <Text
                          style={[
                            styles.dropdownMenuItemText,
                            { color: isDark ? colors.neutral[100] : colors.neutral[900] },
                          ]}
                        >
                          Reload Report
                        </Text>
                        <Text
                          style={[
                            styles.dropdownMenuItemSubtext,
                            { color: isDark ? colors.neutral[400] : colors.neutral[500] },
                          ]}
                        >
                          Refresh report preview
                        </Text>
                      </View>
                    </Pressable>
                  </>
                )}
              </View>
            )}
          </View>

          {/* Mobile Quick Action Bar so narrow viewports never break */}
          {isMobile && Platform.OS === 'web' && (
            <View
              style={[
                styles.mobileQuickBar,
                {
                  backgroundColor: isDark ? colors.neutral[800] : '#F8FAFC',
                  borderBottomColor: isDark ? colors.neutral[700] : colors.neutral[200],
                },
              ]}
            >
              <Pressable
                onPress={() => void handlePrint()}
                style={[
                  styles.mobileQuickBtn,
                  { backgroundColor: isDark ? colors.brand[600] : colors.brand[700] },
                ]}
              >
                <Lucide name="external-link" size={13} color="#FFFFFF" />
                <Text style={styles.mobileQuickBtnPrimaryText}>Open PDF in New Tab</Text>
              </Pressable>
              <Pressable
                onPress={() => void handleDownloadPdf()}
                disabled={isDownloadingPdf}
                style={[
                  styles.mobileQuickBtn,
                  {
                    backgroundColor: isDark ? colors.neutral[900] : '#FFFFFF',
                    borderWidth: 1,
                    borderColor: isDark ? colors.neutral[700] : colors.neutral[300],
                    opacity: isDownloadingPdf ? 0.6 : 1,
                  },
                ]}
              >
                <Lucide
                  name="download"
                  size={13}
                  color={isDark ? colors.neutral[200] : colors.neutral[800]}
                />
                <Text
                  style={[
                    styles.mobileQuickBtnSecondaryText,
                    { color: isDark ? colors.neutral[200] : colors.neutral[800] },
                  ]}
                >
                  {isDownloadingPdf ? 'Downloading...' : 'Download PDF'}
                </Text>
              </Pressable>
              {supportsExcelExport && (
                <Pressable
                  onPress={() => void handleDownloadExcel()}
                  disabled={isDownloadingExcel}
                  style={[
                    styles.mobileQuickBtn,
                    {
                      backgroundColor: isDark ? '#064e3b' : '#ecfdf5',
                      borderWidth: 1,
                      borderColor: isDark ? '#047857' : '#a7f3d0',
                      opacity: isDownloadingExcel ? 0.6 : 1,
                    },
                  ]}
                >
                  <Lucide
                    name="table"
                    size={13}
                    color={isDark ? '#6ee7b7' : '#047857'}
                  />
                  <Text
                    style={[
                      styles.mobileQuickBtnSecondaryText,
                      { color: isDark ? '#6ee7b7' : '#047857' },
                    ]}
                  >
                    {isDownloadingExcel ? 'Exporting...' : 'Excel (.xlsx)'}
                  </Text>
                </Pressable>
              )}
            </View>
          )}

          {/* Filter Bar (Always visible on desktop; collapsible on mobile) */}
          {(!isMobile || showMobileFilters) && (
            <View
              style={[
                styles.filterBar,
                {
                  paddingHorizontal: isMobile ? SPACING[12] : SPACING[20],
                  backgroundColor: isDark ? colors.neutral[900] : colors.neutral[50],
                  borderBottomColor: colors.border,
                },
              ]}
            >
              {/* Regional Tenant Context */}
              <View style={styles.tenantBadge}>
                <Lucide
                  name="map-pin"
                  size={14}
                  color={isDark ? colors.brand[500] : colors.brand.primary}
                />
                <Text style={[styles.tenantBadgeText, { color: colors.text }]}>{tenantName}</Text>
              </View>

              {/* Date Range Selection */}
              <View style={styles.datePickerRow}>
                <View style={styles.dateField}>
                  <Text style={[styles.dateLabel, { color: colors.textMuted }]}>FROM:</Text>
                  <View style={{ minWidth: isCompact ? 130 : 155 }}>
                    <DatePickerInput
                      value={localStartDate}
                      onChangeText={setLocalStartDate}
                      placeholder="YYYY-MM-DD"
                    />
                  </View>
                </View>

                <View style={styles.dateField}>
                  <Text style={[styles.dateLabel, { color: colors.textMuted }]}>TO:</Text>
                  <View style={{ minWidth: isCompact ? 130 : 155 }}>
                    <DatePickerInput
                      value={localEndDate}
                      onChangeText={setLocalEndDate}
                      placeholder="YYYY-MM-DD"
                    />
                  </View>
                </View>

                <Button
                  variant="outline"
                  size="sm"
                  fullWidth={false}
                  onPress={handleApplyDateRange}
                  leftIcon={<Lucide name="filter" size={12} color={colors.text} />}
                >
                  Apply Range
                </Button>
              </View>

              {/* Fixed-Layout Backend PDF Badge */}
              <View
                style={[
                  styles.backendPdfPill,
                  {
                    backgroundColor: isDark ? colors.brand[900] : colors.brand[50],
                    borderColor: isDark ? colors.brand[700] : colors.brand[200],
                  },
                ]}
              >
                <Lucide
                  name="shield"
                  size={12}
                  color={isDark ? colors.brand[300] : colors.brand[700]}
                />
                <Text
                  style={[
                    styles.backendPdfPillText,
                    { color: isDark ? colors.brand[300] : colors.brand[700] },
                  ]}
                >
                  {activeFormatOption !== undefined ? activeFormatOption.shortLabel : 'Official Backend PDF Template'}
                </Text>
              </View>

              {/* Report Format Switcher (Keep Existing Standard Format + Offer NTC Sheet Format Option) */}
              {availableFormats.length > 1 && (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 6,
                    paddingTop: 2,
                  }}
                >
                  <Text style={[styles.dateLabel, { color: colors.textMuted, marginRight: 4 }]}>
                    REPORT FORMAT:
                  </Text>
                  {availableFormats.map((fmt) => {
                    const isSelected = selectedFormat === fmt.id;
                    return (
                      <Pressable
                        key={fmt.id}
                        style={[
                          {
                            flexDirection: 'row',
                            alignItems: 'center',
                            gap: 5,
                            paddingHorizontal: 10,
                            paddingVertical: 5,
                            borderRadius: 6,
                            borderWidth: 1,
                            borderColor: isSelected
                              ? isDark
                                ? colors.brand[400]
                                : colors.brand[600]
                              : colors.border,
                            backgroundColor: isSelected
                              ? isDark
                                ? colors.brand[900]
                                : colors.brand[50]
                              : 'transparent',
                          },
                          Platform.select({ web: { cursor: 'pointer' } }),
                        ]}
                        onPress={() => setSelectedFormat(fmt.id)}
                      >
                        <Lucide
                          name={fmt.id === 'ntc-sheet' ? 'grid' : 'file-text'}
                          size={12}
                          color={
                            isSelected
                              ? isDark
                                ? colors.brand[300]
                                : colors.brand[700]
                              : colors.textMuted
                          }
                        />
                        <Text
                          style={{
                            fontSize: 11,
                            fontWeight: isSelected ? '700' : '500',
                            color: isSelected
                              ? isDark
                                ? colors.brand[300]
                                : colors.brand[700]
                              : colors.text,
                          }}
                        >
                          {fmt.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                  {report.code === 'NTC-APP-SUM-ENT' && selectedFormat === 'ntc-sheet' && (
                    <View
                      style={{
                        paddingHorizontal: 8,
                        paddingVertical: 4,
                        borderRadius: 6,
                        backgroundColor: isDark ? '#14532d' : '#dcfce7',
                        borderWidth: 1,
                        borderColor: isDark ? '#166534' : '#86efac',
                      }}
                    >
                      <Text
                        style={{
                          fontSize: 10,
                          fontWeight: '700',
                          color: isDark ? '#86efac' : '#166534',
                        }}
                      >
                        Completed Applications Only
                      </Text>
                    </View>
                  )}
                </ScrollView>
              )}

              {/* Field Office Checkbox Filter (Monitoring Only) */}
              {fieldOfficeOptions.length > 0 && onToggleFieldOffice && onSelectAllFieldOffices && (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 8,
                    paddingTop: 4,
                  }}
                >
                  <Text style={[styles.dateLabel, { color: colors.textMuted, marginRight: 2 }]}>
                    FIELD OFFICE (MONITORING):
                  </Text>
                  <Pressable
                    style={[
                      {
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 6,
                        paddingHorizontal: 10,
                        paddingVertical: 4,
                        borderRadius: 6,
                        borderWidth: 1,
                        borderColor: isAllFieldOfficesSelected
                          ? isDark
                            ? colors.brand[500]
                            : colors.brand.primary
                          : colors.border,
                        backgroundColor: isAllFieldOfficesSelected
                          ? isDark
                            ? colors.neutral[800]
                            : colors.brand.light
                          : 'transparent',
                      },
                      Platform.select({ web: { cursor: 'pointer' } }),
                    ]}
                    onPress={onSelectAllFieldOffices}
                  >
                    <View
                      style={{
                        width: 14,
                        height: 14,
                        borderRadius: 3,
                        borderWidth: 1.5,
                        borderColor: isAllFieldOfficesSelected
                          ? isDark
                            ? colors.brand[400]
                            : colors.brand.primary
                          : colors.textMuted,
                        backgroundColor: isAllFieldOfficesSelected
                          ? isDark
                            ? colors.brand[500]
                            : colors.brand.primary
                          : 'transparent',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      {isAllFieldOfficesSelected && (
                        <Lucide name="check" size={10} color="#FFFFFF" />
                      )}
                    </View>
                    <Text
                      style={{
                        fontSize: 11,
                        fontWeight: isAllFieldOfficesSelected ? '700' : '500',
                        color: isAllFieldOfficesSelected
                          ? isDark
                            ? colors.brand[400]
                            : colors.brand.primary
                          : colors.textMuted,
                      }}
                    >
                      All Field Offices
                    </Text>
                  </Pressable>

                  {fieldOfficeOptions.map((fo) => {
                    const isChecked = selectedFieldOffices.some(
                      (s) => s.toLowerCase() === fo.name.toLowerCase()
                    );
                    return (
                      <Pressable
                        key={fo.id}
                        style={[
                          {
                            flexDirection: 'row',
                            alignItems: 'center',
                            gap: 6,
                            paddingHorizontal: 10,
                            paddingVertical: 4,
                            borderRadius: 6,
                            borderWidth: 1,
                            borderColor: isChecked
                              ? isDark
                                ? colors.brand[500]
                                : colors.brand.primary
                              : colors.border,
                            backgroundColor: isChecked
                              ? isDark
                                ? colors.neutral[800]
                                : colors.brand.light
                              : 'transparent',
                          },
                          Platform.select({ web: { cursor: 'pointer' } }),
                        ]}
                        onPress={() => onToggleFieldOffice(fo.name)}
                      >
                        <View
                          style={{
                            width: 14,
                            height: 14,
                            borderRadius: 3,
                            borderWidth: 1.5,
                            borderColor: isChecked
                              ? isDark
                                ? colors.brand[400]
                                : colors.brand.primary
                              : colors.textMuted,
                            backgroundColor: isChecked
                              ? isDark
                                ? colors.brand[500]
                                : colors.brand.primary
                              : 'transparent',
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                        >
                          {isChecked && <Lucide name="check" size={10} color="#FFFFFF" />}
                        </View>
                        <Text
                          style={{
                            fontSize: 11,
                            fontWeight: isChecked ? '700' : '500',
                            color: isChecked
                              ? isDark
                                ? colors.brand[400]
                                : colors.brand.primary
                              : colors.text,
                          }}
                        >
                          {fo.name} ({fo.applicationCount})
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>
              )}

              {/* Staff Processing Role & Officer Filters (NTC-STAFF-PROC) */}
              {isStaffProcessingReport && staffProcessingData !== null && (
                <>
                  {staffProcessingData.availableRoles.length > 0 && (
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      contentContainerStyle={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 6,
                        paddingTop: 2,
                      }}
                    >
                      <Text style={[styles.dateLabel, { color: colors.textMuted, marginRight: 4 }]}>
                        ROLE:
                      </Text>
                      <Pressable
                        style={[
                          {
                            paddingHorizontal: 10,
                            paddingVertical: 4,
                            borderRadius: 6,
                            borderWidth: 1,
                            borderColor:
                              selectedRoleFilter === 'all'
                                ? isDark
                                  ? colors.brand[500]
                                  : colors.brand.primary
                                : colors.border,
                            backgroundColor:
                              selectedRoleFilter === 'all'
                                ? isDark
                                  ? colors.neutral[800]
                                  : colors.brand.light
                                : 'transparent',
                          },
                          Platform.select({ web: { cursor: 'pointer' } }),
                        ]}
                        onPress={() => {
                          setSelectedRoleFilter('all');
                          setSelectedSecondaryFilter('all');
                        }}
                      >
                        <Text
                          style={{
                            fontSize: 11,
                            fontWeight: selectedRoleFilter === 'all' ? '700' : '500',
                            color:
                              selectedRoleFilter === 'all'
                                ? isDark
                                  ? colors.brand[400]
                                  : colors.brand.primary
                                : colors.textMuted,
                          }}
                        >
                          All Roles
                        </Text>
                      </Pressable>
                      {staffProcessingData.availableRoles.map((roleOpt) => {
                        const isActive = selectedRoleFilter === roleOpt;
                        return (
                          <Pressable
                            key={roleOpt}
                            style={[
                              {
                                paddingHorizontal: 10,
                                paddingVertical: 4,
                                borderRadius: 6,
                                borderWidth: 1,
                                borderColor: isActive
                                  ? isDark
                                    ? colors.brand[500]
                                    : colors.brand.primary
                                  : colors.border,
                                backgroundColor: isActive
                                  ? isDark
                                    ? colors.neutral[800]
                                    : colors.brand.light
                                  : 'transparent',
                              },
                              Platform.select({ web: { cursor: 'pointer' } }),
                            ]}
                            onPress={() => {
                              setSelectedRoleFilter(roleOpt);
                              setSelectedSecondaryFilter('all');
                            }}
                          >
                            <Text
                              style={{
                                fontSize: 11,
                                fontWeight: isActive ? '700' : '500',
                                color: isActive
                                  ? isDark
                                    ? colors.brand[400]
                                    : colors.brand.primary
                                  : colors.textMuted,
                              }}
                            >
                              {roleOpt}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </ScrollView>
                  )}

                  {staffProcessingData.availableOfficers.length > 0 && (
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      contentContainerStyle={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 6,
                        paddingTop: 2,
                      }}
                    >
                      <Text style={[styles.dateLabel, { color: colors.textMuted, marginRight: 4 }]}>
                        OFFICER:
                      </Text>
                      <Pressable
                        style={[
                          {
                            paddingHorizontal: 10,
                            paddingVertical: 4,
                            borderRadius: 6,
                            borderWidth: 1,
                            borderColor:
                              selectedSecondaryFilter === 'all'
                                ? isDark
                                  ? colors.brand[500]
                                  : colors.brand.primary
                                : colors.border,
                            backgroundColor:
                              selectedSecondaryFilter === 'all'
                                ? isDark
                                  ? colors.neutral[800]
                                  : colors.brand.light
                                : 'transparent',
                          },
                          Platform.select({ web: { cursor: 'pointer' } }),
                        ]}
                        onPress={() => setSelectedSecondaryFilter('all')}
                      >
                        <Text
                          style={{
                            fontSize: 11,
                            fontWeight: selectedSecondaryFilter === 'all' ? '700' : '500',
                            color:
                              selectedSecondaryFilter === 'all'
                                ? isDark
                                  ? colors.brand[400]
                                  : colors.brand.primary
                                : colors.textMuted,
                          }}
                        >
                          All Officers ({staffProcessingData.officers.length})
                        </Text>
                      </Pressable>
                      {staffProcessingData.availableOfficers
                        .filter(
                          (o) =>
                            selectedRoleFilter === 'all' ||
                            o.roleName.toLowerCase() === selectedRoleFilter.toLowerCase()
                        )
                        .map((officer) => {
                          const optVal = officer.userId ?? officer.fullName;
                          const isActive = selectedSecondaryFilter === optVal;
                          return (
                            <Pressable
                              key={optVal}
                              style={[
                                {
                                  paddingHorizontal: 10,
                                  paddingVertical: 4,
                                  borderRadius: 6,
                                  borderWidth: 1,
                                  borderColor: isActive
                                    ? isDark
                                      ? colors.brand[500]
                                      : colors.brand.primary
                                    : colors.border,
                                  backgroundColor: isActive
                                    ? isDark
                                      ? colors.neutral[800]
                                      : colors.brand.light
                                    : 'transparent',
                                },
                                Platform.select({ web: { cursor: 'pointer' } }),
                              ]}
                              onPress={() => setSelectedSecondaryFilter(optVal)}
                            >
                              <Text
                                style={{
                                  fontSize: 11,
                                  fontWeight: isActive ? '700' : '500',
                                  color: isActive
                                    ? isDark
                                      ? colors.brand[400]
                                      : colors.brand.primary
                                    : colors.textMuted,
                                }}
                              >
                                {officer.fullName}
                              </Text>
                            </Pressable>
                          );
                        })}
                    </ScrollView>
                  )}
                </>
              )}

              {/* Expired & Expiring Licenses / Permits / Certificates Filters (NTC-EXP-AUTH) */}
              {isExpiringAuthReport && (
                <>
                  {/* Expiry Window Row */}
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 6,
                      paddingTop: 2,
                    }}
                  >
                    <Text style={[styles.dateLabel, { color: colors.textMuted, marginRight: 4 }]}>
                      EXPIRY:
                    </Text>
                    {EXPIRY_FILTER_OPTIONS.map((opt) => {
                      const isActive = selectedExpiryStatus === opt.id;
                      return (
                        <Pressable
                          key={opt.id}
                          style={[
                            {
                              paddingHorizontal: 10,
                              paddingVertical: 4,
                              borderRadius: 16,
                              borderWidth: 1,
                              borderColor: isActive
                                ? isDark
                                  ? colors.brand[500]
                                  : colors.brand.primary
                                : colors.border,
                              backgroundColor: isActive
                                ? isDark
                                  ? colors.neutral[800]
                                  : colors.brand.light
                                : 'transparent',
                            },
                            Platform.select({ web: { cursor: 'pointer' } }),
                          ]}
                          onPress={() => setSelectedExpiryStatus(opt.id)}
                        >
                          <Text
                            style={{
                              fontSize: 11,
                              fontWeight: isActive ? '700' : '500',
                              color: isActive
                                ? isDark
                                  ? colors.brand[400]
                                  : colors.brand.primary
                                : colors.textMuted,
                            }}
                          >
                            {opt.label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </ScrollView>

                  {/* Document Type Row */}
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 6,
                      paddingTop: 2,
                    }}
                  >
                    <Text style={[styles.dateLabel, { color: colors.textMuted, marginRight: 4 }]}>
                      DOCUMENT TYPE:
                    </Text>
                    {[
                      'all',
                      ...(expiringAuthData !== null && expiringAuthData.availableDocumentTypes.length > 0
                        ? expiringAuthData.availableDocumentTypes
                        : ['License', 'Permit', 'Certificate', 'Accreditation']),
                    ].map((docOpt) => {
                      const isActive = selectedDocumentType === docOpt;
                      return (
                        <Pressable
                          key={docOpt}
                          style={[
                            {
                              paddingHorizontal: 10,
                              paddingVertical: 4,
                              borderRadius: 16,
                              borderWidth: 1,
                              borderColor: isActive
                                ? isDark
                                  ? colors.brand[500]
                                  : colors.brand.primary
                                : colors.border,
                              backgroundColor: isActive
                                ? isDark
                                  ? colors.neutral[800]
                                  : colors.brand.light
                                : 'transparent',
                            },
                            Platform.select({ web: { cursor: 'pointer' } }),
                          ]}
                          onPress={() => setSelectedDocumentType(docOpt)}
                        >
                          <Text
                            style={{
                              fontSize: 11,
                              fontWeight: isActive ? '700' : '500',
                              color: isActive
                                ? isDark
                                  ? colors.brand[400]
                                  : colors.brand.primary
                                : colors.textMuted,
                            }}
                          >
                            {docOpt === 'all' ? 'All Types' : docOpt}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </ScrollView>

                  {/* Application / Service Row */}
                  {expiringAuthData !== null && expiringAuthData.availableServices.length > 0 && (
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      contentContainerStyle={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 6,
                        paddingTop: 2,
                      }}
                    >
                      <Text style={[styles.dateLabel, { color: colors.textMuted, marginRight: 4 }]}>
                        APPLICATION:
                      </Text>
                      {['all', ...expiringAuthData.availableServices].map((svcOpt) => {
                        const isActive = selectedSecondaryFilter === svcOpt;
                        return (
                          <Pressable
                            key={svcOpt}
                            style={[
                              {
                                paddingHorizontal: 10,
                                paddingVertical: 4,
                                borderRadius: 16,
                                borderWidth: 1,
                                borderColor: isActive
                                  ? isDark
                                    ? colors.brand[500]
                                    : colors.brand.primary
                                  : colors.border,
                                backgroundColor: isActive
                                  ? isDark
                                    ? colors.neutral[800]
                                    : colors.brand.light
                                  : 'transparent',
                              },
                              Platform.select({ web: { cursor: 'pointer' } }),
                            ]}
                            onPress={() => setSelectedSecondaryFilter(svcOpt)}
                          >
                            <Text
                              style={{
                                fontSize: 11,
                                fontWeight: isActive ? '700' : '500',
                                color: isActive
                                  ? isDark
                                    ? colors.brand[400]
                                    : colors.brand.primary
                                  : colors.textMuted,
                              }}
                            >
                              {svcOpt === 'all' ? 'All Applications' : svcOpt}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </ScrollView>
                  )}

                  {/* Renewal Status Row */}
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 6,
                      paddingTop: 2,
                    }}
                  >
                    <Text style={[styles.dateLabel, { color: colors.textMuted, marginRight: 4 }]}>
                      RENEWAL:
                    </Text>
                    {RENEWAL_FILTER_OPTIONS.map((opt) => {
                      const isActive = selectedRenewalStatus === opt.id;
                      return (
                        <Pressable
                          key={opt.id}
                          style={[
                            {
                              paddingHorizontal: 10,
                              paddingVertical: 4,
                              borderRadius: 16,
                              borderWidth: 1,
                              borderColor: isActive
                                ? isDark
                                  ? colors.brand[500]
                                  : colors.brand.primary
                                : colors.border,
                              backgroundColor: isActive
                                ? isDark
                                  ? colors.neutral[800]
                                  : colors.brand.light
                                : 'transparent',
                            },
                            Platform.select({ web: { cursor: 'pointer' } }),
                          ]}
                          onPress={() => setSelectedRenewalStatus(opt.id)}
                        >
                          <Text
                            style={{
                              fontSize: 11,
                              fontWeight: isActive ? '700' : '500',
                              color: isActive
                                ? isDark
                                  ? colors.brand[400]
                                  : colors.brand.primary
                                : colors.textMuted,
                            }}
                          >
                            {opt.label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </ScrollView>
                </>
              )}

              {/* Statement of Account (SOA) Filters (NTC-SOA-REG) */}
              {isSoaReport && (
                <>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 6,
                      paddingTop: 2,
                    }}
                  >
                    <Text style={[styles.dateLabel, { color: colors.textMuted, marginRight: 4 }]}>
                      SOA STATUS:
                    </Text>
                    {SOA_STATUS_OPTIONS.map((opt) => {
                      const isActive = selectedSoaStatus === opt.id;
                      return (
                        <Pressable
                          key={opt.id}
                          style={[
                            {
                              paddingHorizontal: 10,
                              paddingVertical: 4,
                              borderRadius: 16,
                              borderWidth: 1,
                              borderColor: isActive
                                ? isDark
                                  ? colors.brand[500]
                                  : colors.brand.primary
                                : colors.border,
                              backgroundColor: isActive
                                ? isDark
                                  ? colors.neutral[800]
                                  : colors.brand.light
                                : 'transparent',
                            },
                            Platform.select({ web: { cursor: 'pointer' } }),
                          ]}
                          onPress={() => setSelectedSoaStatus(opt.id)}
                        >
                          <Text
                            style={{
                              fontSize: 11,
                              fontWeight: isActive ? '700' : '500',
                              color: isActive
                                ? isDark
                                  ? colors.brand[400]
                                  : colors.brand.primary
                                : colors.textMuted,
                            }}
                          >
                            {opt.label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </ScrollView>

                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 6,
                      paddingTop: 2,
                    }}
                  >
                    <Text style={[styles.dateLabel, { color: colors.textMuted, marginRight: 4 }]}>
                      INTENT:
                    </Text>
                    {FILING_INTENT_OPTIONS.map((opt) => {
                      const isActive = selectedFilingIntent === opt.id;
                      return (
                        <Pressable
                          key={opt.id}
                          style={[
                            {
                              paddingHorizontal: 10,
                              paddingVertical: 4,
                              borderRadius: 16,
                              borderWidth: 1,
                              borderColor: isActive
                                ? isDark
                                  ? colors.brand[500]
                                  : colors.brand.primary
                                : colors.border,
                              backgroundColor: isActive
                                ? isDark
                                  ? colors.neutral[800]
                                  : colors.brand.light
                                : 'transparent',
                            },
                            Platform.select({ web: { cursor: 'pointer' } }),
                          ]}
                          onPress={() => setSelectedFilingIntent(opt.id)}
                        >
                          <Text
                            style={{
                              fontSize: 11,
                              fontWeight: isActive ? '700' : '500',
                              color: isActive
                                ? isDark
                                  ? colors.brand[400]
                                  : colors.brand.primary
                                : colors.textMuted,
                            }}
                          >
                            {opt.label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </ScrollView>

                  {soaReportData !== null && soaReportData.availableServices.length > 0 && (
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      contentContainerStyle={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 6,
                        paddingTop: 2,
                      }}
                    >
                      <Text style={[styles.dateLabel, { color: colors.textMuted, marginRight: 4 }]}>
                        SERVICE:
                      </Text>
                      {['all', ...soaReportData.availableServices].map((svcOpt) => {
                        const isActive = selectedSecondaryFilter === svcOpt;
                        return (
                          <Pressable
                            key={svcOpt}
                            style={[
                              {
                                paddingHorizontal: 10,
                                paddingVertical: 4,
                                borderRadius: 16,
                                borderWidth: 1,
                                borderColor: isActive
                                  ? isDark
                                    ? colors.brand[500]
                                    : colors.brand.primary
                                  : colors.border,
                                backgroundColor: isActive
                                  ? isDark
                                    ? colors.neutral[800]
                                    : colors.brand.light
                                  : 'transparent',
                              },
                              Platform.select({ web: { cursor: 'pointer' } }),
                            ]}
                            onPress={() => setSelectedSecondaryFilter(svcOpt)}
                          >
                            <Text
                              style={{
                                fontSize: 11,
                                fontWeight: isActive ? '700' : '500',
                                color: isActive
                                  ? isDark
                                    ? colors.brand[400]
                                    : colors.brand.primary
                                  : colors.textMuted,
                              }}
                            >
                              {svcOpt === 'all' ? 'All Services' : svcOpt}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </ScrollView>
                  )}
                </>
              )}

              {/* Order of Payment (OP) Filters (NTC-OP-REG) */}
              {isOpReport && (
                <>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 6,
                      paddingTop: 2,
                    }}
                  >
                    <Text style={[styles.dateLabel, { color: colors.textMuted, marginRight: 4 }]}>
                      OP STATUS:
                    </Text>
                    {OP_STATUS_OPTIONS.map((opt) => {
                      const isActive = selectedOpStatus === opt.id;
                      return (
                        <Pressable
                          key={opt.id}
                          style={[
                            {
                              paddingHorizontal: 10,
                              paddingVertical: 4,
                              borderRadius: 16,
                              borderWidth: 1,
                              borderColor: isActive
                                ? isDark
                                  ? colors.brand[500]
                                  : colors.brand.primary
                                : colors.border,
                              backgroundColor: isActive
                                ? isDark
                                  ? colors.neutral[800]
                                  : colors.brand.light
                                : 'transparent',
                            },
                            Platform.select({ web: { cursor: 'pointer' } }),
                          ]}
                          onPress={() => setSelectedOpStatus(opt.id)}
                        >
                          <Text
                            style={{
                              fontSize: 11,
                              fontWeight: isActive ? '700' : '500',
                              color: isActive
                                ? isDark
                                  ? colors.brand[400]
                                  : colors.brand.primary
                                : colors.textMuted,
                            }}
                          >
                            {opt.label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </ScrollView>

                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 6,
                      paddingTop: 2,
                    }}
                  >
                    <Text style={[styles.dateLabel, { color: colors.textMuted, marginRight: 4 }]}>
                      METHOD:
                    </Text>
                    {PAYMENT_METHOD_OPTIONS.map((opt) => {
                      const isActive = selectedPaymentMethod === opt.id;
                      return (
                        <Pressable
                          key={opt.id}
                          style={[
                            {
                              paddingHorizontal: 10,
                              paddingVertical: 4,
                              borderRadius: 16,
                              borderWidth: 1,
                              borderColor: isActive
                                ? isDark
                                  ? colors.brand[500]
                                  : colors.brand.primary
                                : colors.border,
                              backgroundColor: isActive
                                ? isDark
                                  ? colors.neutral[800]
                                  : colors.brand.light
                                : 'transparent',
                            },
                            Platform.select({ web: { cursor: 'pointer' } }),
                          ]}
                          onPress={() => setSelectedPaymentMethod(opt.id)}
                        >
                          <Text
                            style={{
                              fontSize: 11,
                              fontWeight: isActive ? '700' : '500',
                              color: isActive
                                ? isDark
                                  ? colors.brand[400]
                                  : colors.brand.primary
                                : colors.textMuted,
                            }}
                          >
                            {opt.label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </ScrollView>

                  {opReportData !== null && opReportData.availableServices.length > 0 && (
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      contentContainerStyle={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 6,
                        paddingTop: 2,
                      }}
                    >
                      <Text style={[styles.dateLabel, { color: colors.textMuted, marginRight: 4 }]}>
                        SERVICE:
                      </Text>
                      {['all', ...opReportData.availableServices].map((svcOpt) => {
                        const isActive = selectedSecondaryFilter === svcOpt;
                        return (
                          <Pressable
                            key={svcOpt}
                            style={[
                              {
                                paddingHorizontal: 10,
                                paddingVertical: 4,
                                borderRadius: 16,
                                borderWidth: 1,
                                borderColor: isActive
                                  ? isDark
                                    ? colors.brand[500]
                                    : colors.brand.primary
                                  : colors.border,
                                backgroundColor: isActive
                                  ? isDark
                                    ? colors.neutral[800]
                                    : colors.brand.light
                                  : 'transparent',
                              },
                              Platform.select({ web: { cursor: 'pointer' } }),
                            ]}
                            onPress={() => setSelectedSecondaryFilter(svcOpt)}
                          >
                            <Text
                              style={{
                                fontSize: 11,
                                fontWeight: isActive ? '700' : '500',
                                color: isActive
                                  ? isDark
                                    ? colors.brand[400]
                                    : colors.brand.primary
                                  : colors.textMuted,
                              }}
                            >
                              {svcOpt === 'all' ? 'All Services' : svcOpt}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </ScrollView>
                  )}
                </>
              )}

              {/* Secondary Report-Specific Filter (Evaluator / Service / Entity / Exam Class) */}
              {secondaryFilterOptions.length > 0 && (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 6,
                    paddingTop: 2,
                  }}
                >
                  <Text style={[styles.dateLabel, { color: colors.textMuted, marginRight: 4 }]}>
                    {report.code === 'NTC-APP-SUM-EVAL'
                      ? 'EVALUATOR:'
                      : report.code === 'NTC-APP-SUM-SVC'
                        ? 'SERVICE:'
                        : report.code === 'NTC-APP-SUM-ENT'
                          ? 'ENTITY:'
                          : report.code === 'ARTA-CSM-EXT'
                            ? 'SURVEY SCOPE:'
                            : 'EXAM CLASS:'}
                  </Text>
                  <Pressable
                    style={[
                      {
                        paddingHorizontal: 10,
                        paddingVertical: 4,
                        borderRadius: 6,
                        borderWidth: 1,
                        borderColor:
                          selectedSecondaryFilter === 'all'
                            ? isDark
                              ? colors.brand[500]
                              : colors.brand.primary
                            : colors.border,
                        backgroundColor:
                          selectedSecondaryFilter === 'all'
                            ? isDark
                              ? colors.neutral[800]
                              : colors.brand.light
                            : 'transparent',
                      },
                      Platform.select({ web: { cursor: 'pointer' } }),
                    ]}
                    onPress={() => setSelectedSecondaryFilter('all')}
                  >
                    <Text
                      style={{
                        fontSize: 11,
                        fontWeight: selectedSecondaryFilter === 'all' ? '700' : '500',
                        color:
                          selectedSecondaryFilter === 'all'
                            ? isDark
                              ? colors.brand[500]
                              : colors.brand.primary
                            : colors.textMuted,
                      }}
                    >
                      All ({isCsmReport ? dateFilteredFeedback.length : dateFilteredApps.length})
                    </Text>
                  </Pressable>
                  {secondaryFilterOptions.map((opt) => {
                    const isActive = selectedSecondaryFilter === opt;
                    return (
                      <Pressable
                        key={opt}
                        style={[
                          {
                            paddingHorizontal: 10,
                            paddingVertical: 4,
                            borderRadius: 6,
                            borderWidth: 1,
                            borderColor: isActive
                              ? isDark
                                ? colors.brand[500]
                                : colors.brand.primary
                              : colors.border,
                            backgroundColor: isActive
                              ? isDark
                                ? colors.neutral[800]
                                : colors.brand.light
                              : 'transparent',
                          },
                          Platform.select({ web: { cursor: 'pointer' } }),
                        ]}
                        onPress={() => setSelectedSecondaryFilter(opt)}
                      >
                        <Text
                          style={{
                            fontSize: 11,
                            fontWeight: isActive ? '700' : '500',
                            color: isActive
                              ? isDark
                                ? colors.brand[500]
                                : colors.brand.primary
                              : colors.textMuted,
                          }}
                        >
                          {opt === 'csm-only'
                            ? 'CSM Surveys Only'
                            : opt === 'online'
                              ? 'Online'
                              : opt === 'walk-in'
                                ? 'Walk-In'
                                : opt}
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>
              )}

              {/* Optional Service Type Filter (Row 14: Application Summary Report by Service) */}
              {report.code === 'NTC-APP-SUM-SVC' && serviceTypeOptions.length > 0 && (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 6,
                    paddingTop: 2,
                  }}
                >
                  <Text style={[styles.dateLabel, { color: colors.textMuted, marginRight: 4 }]}>
                    SERVICE TYPE (OPTIONAL):
                  </Text>
                  <Pressable
                    style={[
                      {
                        paddingHorizontal: 10,
                        paddingVertical: 4,
                        borderRadius: 6,
                        borderWidth: 1,
                        borderColor:
                          selectedServiceTypeFilter === 'all'
                            ? isDark
                              ? colors.brand[500]
                              : colors.brand.primary
                            : colors.border,
                        backgroundColor:
                          selectedServiceTypeFilter === 'all'
                            ? isDark
                              ? colors.neutral[800]
                              : colors.brand.light
                            : 'transparent',
                      },
                      Platform.select({ web: { cursor: 'pointer' } }),
                    ]}
                    onPress={() => setSelectedServiceTypeFilter('all')}
                  >
                    <Text
                      style={{
                        fontSize: 11,
                        fontWeight: selectedServiceTypeFilter === 'all' ? '700' : '500',
                        color:
                          selectedServiceTypeFilter === 'all'
                            ? isDark
                              ? colors.brand[500]
                              : colors.brand.primary
                            : colors.textMuted,
                      }}
                    >
                      All Types
                    </Text>
                  </Pressable>
                  {serviceTypeOptions.map((opt) => {
                    const isActive = selectedServiceTypeFilter === opt;
                    return (
                      <Pressable
                        key={opt}
                        style={[
                          {
                            paddingHorizontal: 10,
                            paddingVertical: 4,
                            borderRadius: 6,
                            borderWidth: 1,
                            borderColor: isActive
                              ? isDark
                                ? colors.brand[500]
                                : colors.brand.primary
                              : colors.border,
                            backgroundColor: isActive
                              ? isDark
                                ? colors.neutral[800]
                                : colors.brand.light
                              : 'transparent',
                          },
                          Platform.select({ web: { cursor: 'pointer' } }),
                        ]}
                        onPress={() => setSelectedServiceTypeFilter(opt)}
                      >
                        <Text
                          style={{
                            fontSize: 11,
                            fontWeight: isActive ? '700' : '500',
                            color: isActive
                              ? isDark
                                ? colors.brand[500]
                                : colors.brand.primary
                              : colors.textMuted,
                          }}
                        >
                          {opt === 'csm-only'
                            ? 'CSM Surveys Only'
                            : opt === 'online'
                              ? 'Online'
                              : opt === 'walk-in'
                                ? 'Walk-In'
                                : opt}
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>
              )}
            </View>
          )}

          {/* Document Preview Body — Exclusively Fixed-Layout Backend PDF */}
          <View
            style={[
              styles.documentPreviewContainer,
              {
                minHeight: isMobile ? 460 : 660,
                backgroundColor: isDark ? colors.neutral[900] : '#F8FAFC',
              },
            ]}
          >
            {Platform.OS === 'web' ? (
              <View style={{ flex: 1, minHeight: isMobile ? 460 : 660, padding: isMobile ? SPACING[8] : SPACING[12] }}>
                {isLoadingPdf ? (
                  <View
                    style={[
                      styles.stateCard,
                      {
                        minHeight: isMobile ? 420 : 620,
                        backgroundColor: isDark ? colors.neutral[900] : '#ffffff',
                        borderColor: isDark ? colors.neutral[800] : colors.neutral[200],
                      },
                    ]}
                  >
                    <View style={styles.stateInnerContent}>
                      <EdgeCircleSpinner />
                      <Text
                        style={[
                          styles.stateTitle,
                          { color: isDark ? colors.neutral[100] : colors.neutral[900] },
                        ]}
                      >
                        Loading {report.title}...
                      </Text>
                    </View>
                  </View>
                ) : pdfError !== null ? (
                  <View
                    style={[
                      styles.stateCard,
                      {
                        minHeight: isMobile ? 420 : 620,
                        backgroundColor: isDark ? colors.neutral[900] : '#fef2f2',
                        borderColor: isDark ? '#7f1d1d' : '#fecaca',
                      },
                    ]}
                  >
                    <View style={styles.stateInnerContent}>
                      <Lucide name="alert-triangle" size={36} color="#DC2626" />
                      <Text
                        style={[
                          styles.stateTitle,
                          { color: isDark ? '#fca5a5' : '#991b1b' },
                        ]}
                      >
                        Unable to Load Official {report.code} PDF
                      </Text>
                      <Text
                        style={[
                          styles.stateDesc,
                          { color: isDark ? colors.neutral[400] : colors.neutral[600] },
                        ]}
                      >
                        {pdfError}
                      </Text>
                      <View style={styles.errorActionsRow}>
                        <Pressable
                          onPress={() => setReloadKey((k) => k + 1)}
                          style={[
                            styles.retryBtn,
                            { backgroundColor: isDark ? colors.brand[600] : colors.brand[700] },
                            Platform.select({ web: { cursor: 'pointer' } }),
                          ]}
                        >
                          <Lucide name="refresh-cw" size={14} color={COLORS.neutral.white} />
                          <Text style={styles.retryBtnText}>Retry Loading</Text>
                        </Pressable>
                        <Pressable
                          onPress={() => void handleDownloadPdf()}
                          style={[
                            styles.retryBtn,
                            {
                              backgroundColor: isDark ? colors.neutral[800] : colors.neutral[200],
                            },
                            Platform.select({ web: { cursor: 'pointer' } }),
                          ]}
                        >
                          <Lucide
                            name="download"
                            size={14}
                            color={isDark ? colors.neutral[100] : colors.neutral[800]}
                          />
                          <Text
                            style={[
                              styles.retryBtnText,
                              { color: isDark ? colors.neutral[100] : colors.neutral[800] },
                            ]}
                          >
                            Download Directly
                          </Text>
                        </Pressable>
                      </View>
                    </View>
                  </View>
                ) : pdfBlobUrl !== null ? (
                  React.createElement('iframe', {
                    src: pdfBlobUrl,
                    style: {
                      width: '100%',
                      height: '100%',
                      minHeight: isMobile ? '460px' : '660px',
                      border: 'none',
                      borderRadius: '8px',
                      backgroundColor: isDark ? '#1e293b' : '#525659',
                    },
                    title: `${report.title} Official PDF`,
                  })
                ) : null}
              </View>
            ) : (
              /* Native mobile view: clean summary card with direct backend PDF Open & Download */
              <ScrollView
                style={styles.modalBody}
                contentContainerStyle={styles.modalBodyScroll}
                showsVerticalScrollIndicator={false}
              >
                <View
                  style={[
                    styles.govHeaderBanner,
                    {
                      backgroundColor: isDark ? colors.neutral[900] : '#F8FAFC',
                      borderColor: colors.border,
                    },
                  ]}
                >
                  <Text style={[styles.govRepText, { color: colors.textMuted }]}>
                    REPUBLIC OF THE PHILIPPINES • OFFICE OF THE PRESIDENT
                  </Text>
                  <Text style={[styles.govAgencyText, { color: colors.text }]}>
                    NATIONAL TELECOMMUNICATIONS COMMISSION
                  </Text>
                  <Text
                    style={[
                      styles.govTenantText,
                      { color: isDark ? colors.brand[500] : colors.brand.primary },
                    ]}
                  >
                    {tenantName}
                  </Text>
                </View>

                <View
                  style={[
                    styles.infoCard,
                    {
                      backgroundColor: isDark ? colors.neutral[900] : colors.neutral[50],
                      borderColor: colors.border,
                    },
                  ]}
                >
                  <Text style={[styles.infoVal, { color: colors.text, textAlign: 'center' }]}>
                    Official backend PDF ready ({totalApps} applications • ₱
                    {totalRevenue.toLocaleString('en-US', { maximumFractionDigits: 0 })} collections).
                  </Text>
                  <View style={styles.nativeActionRow}>
                    <Pressable
                      onPress={() => void handlePrint()}
                      style={[
                        styles.retryBtn,
                        { backgroundColor: isDark ? colors.brand[600] : colors.brand[700] },
                      ]}
                    >
                      <Lucide name="external-link" size={14} color={COLORS.neutral.white} />
                      <Text style={styles.retryBtnText}>Open Official PDF</Text>
                    </Pressable>
                    <Pressable
                      onPress={() => void handleDownloadPdf()}
                      style={[
                        styles.retryBtn,
                        {
                          backgroundColor: isDark ? colors.neutral[800] : colors.neutral[200],
                        },
                      ]}
                    >
                      <Lucide
                        name="download"
                        size={14}
                        color={isDark ? colors.neutral[100] : colors.neutral[800]}
                      />
                      <Text
                        style={[
                          styles.retryBtnText,
                          { color: isDark ? colors.neutral[100] : colors.neutral[800] },
                        ]}
                      >
                        Download PDF
                      </Text>
                    </Pressable>
                  </View>
                </View>
              </ScrollView>
            )}
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.65)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalContent: {
    maxWidth: 1340,
    borderRadius: RADIUS.dialog,
    borderWidth: 1,
    overflow: 'hidden',
    alignSelf: 'center',
    flex: 1,
  },
  modalHeaderRightActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[8],
    flexShrink: 0,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: 1,
    position: 'relative',
    zIndex: 40,
    gap: SPACING[8],
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[10],
    flex: 1,
    minWidth: 0,
  },
  iconCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  titleBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[8],
    flexWrap: 'nowrap',
  },
  codeBadge: {
    paddingHorizontal: SPACING[8],
    paddingVertical: 2,
    borderRadius: RADIUS.xs,
    borderWidth: 1,
    flexShrink: 0,
  },
  codeBadgeText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 10.5,
    fontWeight: TYPOGRAPHY.weights.bold,
  },
  headerTitleColumn: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  modalTitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontWeight: TYPOGRAPHY.weights.bold,
    flex: 1,
  },
  modalSubtitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
  },
  downloadHeaderBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
  },
  downloadHeaderBtnText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    fontWeight: TYPOGRAPHY.weights.semibold,
  },
  printHeaderBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 8,
    borderRadius: RADIUS.sm,
  },
  printHeaderBtnText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: '#FFFFFF',
  },
  menuTriggerBtn: {
    width: 34,
    height: 34,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeIconBtn: {
    padding: SPACING[6],
    borderRadius: RADIUS.circle,
  },
  dropdownMenu: {
    position: 'absolute',
    top: 56,
    width: 280,
    borderRadius: RADIUS.card,
    borderWidth: 1,
    paddingVertical: 6,
    zIndex: 999,
    ...SHADOWS.modal,
  },
  dropdownSectionHeader: {
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  dropdownSectionTitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 10,
    fontWeight: TYPOGRAPHY.weights.bold,
    letterSpacing: 0.6,
  },
  dropdownMenuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  dropdownMenuTextContainer: {
    flex: 1,
    gap: 1,
  },
  dropdownMenuItemText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    fontWeight: TYPOGRAPHY.weights.semibold,
  },
  dropdownMenuItemSubtext: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 10.5,
  },
  dropdownDivider: {
    height: 1,
    marginVertical: 4,
  },
  mobileQuickBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[8],
    paddingHorizontal: SPACING[12],
    paddingVertical: SPACING[8],
    borderBottomWidth: 1,
  },
  mobileQuickBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: RADIUS.sm,
  },
  mobileQuickBtnPrimaryText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: '#FFFFFF',
  },
  mobileQuickBtnSecondaryText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    fontWeight: TYPOGRAPHY.weights.semibold,
  },
  backendPdfPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: RADIUS.circle,
    borderWidth: 1,
  },
  backendPdfPillText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    fontWeight: TYPOGRAPHY.weights.semibold,
  },
  documentPreviewContainer: {
    flex: 1,
  },
  stateCard: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: RADIUS.card,
    borderWidth: 1,
    padding: SPACING[24],
  },
  stateInnerContent: {
    width: '100%',
    maxWidth: 460,
    alignItems: 'center',
    gap: SPACING[12],
  },
  stateIconCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  stateTitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 16,
    fontWeight: '700',
    textAlign: 'center',
  },
  stateDesc: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    textAlign: 'center',
    lineHeight: 18,
  },
  contextPill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: RADIUS.circle,
    borderWidth: 1,
  },
  errorActionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 10,
    marginTop: 8,
  },
  retryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: RADIUS.sm,
  },
  retryBtnText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: '#FFFFFF',
  },
  filterBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: SPACING[10],
    borderBottomWidth: 1,
    flexWrap: 'wrap',
    gap: SPACING[10],
  },
  tenantBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[6],
  },
  tenantBadgeText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    fontWeight: TYPOGRAPHY.weights.bold,
  },
  datePickerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[8],
    flexWrap: 'wrap',
  },
  dateField: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[4],
  },
  dateLabel: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 10,
    fontWeight: TYPOGRAPHY.weights.bold,
  },
  modalBody: {
    flex: 1,
  },
  modalBodyScroll: {
    padding: SPACING[20],
    gap: SPACING[16],
  },
  govHeaderBanner: {
    padding: SPACING[12],
    borderRadius: RADIUS.card,
    borderWidth: 1,
    alignItems: 'center',
    gap: 3,
  },
  govRepText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 10,
    fontWeight: TYPOGRAPHY.weights.bold,
    letterSpacing: 0.8,
  },
  govAgencyText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 14,
    fontWeight: TYPOGRAPHY.weights.bold,
    letterSpacing: 0.3,
  },
  govTenantText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    fontWeight: TYPOGRAPHY.weights.semibold,
  },
  infoCard: {
    padding: SPACING[16],
    borderRadius: RADIUS.card,
    borderWidth: 1,
    gap: 12,
  },
  infoVal: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    lineHeight: 18,
  },
  nativeActionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 10,
  },
});
