import React, { useRef, useState } from 'react';
import {
  StyleSheet,
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
} from 'react-native';
import {
  Icon as Lucide,
  useTheme,
  ConfirmationModal,
  ActionPopoverMenu,
  ActionPopoverAnchorRect,
  measureViewAnchor,
  toast,
} from '@edge/ui';
import {
  AgencyBankAccountDto,
  receiptService,
  isDstDepositoryAccount,
} from '@edge/api';
import { usePermissions } from '../../shell/context/PermissionContext';
import { useRole } from '../../shell/context/RoleContext';

interface BankAccountsTabProps {
  bankAccounts: AgencyBankAccountDto[];
  isLoading: boolean;
  onOpenAccountModal: () => void;
  onEditAccount: (acc: AgencyBankAccountDto) => void;
  onRefresh: () => Promise<void> | void;
}

export function BankAccountsTab({
  bankAccounts,
  isLoading,
  onOpenAccountModal,
  onEditAccount,
  onRefresh,
}: BankAccountsTabProps) {
  const { colors, isDark } = useTheme();
  const { currentRole } = useRole();
  const { isSuperAdmin, isAdmin, hasPermission } = usePermissions();

  const [activeMenuId, setActiveMenuId] = useState<string | null>(null);
  const [menuAnchor, setMenuAnchor] = useState<ActionPopoverAnchorRect | null>(null);
  const menuTriggerRefs = useRef<Record<string, View | null>>({});
  const [busyAccountId, setBusyAccountId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AgencyBankAccountDto | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const activeAccount = activeMenuId !== null
    ? bankAccounts.find((a) => a.id === activeMenuId) ?? null
    : null;

  const closeMenu = () => {
    setActiveMenuId(null);
    setMenuAnchor(null);
  };

  const openMenuForAccount = (accountId: string) => {
    if (activeMenuId === accountId) {
      closeMenu();
      return;
    }
    const triggerNode = menuTriggerRefs.current[accountId] ?? null;
    measureViewAnchor({ current: triggerNode }, (rect) => {
      setMenuAnchor(rect);
      setActiveMenuId(accountId);
    });
  };

  const canManageAccounts =
    isSuperAdmin ||
    isAdmin ||
    currentRole === 'Admin' ||
    currentRole === 'Cashier' ||
    hasPermission('bank_accounts.manage');

  const handleToggleStatus = async (acc: AgencyBankAccountDto) => {
    closeMenu();
    setBusyAccountId(acc.id);
    const nextActive = !acc.isActive;
    const [, err] = await receiptService.setAgencyBankAccountStatus(acc.id, nextActive);
    setBusyAccountId(null);

    if (err !== null) {
      toast.error(err);
      return;
    }

    toast.success(nextActive ? `${acc.bankName} set to Active.` : `${acc.bankName} set to Inactive.`);
    await onRefresh();
  };

  const handleConfirmDelete = async () => {
    if (deleteTarget === null) return;
    setIsDeleting(true);
    const [, err] = await receiptService.deleteAgencyBankAccount(deleteTarget.id);
    setIsDeleting(false);

    if (err !== null) {
      toast.error(err);
      setDeleteTarget(null);
      return;
    }

    toast.success('Depository bank account deleted.');
    setDeleteTarget(null);
    await onRefresh();
  };

  return (
    <View style={styles.container}>
      {/* Top Banner & Quick Action */}
      <View style={[styles.bannerRow, { backgroundColor: colors.cardBg, borderColor: colors.border }]}>
        <View style={styles.infoBox}>
          <Text style={[styles.infoTitle, { color: colors.text }]}>Authorized Government Depositary Banks (AGDB)</Text>
          <Text style={[styles.infoSubtitle, { color: colors.textMuted }]}>
            Depository accounts for Other Collections and Documentary Stamp Tax (DST) remittances.
          </Text>
        </View>

        {canManageAccounts && (
          <TouchableOpacity
            onPress={onOpenAccountModal}
            style={[styles.addAccountBtn, { backgroundColor: colors.brand.primary }]}
          >
            <Lucide name="plus" size={18} color="#fff" />
            <Text style={styles.addAccountBtnText}>Add Bank Account</Text>
          </TouchableOpacity>
        )}
      </View>

      {/* Account Cards */}
      {isLoading ? (
        <View style={styles.centerBox}>
          <ActivityIndicator size="large" color={colors.brand.primary} />
          <Text style={[styles.loadingText, { color: colors.textMuted }]}>Loading Bank Accounts...</Text>
        </View>
      ) : bankAccounts.length === 0 ? (
        <View style={[styles.emptyBox, { backgroundColor: colors.cardBg, borderColor: colors.border }]}>
          <Lucide name="credit-card" size={40} color={colors.neutral[400]} />
          <Text style={[styles.emptyTitle, { color: colors.text }]}>No Bank Accounts Registered</Text>
          <Text style={[styles.emptySub, { color: colors.textMuted }]}>
            Register Land Bank, DBP, or other AGDB depository accounts.
          </Text>
          {canManageAccounts && (
            <TouchableOpacity
              onPress={onOpenAccountModal}
              style={[styles.emptyActionBtn, { backgroundColor: colors.brand.primary }]}
            >
              <Text style={styles.emptyActionBtnText}>Register First Bank Account</Text>
            </TouchableOpacity>
          )}
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.accountGrid} showsVerticalScrollIndicator={false}>
          {bankAccounts.map((acc) => {
            const isMenuOpen = activeMenuId === acc.id;
            const isBusy = busyAccountId === acc.id;
            const depositsCount = acc.depositsCount ?? 0;
            const hasTransactions = acc.hasTransactions === true || depositsCount > 0;
            const isDstAccount = isDstDepositoryAccount(acc);

            return (
              <View
                key={acc.id}
                style={[
                  styles.accountCard,
                  {
                    backgroundColor: colors.cardBg,
                    borderColor: colors.border,
                  },
                ]}
              >
                <View style={[styles.cardHeader, { borderBottomColor: colors.neutral[100] }]}>
                  <View style={[styles.bankIconCircle, { backgroundColor: colors.brand.indigoLight }]}>
                    <Lucide name="credit-card" size={20} color={colors.brand.primary} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <View style={styles.bankNameRow}>
                      <Text style={[styles.bankName, { color: colors.text }]} numberOfLines={1}>
                        {acc.bankName}
                      </Text>
                      <View
                        style={[
                          styles.categoryBadge,
                          isDstAccount
                            ? { backgroundColor: isDark ? 'rgba(139,92,246,0.2)' : '#EDE9FE' }
                            : { backgroundColor: isDark ? 'rgba(59,130,246,0.2)' : '#DBEAFE' },
                        ]}
                      >
                        <Text
                          style={[
                            styles.categoryBadgeText,
                            { color: isDstAccount ? '#7C3AED' : '#1D4ED8' },
                          ]}
                        >
                          {isDstAccount ? 'DST' : 'OTHER'}
                        </Text>
                      </View>
                    </View>
                    <Text style={[styles.branchName, { color: colors.textMuted }]}>
                      {acc.branch !== null && acc.branch !== undefined && acc.branch.trim().length > 0
                        ? acc.branch
                        : 'Main Branch'}
                    </Text>
                  </View>

                  {canManageAccounts && (
                    <View
                      ref={(node) => {
                        menuTriggerRefs.current[acc.id] = node;
                      }}
                      collapsable={false}
                    >
                      <TouchableOpacity
                        disabled={isBusy}
                        onPress={() => openMenuForAccount(acc.id)}
                        style={[
                          styles.moreBtn,
                          {
                            backgroundColor: isMenuOpen ? colors.neutral[100] : 'transparent',
                          },
                        ]}
                        accessibilityLabel="Account actions"
                      >
                        {isBusy ? (
                          <ActivityIndicator size="small" color={colors.brand.primary} />
                        ) : (
                          <Lucide name="more-vertical" size={18} color={colors.neutral[700]} />
                        )}
                      </TouchableOpacity>
                    </View>
                  )}
                </View>

                <View style={styles.cardBody}>
                  <View style={styles.fieldRow}>
                    <Text style={[styles.fieldLabel, { color: colors.textMuted }]}>Account Name:</Text>
                    <Text style={[styles.fieldValue, { color: colors.text }]} numberOfLines={1}>
                      {acc.accountName}
                    </Text>
                  </View>
                  <View style={styles.fieldRow}>
                    <Text style={[styles.fieldLabel, { color: colors.textMuted }]}>Account Number:</Text>
                    <Text
                      style={[
                        styles.fieldValue,
                        { fontWeight: '700', fontFamily: 'monospace', color: colors.text },
                      ]}
                    >
                      {acc.accountNumber}
                    </Text>
                  </View>
                  <View style={styles.fieldRow}>
                    <Text style={[styles.fieldLabel, { color: colors.textMuted }]}>Fund Cluster:</Text>
                    <Text style={[styles.fieldValue, { color: colors.text }]} numberOfLines={1}>
                      {acc.fundCluster}
                    </Text>
                  </View>
                </View>

                <View style={[styles.cardFooter, { borderTopColor: colors.neutral[100] }]}>
                  <View style={styles.footerBadges}>
                    <View style={[styles.statusBadge, acc.isActive ? styles.statusActive : styles.statusInactive]}>
                      <Text style={[styles.statusText, acc.isActive ? styles.statusTextActive : styles.statusTextInactive]}>
                        {acc.isActive ? 'ACTIVE' : 'INACTIVE'}
                      </Text>
                    </View>
                    {depositsCount > 0 && (
                      <View style={[styles.txChip, { backgroundColor: colors.neutral[100] }]}>
                        <Text style={[styles.txChipText, { color: colors.textMuted }]}>
                          {depositsCount} {depositsCount === 1 ? 'deposit' : 'deposits'}
                        </Text>
                      </View>
                    )}
                  </View>
                  {acc.remarks !== null && acc.remarks !== undefined && acc.remarks.trim().length > 0 && (
                    <Text style={[styles.remarksText, { color: colors.neutral[400] }]} numberOfLines={1}>
                      {acc.remarks}
                    </Text>
                  )}
                </View>
              </View>
            );
          })}
        </ScrollView>
      )}

      <ActionPopoverMenu
        visible={activeAccount !== null}
        anchor={menuAnchor}
        onClose={closeMenu}
        menuWidth={184}
        estimatedMenuHeight={148}
      >
        {activeAccount !== null && (() => {
          const activeHasTx =
            activeAccount.hasTransactions === true || (activeAccount.depositsCount ?? 0) > 0;
          return (
            <>
              <TouchableOpacity
                onPress={() => {
                  const target = activeAccount;
                  closeMenu();
                  onEditAccount(target);
                }}
                style={styles.menuItem}
              >
                <Lucide name="edit-2" size={14} color={colors.text} />
                <Text style={[styles.menuItemText, { color: colors.text }]}>Edit</Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => void handleToggleStatus(activeAccount)}
                style={styles.menuItem}
              >
                <Lucide
                  name={activeAccount.isActive ? 'pause-circle' : 'check-circle'}
                  size={14}
                  color={activeAccount.isActive ? '#D97706' : '#059669'}
                />
                <Text
                  style={[
                    styles.menuItemText,
                    { color: activeAccount.isActive ? '#D97706' : '#059669' },
                  ]}
                >
                  {activeAccount.isActive ? 'Set Inactive' : 'Set Active'}
                </Text>
              </TouchableOpacity>

              <View style={[styles.menuDivider, { backgroundColor: colors.border }]} />

              <TouchableOpacity
                disabled={activeHasTx}
                onPress={() => {
                  const target = activeAccount;
                  closeMenu();
                  setDeleteTarget(target);
                }}
                style={[styles.menuItem, activeHasTx && styles.menuItemDisabled]}
              >
                <Lucide
                  name="trash-2"
                  size={14}
                  color={activeHasTx ? colors.neutral[400] : '#DC2626'}
                />
                <View style={{ flex: 1 }}>
                  <Text
                    style={[
                      styles.menuItemText,
                      { color: activeHasTx ? colors.neutral[400] : '#DC2626' },
                    ]}
                  >
                    Delete
                  </Text>
                  {activeHasTx && (
                    <Text style={[styles.menuItemHint, { color: colors.textMuted }]}>
                      Has transactions
                    </Text>
                  )}
                </View>
              </TouchableOpacity>
            </>
          );
        })()}
      </ActionPopoverMenu>

      <ConfirmationModal
        visible={deleteTarget !== null}
        title="Delete Depository Account"
        subtitle={
          deleteTarget !== null
            ? `Remove ${deleteTarget.bankName} (${deleteTarget.accountNumber})? This action cannot be undone.`
            : undefined
        }
        variant="danger"
        icon="trash-2"
        confirmText="Delete"
        cancelText="Cancel"
        isLoading={isDeleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    position: 'relative',
  },
  menuBackdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 50,
  },
  bannerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderRadius: 8,
    padding: 16,
    borderWidth: 1,
    marginBottom: 16,
    flexWrap: 'wrap',
    gap: 12,
  },
  infoBox: {
    flex: 1,
    minWidth: 260,
  },
  infoTitle: {
    fontSize: 14,
    fontWeight: '800',
  },
  infoSubtitle: {
    fontSize: 12,
    marginTop: 2,
  },
  addAccountBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 8,
  },
  addAccountBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#fff',
  },
  centerBox: {
    padding: 32,
    alignItems: 'center',
  },
  loadingText: {
    fontSize: 13,
    marginTop: 8,
  },
  emptyBox: {
    padding: 32,
    borderRadius: 8,
    alignItems: 'center',
    borderWidth: 1,
    marginTop: 10,
  },
  emptyTitle: {
    fontSize: 13,
    fontWeight: '700',
    marginTop: 8,
  },
  emptySub: {
    fontSize: 11,
    marginTop: 4,
    marginBottom: 12,
  },
  emptyActionBtn: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 6,
  },
  emptyActionBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#fff',
  },
  accountGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    paddingBottom: 60,
  },
  accountCard: {
    width: '100%',
    maxWidth: 380,
    borderRadius: 8,
    padding: 14,
    borderWidth: 1,
    shadowColor: '#000',
    shadowOpacity: 0.04,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
    overflow: 'visible',
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderBottomWidth: 1,
    paddingBottom: 10,
    marginBottom: 10,
  },
  bankIconCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    justifyContent: 'center',
    alignItems: 'center',
  },
  bankNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  bankName: {
    fontSize: 13,
    fontWeight: '800',
    flexShrink: 1,
  },
  categoryBadge: {
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 4,
  },
  categoryBadgeText: {
    fontSize: 9,
    fontWeight: '800',
  },
  branchName: {
    fontSize: 11,
    marginTop: 1,
  },
  menuAnchor: {
    position: 'relative',
  },
  moreBtn: {
    width: 32,
    height: 32,
    borderRadius: 6,
    justifyContent: 'center',
    alignItems: 'center',
  },
  actionMenu: {
    position: 'absolute',
    top: 36,
    right: 0,
    width: 176,
    borderRadius: 8,
    borderWidth: 1,
    paddingVertical: 4,
    shadowColor: '#000',
    shadowOpacity: 0.14,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 8,
    zIndex: 120,
  },
  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  menuItemDisabled: {
    opacity: 0.55,
  },
  menuItemText: {
    fontSize: 12,
    fontWeight: '600',
  },
  menuItemHint: {
    fontSize: 10,
    marginTop: 1,
  },
  menuDivider: {
    height: 1,
    marginVertical: 3,
  },
  cardBody: {
    gap: 6,
    marginBottom: 10,
  },
  fieldRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
  },
  fieldLabel: {
    fontSize: 11,
  },
  fieldValue: {
    fontSize: 11,
    flexShrink: 1,
    textAlign: 'right',
  },
  cardFooter: {
    borderTopWidth: 1,
    paddingTop: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  footerBadges: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  statusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 4,
  },
  statusActive: {
    backgroundColor: '#DCFCE7',
  },
  statusInactive: {
    backgroundColor: '#F1F5F9',
  },
  statusText: {
    fontSize: 9,
    fontWeight: '800',
  },
  statusTextActive: {
    color: '#15803D',
  },
  statusTextInactive: {
    color: '#64748B',
  },
  txChip: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 4,
  },
  txChipText: {
    fontSize: 10,
    fontWeight: '600',
  },
  remarksText: {
    fontSize: 11,
    maxWidth: 150,
  },
});
