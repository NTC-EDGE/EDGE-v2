import type { ComponentProps } from 'react';
import type { Icon } from '@edge/ui';
import type {
  NavigationLink,
  UserRole,
} from '../context/RoleContext';
import type { TabType as AccountSettingsTabType } from '../../settings/utils/settingsUtils';
import { requestAccountSettingsTab } from '../../settings/utils/settingsUtils';
import type { ReceiptTab } from '../../receipts/hooks/useReceiptsState';

export type SearchIconName = ComponentProps<typeof Icon>['name'];

export type AdminSettingsDeepLinkTab =
  | 'regional-details'
  | 'branch-directory'
  | 'services-studio'
  | 'soa-notes';

export type ReportsDeepLinkCategory =
  | 'all'
  | 'finance'
  | 'applications'
  | 'operations'
  | 'csm';

export type GlobalSearchSubTabTarget =
  | { kind: 'accountSettings'; tab: AccountSettingsTabType }
  | { kind: 'adminSettings'; tab: AdminSettingsDeepLinkTab }
  | { kind: 'receipts'; tab: ReceiptTab }
  | { kind: 'reports'; category: ReportsDeepLinkCategory };

export interface GlobalSearchItem {
  id: string;
  title: string;
  subtitle: string;
  group: string;
  icon: SearchIconName;
  screen: string;
  keywords: readonly string[];
  subTabTarget?: GlobalSearchSubTabTarget;
}

export interface SearchCatalogAuthContext {
  authorizedLinks: readonly Pick<NavigationLink, 'screen'>[];
  currentRole: UserRole;
  isSuperAdmin: boolean;
  isAdmin: boolean;
  userPermissions?: string[] | null;
  canVerifyCashier?: boolean;
  hasPermission: (key: string) => boolean;
  hasAnyPermission: (...keys: string[]) => boolean;
}

// ─── One-shot + live-subscriber sub-tab deep-link channels ────────────────────

