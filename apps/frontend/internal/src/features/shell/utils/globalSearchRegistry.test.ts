import {
  buildAuthorizedSearchCatalog,
  consumeRequestedAdminSettingsTab,
  consumeRequestedReceiptTab,
  consumeRequestedReportsCategory,
  filterSearchSuggestions,
  requestAdminSettingsTab,
  requestReceiptTab,
  requestReportsCategory,
} from './globalSearchRegistry';
import type { UserRole } from '../context/RoleContext';

function makeAuthCtx(
  currentRole: UserRole,
  allowedScreens: string[],
  perms: string[],
  opts?: { isSuperAdmin?: boolean; isAdmin?: boolean; canVerifyCashier?: boolean }
) {
  const permSet = new Set(perms);
  return {
    authorizedLinks: allowedScreens.map((screen) => ({ screen })),
    currentRole,
    isSuperAdmin: opts?.isSuperAdmin ?? false,
    isAdmin: opts?.isAdmin ?? currentRole === 'Admin',
    userPermissions: perms,
    canVerifyCashier: opts?.canVerifyCashier ?? false,
    hasPermission: (key: string) => permSet.has(key),
    hasAnyPermission: (...keys: string[]) => keys.some((k) => permSet.has(k)),
  };
}

describe('globalSearchRegistry (role-based suggestions & routing)', () => {
  it('strictly scopes Evaluator suggestions to authorized modules only', () => {
    const catalog = buildAuthorizedSearchCatalog(
      makeAuthCtx(
        'Evaluator',
        ['Dashboard', 'Activities', 'Schedule', 'Chat', 'Meet'],
        [
          'applications.evaluate',
          'applications.issue',
          'schedules.read',
          'chat.read',
          'meetings.read',
        ]
      )
    );

    const screens = new Set(catalog.map((i) => i.screen));
    expect(screens.has('Dashboard')).toBe(true);
    expect(screens.has('Activities')).toBe(true);
    expect(screens.has('Schedule')).toBe(true);
    expect(screens.has('Chat')).toBe(true);
    expect(screens.has('Meet')).toBe(true);
    expect(screens.has('AccountSettings')).toBe(true);

    // Strictly blocked modules
    expect(screens.has('ReceiptManagement')).toBe(false);
    expect(screens.has('Settings')).toBe(false);
    expect(screens.has('RolesPermission')).toBe(false);
    expect(screens.has('Users')).toBe(false);
    expect(screens.has('AuditLogs')).toBe(false);

    // Searching Cashier/Admin keywords returns zero unauthorized items
    expect(filterSearchSuggestions(catalog, 'booklet')).toHaveLength(0);
    expect(filterSearchSuggestions(catalog, 'signatory')).toHaveLength(0);

    // Searching "printer" routes Evaluator to AccountSettings -> printers
    const printerMatches = filterSearchSuggestions(catalog, 'printer');
    expect(printerMatches[0]?.id).toBe('account-printers');
    expect(printerMatches[0]?.subTabTarget).toEqual({
      kind: 'accountSettings',
      tab: 'printers',
    });
  });

  it('gives Cashier access to Receipt Management & permission-gated sub-tabs, blocking Admin screens', () => {
    const catalog = buildAuthorizedSearchCatalog(
      makeAuthCtx(
        'Cashier',
        ['Dashboard', 'Activities', 'ReceiptManagement', 'Chat', 'Meet'],
        [
          'applications.read',
          'billing.collect',
          'receipts.issue',
          'receipts.bundle_entry',
          'receipts.deposit',
          'bank_accounts.manage',
          'reports.cashier',
          'chat.read',
        ],
        { canVerifyCashier: true }
      )
    );

    const bookletMatches = filterSearchSuggestions(catalog, 'booklet');
    expect(bookletMatches[0]?.id).toBe('receipts-booklets');
    expect(bookletMatches[0]?.screen).toBe('ReceiptManagement');
    expect(bookletMatches[0]?.subTabTarget).toEqual({
      kind: 'receipts',
      tab: 'booklets',
    });

    const depositMatches = filterSearchSuggestions(catalog, 'deposit');
    expect(depositMatches[0]?.id).toBe('receipts-deposits');

    // Still blocked from Regional Admin settings and Roles
    expect(catalog.some((i) => i.screen === 'Settings')).toBe(false);
    expect(catalog.some((i) => i.screen === 'RolesPermission')).toBe(false);
  });

  it('gives Accountant access to Finance & Treasury Reports while blocking Cashier booklets & Admin settings', () => {
    const catalog = buildAuthorizedSearchCatalog(
      makeAuthCtx(
        'Accountant',
        ['Dashboard', 'Activities', 'Reports', 'Chat', 'Meet'],
        ['billing.soa_approve', 'applications.read', 'chat.read']
      )
    );

    const treasuryMatches = filterSearchSuggestions(catalog, 'treasury');
    expect(treasuryMatches[0]?.id).toBe('reports-finance');
    expect(treasuryMatches[0]?.screen).toBe('Reports');
    expect(treasuryMatches[0]?.subTabTarget).toEqual({
      kind: 'reports',
      category: 'finance',
    });

    expect(catalog.some((i) => i.screen === 'ReceiptManagement')).toBe(false);
    expect(catalog.some((i) => i.screen === 'Settings')).toBe(false);
  });

  it('gives Regional Admin full configuration sub-tab deep-links', () => {
    const catalog = buildAuthorizedSearchCatalog(
      makeAuthCtx(
        'Admin',
        [
          'Dashboard',
          'Activities',
          'ReceiptManagement',
          'Schedule',
          'Announcements',
          'Feedback',
          'Chat',
          'Meet',
          'AuditLogs',
          'Reports',
          'RolesPermission',
          'Employees',
          'Users',
          'Settings',
        ],
        [],
        { isAdmin: true }
      )
    );

    const soaNotesMatch = filterSearchSuggestions(catalog, 'soa notes');
    expect(soaNotesMatch[0]?.id).toBe('settings-soa-notes');
    expect(soaNotesMatch[0]?.subTabTarget).toEqual({
      kind: 'adminSettings',
      tab: 'soa-notes',
    });

    const branchMatch = filterSearchSuggestions(catalog, 'branch');
    expect(branchMatch[0]?.id).toBe('settings-branches');
    expect(branchMatch[0]?.subTabTarget).toEqual({
      kind: 'adminSettings',
      tab: 'branch-directory',
    });
  });

  it('supports one-shot pending sub-tab request & consume channels cleanly', () => {
    requestAdminSettingsTab('soa-notes');
    expect(consumeRequestedAdminSettingsTab()).toBe('soa-notes');
    expect(consumeRequestedAdminSettingsTab()).toBeNull();

    requestReceiptTab('deposits');
    expect(consumeRequestedReceiptTab()).toBe('deposits');
    expect(consumeRequestedReceiptTab()).toBeNull();

    requestReportsCategory('finance');
    expect(consumeRequestedReportsCategory()).toBe('finance');
    expect(consumeRequestedReportsCategory()).toBeNull();
  });
});
