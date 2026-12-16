import { useState, useMemo, useCallback, useEffect } from 'react';
import { mutate as globalMutate } from 'swr';
import {
  usePendingPayments,
  useOrBooklets,
  useNextAvailableOrNumber,
  useOfficialReceipts,
  useUndepositedReceipts,
  useAgencyBankAccounts,
  useBankDeposits,
  useCashierRcdReport,
  useCancelledOrReport,
  mutateApplications,
  matchesSwrKeyPrefix,
  resolveEffectiveTenantId,
  PendingPaymentDto,
  OrBookletDto,
  OfficialReceiptDto,
  AgencyBankAccountDto,
  BankDepositDto,
  ReceiptStatus,
  PaymentMethod,
} from '@edge/api';
import { useAuthContext } from '../../auth/context/AuthContext';
import {
  consumeRequestedReceiptTab,
  subscribeReceiptTab,
} from '../../shell/utils/globalSearchRegistry';

export type ReceiptTab = 'pending_payments' | 'receipts' | 'booklets' | 'deposits' | 'accounts' | 'reports';

function isReceiptStatus(value: string): value is ReceiptStatus {
  return value === 'Issued' || value === 'Deposited' || value === 'Cancelled';
}

function isPaymentMethod(value: string): value is PaymentMethod {
  return value === 'Cash' || value === 'Check' || value === 'Online';
}

export interface UseReceiptsStateOptions {
  hasAccess?: boolean;
  canViewReceiptsTab?: boolean;
  canViewBookletsTab?: boolean;
  canViewDepositsTab?: boolean;
  canViewAccountsTab?: boolean;
  canViewReportsTab?: boolean;
}