function createSubTabChannel<T extends string>() {
  let pending: T | null = null;
  const listeners = new Set<(tab: T) => void>();

  return {
    request(tab: T): void {
      if (listeners.size > 0) {
        pending = null;
        for (const listener of listeners) {
          try {
            listener(tab);
          } catch {
            // guard subscriber errors
          }
        }
      } else {
        pending = tab;
      }
    },
    consume(): T | null {
      const value = pending;
      pending = null;
      return value;
    },
    subscribe(listener: (tab: T) => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

const adminSettingsTabChannel = createSubTabChannel<AdminSettingsDeepLinkTab>();
const receiptTabChannel = createSubTabChannel<ReceiptTab>();
const reportsCategoryChannel = createSubTabChannel<ReportsDeepLinkCategory>();
const accountSettingsLiveListeners = new Set<(tab: AccountSettingsTabType) => void>();

export const requestAdminSettingsTab = adminSettingsTabChannel.request;
export const consumeRequestedAdminSettingsTab = adminSettingsTabChannel.consume;
export const subscribeAdminSettingsTab = adminSettingsTabChannel.subscribe;

export const requestReceiptTab = receiptTabChannel.request;
export const consumeRequestedReceiptTab = receiptTabChannel.consume;
export const subscribeReceiptTab = receiptTabChannel.subscribe;

export const requestReportsCategory = reportsCategoryChannel.request;
export const consumeRequestedReportsCategory = reportsCategoryChannel.consume;
export const subscribeReportsCategory = reportsCategoryChannel.subscribe;

export function subscribeAccountSettingsTab(
  listener: (tab: AccountSettingsTabType) => void
): () => void {
  accountSettingsLiveListeners.add(listener);
  return () => {
    accountSettingsLiveListeners.delete(listener);
  };
}

export function applyGlobalSearchSubTab(target: GlobalSearchSubTabTarget | undefined): void {
  if (target === undefined) return;
  switch (target.kind) {
    case 'accountSettings': {
      requestAccountSettingsTab(target.tab);
      for (const listener of accountSettingsLiveListeners) {
        try {
          listener(target.tab);
        } catch {
          // guard subscriber errors
        }
      }
      break;
    }
    case 'adminSettings':
      requestAdminSettingsTab(target.tab);
      break;
    case 'receipts':
      requestReceiptTab(target.tab);
      break;
    case 'reports':
      requestReportsCategory(target.category);
      break;
  }
}

// ─── Role & Permission-Gated Search Catalog ───────────────────────────────────

export function buildAuthorizedSearchCatalog(
  ctx: SearchCatalogAuthContext
): GlobalSearchItem[] {
  const allowedScreens = new Set<string>(ctx.authorizedLinks.map((l) => l.screen));
  const items: GlobalSearchItem[] = [];

  if (allowedScreens.has('Dashboard')) {
    items.push({
      id: 'nav-dashboard',
      title: 'Dashboard',
      subtitle: 'Overview, KPIs & daily activity summary',
      group: 'Workspace',
      icon: 'grid',
      screen: 'Dashboard',
      keywords: ['home', 'overview', 'summary', 'stats', 'kpi', 'analytics'],
    });
  }

  if (allowedScreens.has('Activities')) {
    items.push({
      id: 'nav-activities',
      title: 'Activities & Application Queue',
      subtitle: 'Evaluate, endorse, bill, verify payment & issue documents',
      group: 'Operations',
      icon: 'activity',
      screen: 'Activities',
      keywords: [
        'applications',
        'queue',
        'evaluate',
        'evaluation',
        'issuance',
        'license',
        'permit',
        'certificate',
        'soa',
        'order of payment',
        'op',
        'endorse',
        'rsl',
        'roc',
        'admission',
      ],
    });
  }

  if (allowedScreens.has('ReceiptManagement')) {
    const isFullCashierOrAdmin =
      ctx.currentRole === 'Cashier' ||
      ctx.isSuperAdmin ||
      ctx.isAdmin ||
      ctx.currentRole === 'Admin';
    const hasLoadedPerms =
      Array.isArray(ctx.userPermissions) && ctx.userPermissions.length > 0;

    const canViewReceiptsTab =
      isFullCashierOrAdmin ||
      !hasLoadedPerms ||
      Boolean(ctx.canVerifyCashier) ||
      ctx.hasAnyPermission(
        'receipts.issue',
        'receipts.edit',
        'receipts.cancel',
        'billing.collect',
        'billing.op_return'
      );
    const canViewBookletsTab =
      isFullCashierOrAdmin || !hasLoadedPerms || ctx.hasPermission('receipts.bundle_entry');
    const canViewDepositsTab =
      isFullCashierOrAdmin || !hasLoadedPerms || ctx.hasPermission('receipts.deposit');
    const canViewAccountsTab =
      isFullCashierOrAdmin || !hasLoadedPerms || ctx.hasPermission('bank_accounts.manage');
    const canViewReportsTab =
      isFullCashierOrAdmin || !hasLoadedPerms || ctx.hasPermission('reports.cashier');

    items.push({
      id: 'nav-receipts',
      title: 'Receipt Management',
      subtitle: 'Official receipts, OR booklets, deposits & cashier reports',
      group: 'Operations',
      icon: 'printer',
      screen: 'ReceiptManagement',
      keywords: ['cashier', 'or', 'official receipt', 'af-51', 'af51', 'collection', 'payment'],
    });

    if (canViewReceiptsTab) {
      items.push({
        id: 'receipts-pending',
        title: 'Pending Payments',
        subtitle: 'Receipt Management • Verify & issue Official Receipts',
        group: 'Cashier',
        icon: 'credit-card',
        screen: 'ReceiptManagement',
        keywords: ['cashier', 'verify payment', 'collect', 'payor', 'op', 'pending'],
        subTabTarget: { kind: 'receipts', tab: 'pending_payments' },
      });
      items.push({
        id: 'receipts-issued',
        title: 'Issued Official Receipts',
        subtitle: 'Receipt Management • Search, reprint or cancel ORs',
        group: 'Cashier',
        icon: 'file-text',
        screen: 'ReceiptManagement',
        keywords: ['or list', 'reprint or', 'af-51', 'cancel or', 'receipts'],
        subTabTarget: { kind: 'receipts', tab: 'receipts' },
      });
    }

    if (canViewBookletsTab) {
      items.push({
        id: 'receipts-booklets',
        title: 'OR Booklets & Serials',
        subtitle: 'Receipt Management • Bundle entry & booklet transfers',
        group: 'Cashier',
        icon: 'layers',
        screen: 'ReceiptManagement',
        keywords: ['booklet', 'booklets', 'bundle', 'serial', 'or series', 'stub'],
        subTabTarget: { kind: 'receipts', tab: 'booklets' },
      });
    }

    if (canViewDepositsTab) {
      items.push({
        id: 'receipts-deposits',
        title: 'Bank Deposits',
        subtitle: 'Receipt Management • Record & review treasury deposits',
        group: 'Cashier',
        icon: 'briefcase',
        screen: 'ReceiptManagement',
        keywords: ['deposit', 'deposits', 'remittance', 'btr', 'undeposited'],
        subTabTarget: { kind: 'receipts', tab: 'deposits' },
      });
    }

    if (canViewAccountsTab) {
      items.push({
        id: 'receipts-accounts',
        title: 'Agency Bank Accounts',
        subtitle: 'Receipt Management • Depository bank account directory',
        group: 'Cashier',
        icon: 'database',
        screen: 'ReceiptManagement',
        keywords: ['bank', 'bank account', 'landbank', 'depository', 'account number'],
        subTabTarget: { kind: 'receipts', tab: 'accounts' },
      });
    }

    if (canViewReportsTab) {
      items.push({
        id: 'receipts-reports',
        title: 'Cashier Reports (RCD & Cancelled OR)',
        subtitle: 'Receipt Management • Report of Collections & Deposits',
        group: 'Cashier',
        icon: 'bar-chart-2',
        screen: 'ReceiptManagement',
        keywords: ['rcd', 'cashier report', 'collections', 'cancelled or', 'daily collection'],
        subTabTarget: { kind: 'receipts', tab: 'reports' },
      });
    }
  }

  if (allowedScreens.has('LicenseVerification')) {
    items.push({
      id: 'nav-license-verification',
      title: 'Verify Document Registry',
      subtitle: 'Search issued licenses, permits, certificates, accreditations & scan QR codes nationwide',
      group: 'Operations',
      icon: 'shield',
      screen: 'LicenseVerification',
      keywords: [
        'verify',
        'document',
        'license',
        'permit',
        'certificate',
        'accreditation',
        'admission slip',
        'qr',
        'scanner',
        'cross-region',
        'call sign',
        'authenticity',
        'renewal',
      ],
    });
  }

  if (allowedScreens.has('LegacyImport')) {
    items.push({
      id: 'nav-legacy-import',
      title: 'Legacy Transactions Import',
      subtitle: 'Download Excel template & upload MS Access / external regional records',
      group: 'Operations',
      icon: 'upload-cloud',
      screen: 'LegacyImport',
      keywords: [
        'legacy',
        'import',
        'migrate',
        'migration',
        'excel',
        'csv',
        'access',
        'ms access',
        'upload',
        'historical',
      ],
    });
  }

  if (allowedScreens.has('Schedule')) {
    items.push({
      id: 'nav-schedule',
      title: 'Examination Schedule',
      subtitle: 'Manage exam dates, venues, slots & attendance',
      group: 'Operations',
      icon: 'calendar',
      screen: 'Schedule',
      keywords: ['exam', 'examination', 'slots', 'venue', 'proctor', 'admission', 'calendar'],
    });
  }

  if (allowedScreens.has('Announcements')) {
    items.push({
      id: 'nav-announcements',
      title: 'Announcements',
      subtitle: 'Publish public advisories & internal officer notices',
      group: 'Communication',
      icon: 'volume-2',
      screen: 'Announcements',
      keywords: ['notice', 'advisory', 'broadcast', 'banner', 'memo'],
    });
  }

  if (allowedScreens.has('Feedback')) {
    items.push({
      id: 'nav-feedback',
      title: 'Client Feedback (ARTA CSM)',
      subtitle: 'Client Satisfaction Measurement responses & ratings',
      group: 'Communication',
      icon: 'message-circle',
      screen: 'Feedback',
      keywords: ['csm', 'arta', 'survey', 'satisfaction', 'ratings', 'walk-in feedback'],
    });
  }

  if (allowedScreens.has('Chat')) {
    items.push({
      id: 'nav-chat',
      title: 'Chat & Messaging',
      subtitle: 'Direct messages & team channels',
      group: 'Communication',
      icon: 'message-square',
      screen: 'Chat',
      keywords: ['messages', 'inbox', 'dm', 'conversation', 'channel'],
    });
  }

  if (allowedScreens.has('Meet')) {
    items.push({
      id: 'nav-meet',
      title: 'Meet & Video Calls',
      subtitle: 'Host or join internal video meetings',
      group: 'Communication',
      icon: 'video',
      screen: 'Meet',
      keywords: ['meeting', 'video', 'call', 'conference', 'room'],
    });
  }

  if (allowedScreens.has('AuditLogs')) {
    items.push({
      id: 'nav-audit-logs',
      title: 'Audit Logs',
      subtitle: 'System security & officer action history',
      group: 'Compliance',
      icon: 'shield',
      screen: 'AuditLogs',
      keywords: ['audit', 'trail', 'activity log', 'history', 'security log', 'compliance'],
    });
  }

  if (allowedScreens.has('Reports')) {
    items.push({
      id: 'nav-reports',
      title: 'Reports',
      subtitle: 'Statutory COA, BIR, BTr, ARTA & MIS reports',
      group: 'Compliance',
      icon: 'file-text',
      screen: 'Reports',
      keywords: ['statutory', 'export', 'excel', 'pdf', 'monthly', 'quarterly', 'annual'],
      subTabTarget: { kind: 'reports', category: 'all' },
    });
    items.push({
      id: 'reports-finance',
      title: 'Finance & Treasury Reports (COA / BIR / BTr)',
      subtitle: 'Reports • Collections, DST remittance & income ledgers',
      group: 'Reports',
      icon: 'dollar-sign',
      screen: 'Reports',
      keywords: ['treasury', 'coa', 'bir', 'btr', 'dst', 'uacs', 'accounting', 'income', 'revenue'],
      subTabTarget: { kind: 'reports', category: 'finance' },
    });
    items.push({
      id: 'reports-applications',
      title: 'Application Ledgers (ARTA / NTC)',
      subtitle: 'Reports • Applications by evaluator, service & entity',
      group: 'Reports',
      icon: 'file-text',
      screen: 'Reports',
      keywords: ['ledger', 'evaluator summary', 'service summary', 'volume', 'arta'],
      subTabTarget: { kind: 'reports', category: 'applications' },
    });
    items.push({
      id: 'reports-operations',
      title: 'Operations & Exams Reports (MIS)',
      subtitle: 'Reports • Exam passers, licensing & operational statistics',
      group: 'Reports',
      icon: 'activity',
      screen: 'Reports',
      keywords: ['mis', 'exam report', 'operations', 'statistics'],
      subTabTarget: { kind: 'reports', category: 'operations' },
    });
    items.push({
      id: 'reports-csm',
      title: 'Client Feedback & CSM Report (ARTA)',
      subtitle: 'Reports • ARTA Client Satisfaction Measurement summary',
      group: 'Reports',
      icon: 'smile',
      screen: 'Reports',
      keywords: ['csm report', 'arta report', 'satisfaction report'],
      subTabTarget: { kind: 'reports', category: 'csm' },
    });
  }

  if (allowedScreens.has('RolesPermission')) {
    items.push({
      id: 'nav-roles',
      title: 'Roles & Permissions',
      subtitle: 'Configure custom officer roles & access matrix',
      group: 'Administration',
      icon: 'lock',
      screen: 'RolesPermission',
      keywords: ['rbac', 'access', 'privileges', 'role', 'permissions'],
    });
  }

  if (allowedScreens.has('Employees')) {
    items.push({
      id: 'nav-employees',
      title: 'Employees & Regional Staff',
      subtitle: 'Manage staff positions, assignments & field offices',
      group: 'Administration',
      icon: 'users',
      screen: 'Employees',
      keywords: ['staff', 'officers', 'personnel', 'members', 'invite', 'vacate'],
    });
  }

  if (allowedScreens.has('Users')) {
    items.push({
      id: 'nav-users',
      title: 'Users Directory',
      subtitle: 'View and manage user accounts',
      group: 'Administration',
      icon: 'user',
      screen: 'Users',
      keywords: ['accounts', 'clients', 'applicants', 'user management'],
    });
  }

  if (allowedScreens.has('Settings')) {
    items.push({
      id: 'settings-regional',
      title: 'Regional Configuration',
      subtitle: 'Settings • RC codes, signatories, workflow & billing rules',
      group: 'Administration',
      icon: 'settings',
      screen: 'Settings',
      keywords: [
        'configuration',
        'rc code',
        'fund cluster',
        'mfo',
        'signatories',
        'signatory',
        'issuance approval',
        'assessment',
        'combination',
        'csm gate',
        'workflow',
      ],
      subTabTarget: { kind: 'adminSettings', tab: 'regional-details' },
    });
    items.push({
      id: 'settings-branches',
      title: 'Branch & Field Offices',
      subtitle: 'Settings • Main office & extension field office directory',
      group: 'Administration',
      icon: 'map-pin',
      screen: 'Settings',
      keywords: ['branch', 'field office', 'extension', 'office location'],
      subTabTarget: { kind: 'adminSettings', tab: 'branch-directory' },
    });
    items.push({
      id: 'settings-services',
      title: 'Services & Prerequisites Visibility',
      subtitle: 'Settings • Control which services appear on Client Portal',
      group: 'Administration',
      icon: 'layers',
      screen: 'Settings',
      keywords: ['services', 'prerequisites', 'client visibility', 'hide service', 'service tree'],
      subTabTarget: { kind: 'adminSettings', tab: 'services-studio' },
    });
    items.push({
      id: 'settings-soa-notes',
      title: 'SOA Notes & Billing Terms',
      subtitle: 'Settings • Regional assessment & legal billing footnotes',
      group: 'Administration',
      icon: 'file-text',
      screen: 'Settings',
      keywords: ['soa notes', 'billing terms', 'footnotes', 'assessment note'],
      subTabTarget: { kind: 'adminSettings', tab: 'soa-notes' },
    });
  }

  // Personal & Device Workstation Settings (accessible to EVERY signed-in role)
  items.push(
    {
      id: 'account-printers',
      title: 'Printers & Accountable Forms',
      subtitle: 'Account Settings • This device’s printer & tray calibration',
      group: 'My Workstation',
      icon: 'printer',
      screen: 'AccountSettings',
      keywords: [
        'printer',
        'printers',
        'calibration',
        'tray',
        'offset',
        'accountable form',
        'af-51',
        'form 101',
        'form 102',
        'form 301',
        'admission slip',
        'paper size',
        'alignment',
      ],
      subTabTarget: { kind: 'accountSettings', tab: 'printers' },
    },
    {
      id: 'account-profile',
      title: 'My Profile',
      subtitle: 'Account Settings • Name, contact details & designation',
      group: 'My Workstation',
      icon: 'user',
      screen: 'AccountSettings',
      keywords: ['profile', 'account', 'my info', 'contact', 'designation'],
      subTabTarget: { kind: 'accountSettings', tab: 'profile' },
    },
    {
      id: 'account-security',
      title: 'Security & Password',
      subtitle: 'Account Settings • Change password & sign-in security',
      group: 'My Workstation',
      icon: 'shield',
      screen: 'AccountSettings',
      keywords: ['password', 'security', 'change password', 'credentials'],
      subTabTarget: { kind: 'accountSettings', tab: 'security' },
    },
    {
      id: 'account-appearance',
      title: 'Appearance & Theme',
      subtitle: 'Account Settings • Light / dark theme & motion settings',
      group: 'My Workstation',
      icon: 'sun',
      screen: 'AccountSettings',
      keywords: ['theme', 'dark mode', 'light mode', 'appearance', 'display'],
      subTabTarget: { kind: 'accountSettings', tab: 'appearance' },
    },
    {
      id: 'account-support',
      title: 'Help & Support',
      subtitle: 'Account Settings • NTC manual & submit support ticket',
      group: 'My Workstation',
      icon: 'help-circle',
      screen: 'AccountSettings',
      keywords: ['help', 'support', 'ticket', 'manual', 'guide', 'report issue'],
      subTabTarget: { kind: 'accountSettings', tab: 'support' },
    }
  );

  return items;
}

function scoreSearchItem(item: GlobalSearchItem, normalizedQuery: string, queryTokens: string[]): number {
  const titleLower = item.title.toLowerCase();
  const subtitleLower = item.subtitle.toLowerCase();
  const groupLower = item.group.toLowerCase();
  const keywordsLower = item.keywords.map((k) => k.toLowerCase());

  if (titleLower === normalizedQuery) return 100;
  if (titleLower.startsWith(normalizedQuery)) return 85;
  if (keywordsLower.some((k) => k === normalizedQuery)) return 80;
  if (keywordsLower.some((k) => k.startsWith(normalizedQuery))) return 70;
  if (titleLower.includes(normalizedQuery)) return 65;
  if (keywordsLower.some((k) => k.includes(normalizedQuery))) return 55;
  if (subtitleLower.includes(normalizedQuery) || groupLower.includes(normalizedQuery)) return 40;

  if (queryTokens.length > 1) {
    const combined = `${titleLower} ${subtitleLower} ${groupLower} ${keywordsLower.join(' ')}`;
    const allMatch = queryTokens.every((token) => combined.includes(token));
    if (allMatch) return 45;
  }

  return 0;
}

export function filterSearchSuggestions(
  catalog: readonly GlobalSearchItem[],
  query: string,
  maxResults = 8
): GlobalSearchItem[] {
  const normalizedQuery = query.trim().toLowerCase();
  if (normalizedQuery.length === 0) {
    return catalog.slice(0, Math.min(6, maxResults));
  }

  const queryTokens = normalizedQuery.split(/\s+/).filter((t) => t.length > 0);
  const scored: Array<{ item: GlobalSearchItem; score: number }> = [];

  for (const item of catalog) {
    const score = scoreSearchItem(item, normalizedQuery, queryTokens);
    if (score > 0) {
      scored.push({ item, score });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, maxResults).map((entry) => entry.item);
}