export function useReceiptsState(options: UseReceiptsStateOptions | boolean = true) {
  const normalizedOptions: UseReceiptsStateOptions =
    typeof options === 'boolean'
      ? {
          hasAccess: options,
          canViewReceiptsTab: options,
          canViewBookletsTab: options,
          canViewDepositsTab: options,
          canViewAccountsTab: options,
          canViewReportsTab: options,
        }
      : options;

  const hasAccess = normalizedOptions.hasAccess ?? true;
  const canViewReceiptsTab = hasAccess && (normalizedOptions.canViewReceiptsTab ?? true);
  const canViewBookletsTab = hasAccess && (normalizedOptions.canViewBookletsTab ?? true);
  const canViewDepositsTab = hasAccess && (normalizedOptions.canViewDepositsTab ?? true);
  const canViewAccountsTab = hasAccess && (normalizedOptions.canViewAccountsTab ?? true);
  const canViewReportsTab = hasAccess && (normalizedOptions.canViewReportsTab ?? true);

  const { user } = useAuthContext();
  const resolvedTenantId = resolveEffectiveTenantId(user?.tenantId) ?? '';
  const tenantId = hasAccess ? resolvedTenantId : '';
  const tenantName = user?.tenantName ?? 'Regional Office';
  const userName =
    user !== null && user !== undefined
      ? [user.firstName, user.lastName].filter((part): part is string => typeof part === 'string' && part.trim().length > 0).join(' ') || user.email
      : null;
  const currentUserId = user?.id ?? user?.email ?? null;

  const initialTab: ReceiptTab = canViewReceiptsTab
    ? 'receipts'
    : canViewBookletsTab
    ? 'booklets'
    : canViewDepositsTab
    ? 'deposits'
    : canViewAccountsTab
    ? 'accounts'
    : canViewReportsTab
    ? 'reports'
    : 'receipts';

  const isReceiptTabAllowed = useCallback(
    (tab: ReceiptTab): boolean => {
      switch (tab) {
        case 'pending_payments':
        case 'receipts':
          return canViewReceiptsTab;
        case 'booklets':
          return canViewBookletsTab;
        case 'deposits':
          return canViewDepositsTab;
        case 'accounts':
          return canViewAccountsTab;
        case 'reports':
          return canViewReportsTab;
      }
    },
    [canViewReceiptsTab, canViewBookletsTab, canViewDepositsTab, canViewAccountsTab, canViewReportsTab]
  );

  const [activeTab, setActiveTab] = useState<ReceiptTab>(() => {
    const requested = consumeRequestedReceiptTab();
    if (requested !== null) {
      if (
        (requested === 'pending_payments' || requested === 'receipts') && canViewReceiptsTab ||
        (requested === 'booklets' && canViewBookletsTab) ||
        (requested === 'deposits' && canViewDepositsTab) ||
        (requested === 'accounts' && canViewAccountsTab) ||
        (requested === 'reports' && canViewReportsTab)
      ) {
        return requested;
      }
    }
    return initialTab;
  });

  useEffect(() => {
    const requested = consumeRequestedReceiptTab();
    if (requested !== null && isReceiptTabAllowed(requested)) {
      setActiveTab(requested);
    }
    return subscribeReceiptTab((nextTab) => {
      if (isReceiptTabAllowed(nextTab)) {
        setActiveTab(nextTab);
      }
    });
  }, [isReceiptTabAllowed]);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [paymentMethodFilter, setPaymentMethodFilter] = useState<string>('all');

  // Modals
  const [isBundleModalOpen, setIsBundleModalOpen] = useState(false);
  const [editingBooklet, setEditingBooklet] = useState<OrBookletDto | null>(null);
  const [transferringBooklet, setTransferringBooklet] = useState<OrBookletDto | null>(null);
  const [isIssueModalOpen, setIsIssueModalOpen] = useState(false);
  const [selectedPendingPayment, setSelectedPendingPayment] = useState<PendingPaymentDto | null>(null);
  const [selectedDetailsPayment, setSelectedDetailsPayment] = useState<PendingPaymentDto | null>(null);
  const [selectedEndorsePayment, setSelectedEndorsePayment] = useState<PendingPaymentDto | null>(null);
  const [editingReceipt, setEditingReceipt] = useState<OfficialReceiptDto | null>(null);
  const [cancellingReceipt, setCancellingReceipt] = useState<OfficialReceiptDto | null>(null);
  const [isDepositModalOpen, setIsDepositModalOpen] = useState(false);
  const [editingBankAccount, setEditingBankAccount] = useState<AgencyBankAccountDto | null>(null);
  const [isBankAccountModalOpen, setIsBankAccountModalOpen] = useState(false);
  const [viewingReceipt, setViewingReceipt] = useState<OfficialReceiptDto | null>(null);
  const [viewingDeposit, setViewingDeposit] = useState<BankDepositDto | null>(null);

  // Report Date Filters
  const [reportDateRange, setReportDateRange] = useState<'today' | 'this_week' | 'this_month'>('today');
  const [reportSubTab, setReportSubTab] = useState<'rcd' | 'cancelled'>('rcd');

  // Compute ISO dates for reports
  const { fromDate, toDate, fromDateYmd, toDateYmd } = useMemo(() => {
    const now = new Date();
    const start = new Date(now);
    const end = new Date(now);

    if (reportDateRange === 'today') {
      start.setHours(0, 0, 0, 0);
      end.setHours(23, 59, 59, 999);
    } else if (reportDateRange === 'this_week') {
      const day = start.getDay();
      const diff = start.getDate() - day + (day === 0 ? -6 : 1);
      start.setDate(diff);
      start.setHours(0, 0, 0, 0);
      end.setHours(23, 59, 59, 999);
    } else {
      start.setDate(1);
      start.setHours(0, 0, 0, 0);
      end.setHours(23, 59, 59, 999);
    }

    const toYmd = (d: Date): string => {
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const dd = String(d.getDate()).padStart(2, '0');
      return `${y}-${m}-${dd}`;
    };

    return {
      fromDate: start.toISOString(),
      toDate: end.toISOString(),
      fromDateYmd: toYmd(start),
      toDateYmd: toYmd(end),
    };
  }, [reportDateRange]);

  // Conditional tenant IDs to lazily call endpoints only when the tab or modal is active AND user has permission
  const isReceiptsActive = canViewReceiptsTab && (activeTab === 'receipts' || activeTab === 'pending_payments');
  const pendingPaymentsTenantId = canViewReceiptsTab ? tenantId : null;
  const bookletsTenantId =
    (canViewBookletsTab && (activeTab === 'booklets' || isBundleModalOpen)) ||
    (canViewReceiptsTab && isIssueModalOpen)
      ? tenantId
      : null;
  const nextOrTenantId = canViewReceiptsTab && (isReceiptsActive || isIssueModalOpen) ? tenantId : null;
  const receiptsTenantId = isReceiptsActive ? tenantId : null;
  const depositsTenantId = canViewDepositsTab && activeTab === 'deposits' ? tenantId : null;
  const undepositedTenantId =
    canViewDepositsTab && (activeTab === 'deposits' || isDepositModalOpen) ? tenantId : null;
  const bankAccountsTenantId =
    (canViewAccountsTab && (activeTab === 'accounts' || isBankAccountModalOpen)) ||
    (canViewDepositsTab && (activeTab === 'deposits' || isDepositModalOpen))
      ? tenantId
      : null;
  const rcdReportTenantId =
    canViewReportsTab && activeTab === 'reports' && reportSubTab === 'rcd' ? tenantId : null;
  const cancelledReportTenantId =
    canViewReportsTab && activeTab === 'reports' && reportSubTab === 'cancelled' ? tenantId : null;

  const [debouncedSearch, setDebouncedSearch] = useState(searchQuery);
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchQuery.trim());
    }, 350);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  // SWR hooks (Invoked on-demand per tab to prevent backend overload)
  const {
    pendingPayments,
    isLoading: isLoadingPendingPayments,
    mutate: mutatePendingPayments,
  } = usePendingPayments(pendingPaymentsTenantId, debouncedSearch.length > 0 ? debouncedSearch : undefined);

  const {
    booklets,
    isLoading: isLoadingBooklets,
    mutate: mutateBooklets,
  } = useOrBooklets(bookletsTenantId);

  const {
    nextOr,
    isLoading: isLoadingNextOr,
    mutate: mutateNextOr,
  } = useNextAvailableOrNumber(nextOrTenantId, currentUserId);

  const {
    receipts,
    isLoading: isLoadingReceipts,
    mutate: mutateReceipts,
  } = useOfficialReceipts({
    tenantId: receiptsTenantId,
    status: isReceiptStatus(statusFilter) ? statusFilter : undefined,
    paymentMethod: isPaymentMethod(paymentMethodFilter) ? paymentMethodFilter : undefined,
    search: debouncedSearch.length > 0 ? debouncedSearch : undefined,
  });

  const {
    undepositedReceipts,
    isLoading: isLoadingUndeposited,
    mutate: mutateUndeposited,
  } = useUndepositedReceipts(undepositedTenantId);

  const {
    bankAccounts,
    isLoading: isLoadingBankAccounts,
    mutate: mutateBankAccounts,
  } = useAgencyBankAccounts(bankAccountsTenantId);

  const {
    deposits,
    isLoading: isLoadingDeposits,
    mutate: mutateDeposits,
  } = useBankDeposits({ tenantId: depositsTenantId });

  const {
    rcdReport,
    isLoading: isLoadingRcd,
    mutate: mutateRcd,
  } = useCashierRcdReport({
    tenantId: rcdReportTenantId,
    fromDate,
    toDate,
  });

  const {
    cancelledReport,
    isLoading: isLoadingCancelled,
    mutate: mutateCancelled,
  } = useCancelledOrReport({
    tenantId: cancelledReportTenantId,
    fromDate,
    toDate,
  });

  const handleOpenIssueWithPendingPayment = useCallback((payment: PendingPaymentDto) => {
    setSelectedPendingPayment(payment);
    setIsIssueModalOpen(true);
  }, []);

  const handleOpenIssueNew = useCallback(() => {
    setSelectedPendingPayment(null);
    setIsIssueModalOpen(true);
  }, []);

  const handleCloseIssueModal = useCallback(() => {
    setIsIssueModalOpen(false);
    setSelectedPendingPayment(null);
  }, []);

  const refreshAll = useCallback(async () => {
    await Promise.all([
      globalMutate(
        (key: unknown) =>
          matchesSwrKeyPrefix(key, ['/api/v2/receipts', '/api/v2/bank-accounts']),
        undefined,
        { revalidate: true }
      ),
      mutateApplications(),
    ]);
  }, []);

  return {
    tenantId,
    tenantName,
    userName,
    currentUserId,
    fromDate,
    toDate,
    fromDateYmd,
    toDateYmd,
    activeTab,
    setActiveTab,
    searchQuery,
    setSearchQuery,
    statusFilter,
    setStatusFilter,
    paymentMethodFilter,
    setPaymentMethodFilter,
    reportDateRange,
    setReportDateRange,
    reportSubTab,
    setReportSubTab,

    // Data
    pendingPayments,
    isLoadingPendingPayments,
    booklets,
    isLoadingBooklets,
    nextOr,
    isLoadingNextOr,
    receipts,
    isLoadingReceipts,
    undepositedReceipts,
    isLoadingUndeposited,
    bankAccounts,
    isLoadingBankAccounts,
    deposits,
    isLoadingDeposits,
    rcdReport,
    isLoadingRcd,
    cancelledReport,
    isLoadingCancelled,

    // Modal states
    isBundleModalOpen,
    setIsBundleModalOpen,
    editingBooklet,
    setEditingBooklet,
    transferringBooklet,
    setTransferringBooklet,
    isIssueModalOpen,
    setIsIssueModalOpen,
    selectedPendingPayment,
    setSelectedPendingPayment,
    selectedDetailsPayment,
    setSelectedDetailsPayment,
    selectedEndorsePayment,
    setSelectedEndorsePayment,
    handleOpenIssueWithPendingPayment,
    handleOpenIssueNew,
    handleCloseIssueModal,
    editingReceipt,
    setEditingReceipt,
    cancellingReceipt,
    setCancellingReceipt,
    isDepositModalOpen,
    setIsDepositModalOpen,
    editingBankAccount,
    setEditingBankAccount,
    isBankAccountModalOpen,
    setIsBankAccountModalOpen,
    viewingReceipt,
    setViewingReceipt,
    viewingDeposit,
    setViewingDeposit,

    refreshAll,
  };
}
