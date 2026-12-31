import React, { useRef, useState } from 'react';
import {
  StyleSheet,
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  Platform,
} from 'react-native';
import {
  Icon as Lucide,
  useTheme,
  ActionPopoverMenu,
  ActionPopoverAnchorRect,
  measureViewAnchor,
} from '@edge/ui';
import { usePermissions } from '../../shell/context/PermissionContext';
import { useRole } from '../../shell/context/RoleContext';
import { OrBookletDto } from '@edge/api';

interface OrBookletsTabProps {
  booklets: OrBookletDto[];
  isLoading: boolean;
  onOpenBundleModal: () => void;
  onEditBooklet?: (b: OrBookletDto) => void;
  onTransferBooklet?: (b: OrBookletDto) => void;
}

const isBookletActive = (status: unknown): boolean => {
  return status === 'Active' || status === 0;
};

const isBookletExhausted = (status: unknown): boolean => {
  return status === 'Exhausted' || status === 1;
};

const getBookletStatusLabel = (status: unknown): string => {
  if (isBookletActive(status)) return 'ACTIVE';
  if (isBookletExhausted(status)) return 'EXHAUSTED';
  if (status === 'Cancelled' || status === 2) return 'CANCELLED';
  if (status === 'Archived' || status === 3) return 'ARCHIVED';
  return String(status ?? '').toUpperCase();
};

export function OrBookletsTab({
  booklets,
  isLoading,
  onOpenBundleModal,
  onEditBooklet,
  onTransferBooklet,
}: OrBookletsTabProps) {
  const { colors } = useTheme();
  const [activeMenuId, setActiveMenuId] = useState<string | null>(null);
  const [menuAnchor, setMenuAnchor] = useState<ActionPopoverAnchorRect | null>(null);
  const menuTriggerRefs = useRef<Record<string, View | null>>({});

  const activeBooklet = activeMenuId !== null
    ? booklets.find((b) => b.id === activeMenuId) ?? null
    : null;

  const closeMenu = () => {
    setActiveMenuId(null);
    setMenuAnchor(null);
  };

  const openMenuForBooklet = (bookletId: string) => {
    if (activeMenuId === bookletId) {
      closeMenu();
      return;
    }
    const triggerNode = menuTriggerRefs.current[bookletId] ?? null;
    measureViewAnchor({ current: triggerNode }, (rect) => {
      setMenuAnchor(rect);
      setActiveMenuId(bookletId);
    });
  };
  const { currentRole } = useRole();
  const { hasPermission, isSuperAdmin, isAdmin, canVerifyCashier } = usePermissions();

  const isCashierOrRegionalAdmin =
    isSuperAdmin ||
    isAdmin ||
    currentRole === 'Admin' ||
    currentRole === 'Cashier' ||
    canVerifyCashier;

  const canRegisterBundle = isCashierOrRegionalAdmin || hasPermission('receipts.bundle_entry');
  const canEditSeries = isCashierOrRegionalAdmin || hasPermission('receipts.edit') || hasPermission('receipts.bundle_entry');
  const canTransferCustody = isCashierOrRegionalAdmin || hasPermission('receipts.bundle_entry') || hasPermission('receipts.edit');

  if (isLoading) {
    return (
      <View style={styles.centerBox}>
        <ActivityIndicator size="large" color={colors.brand.primary} />
        <Text style={[styles.loadingText, { color: colors.textMuted }]}>Loading OR Booklets...</Text>
      </View>
    );
  }

  const activeCount = booklets.filter((b) => isBookletActive(b.status)).length;
  const exhaustedCount = booklets.filter((b) => isBookletExhausted(b.status)).length;
  const totalRemaining = booklets
    .filter((b) => isBookletActive(b.status))
    .reduce((sum, b) => sum + (b.remainingCount || 0), 0);

  return (
    <View style={styles.container}>
      {/* Top Banner Stats */}
      <View style={styles.statsRow}>
        <View style={[styles.statCard, { backgroundColor: colors.cardBg, borderColor: colors.border }]}>
          <Lucide name="book-open" size={20} color={colors.brand.primary} />
          <Text style={[styles.statNumber, { color: colors.text }]}>{activeCount}</Text>
          <Text style={[styles.statLabel, { color: colors.textMuted }]}>Active Booklets</Text>
        </View>
        <View style={[styles.statCard, { backgroundColor: colors.cardBg, borderColor: colors.border }]}>
          <Lucide name="layers" size={20} color={colors.semantic.success} />
          <Text style={[styles.statNumber, { color: colors.text }]}>{totalRemaining}</Text>
          <Text style={[styles.statLabel, { color: colors.textMuted }]}>Available Receipts (Pieces)</Text>
        </View>
        <View style={[styles.statCard, { backgroundColor: colors.cardBg, borderColor: colors.border }]}>
          <Lucide name="archive" size={20} color={colors.neutral[600]} />
          <Text style={[styles.statNumber, { color: colors.text }]}>{exhaustedCount}</Text>
          <Text style={[styles.statLabel, { color: colors.textMuted }]}>Exhausted / Completed</Text>
        </View>
        {canRegisterBundle && (
          <TouchableOpacity
            onPress={onOpenBundleModal}
            style={[styles.addBundleBtn, { backgroundColor: colors.brand.primary }]}
          >
            <Lucide name="plus" size={18} color="#fff" />
            <Text style={styles.addBundleBtnText}>Register Booklet Bundle</Text>
          </TouchableOpacity>
        )}
      </View>

      {/* Booklets Feed */}
      {booklets.length === 0 ? (
        <View style={[styles.emptyState, { backgroundColor: colors.cardBg, borderColor: colors.border }]}>
          <Lucide name="book" size={48} color={colors.neutral[400]} />
          <Text style={[styles.emptyTitle, { color: colors.text }]}>No OR Booklets Registered</Text>
          <Text style={[styles.emptySubtitle, { color: colors.textMuted }]}>
            Register accountable form 51 bundles (50 pcs per booklet) to start issuing sequential official receipts.
          </Text>
          {canRegisterBundle && (
            <TouchableOpacity
              onPress={onOpenBundleModal}
              style={[styles.emptyActionBtn, { backgroundColor: colors.brand.primary }]}
            >
              <Text style={styles.emptyActionBtnText}>Register First Booklet</Text>
            </TouchableOpacity>
          )}
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.bookletGrid} showsVerticalScrollIndicator={false}>
          {booklets.map((b) => {
            const percentUsed = b.totalCount > 0 ? Math.round((b.issuedCount / b.totalCount) * 100) : 0;
            const isActive = isBookletActive(b.status);
            const isEditable = b.issuedCount === 0;
            const isMenuOpen = activeMenuId === b.id;

            return (
              <View
                key={b.id}
                style={[
                  styles.bookletCard,
                  { backgroundColor: colors.cardBg, borderColor: colors.border },
                  !isActive && styles.bookletCardInactive,
                  isMenuOpen && { zIndex: 999, elevation: 30 },
                ]}
              >
                <View style={[styles.bookletHeader, isMenuOpen && { zIndex: 1000 }]}>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.bookletNum, { color: colors.text }]}>{b.bookletNumber}</Text>
                    <Text style={[styles.seriesRange, { color: colors.neutral[600] }]}>
                      {b.formattedStartNumber} → {b.formattedEndNumber}
                    </Text>
                  </View>

                  <View style={styles.headerRight}>
                    <View style={[styles.statusBadge, isActive ? styles.statusActive : styles.statusExhausted]}>
                      <Text style={[styles.statusText, isActive ? styles.statusTextActive : styles.statusTextExhausted]}>
                        {getBookletStatusLabel(b.status)}
                      </Text>
                    </View>

                    {/* 3-dots Kebab Action Button */}
                    <View
                      ref={(node) => {
                        menuTriggerRefs.current[b.id] = node;
                      }}
                      collapsable={false}
                    >
                      <TouchableOpacity
                        activeOpacity={0.7}
                        onPress={() => openMenuForBooklet(b.id)}
                        style={[
                          styles.kebabBtn,
                          { backgroundColor: isMenuOpen ? colors.brand.indigoLight : colors.neutral[100] },
                        ]}
                      >
                        <Lucide
                          name="more-vertical"
                          size={16}
                          color={isMenuOpen ? colors.brand.primary : colors.neutral[700]}
                        />
                      </TouchableOpacity>
                    </View>
                  </View>
                </View>

                {/* Progress Bar */}
                <View style={styles.progressContainer}>
                  <View style={[styles.progressTrack, { backgroundColor: colors.neutral[200] }]}>
                    <View style={[styles.progressFill, { width: `${Math.min(100, percentUsed)}%`, backgroundColor: colors.brand.primary }]} />
                  </View>
                  <View style={styles.progressMeta}>
                    <Text style={[styles.progressText, { color: colors.textMuted }]}>
                      Next Serial: <Text style={{ fontWeight: '700', color: colors.text }}>{b.formattedCurrentNumber}</Text>
                    </Text>
                    <Text style={[styles.progressText, { color: colors.textMuted }]}>
                      {b.issuedCount}/{b.totalCount} ({percentUsed}%)
                    </Text>
                  </View>
                </View>

                {/* Metadata */}
                <View style={[styles.bookletFooter, { borderTopColor: colors.border }]}>
                  <View style={[styles.metaItem, { flex: 1 }]}>
                    <Lucide name={b.assignedCashiers && b.assignedCashiers.length > 1 ? 'users' : 'user'} size={14} color={colors.brand.primary} />
                    <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                      <Text style={[styles.metaText, { color: colors.text, fontWeight: '600' }]} numberOfLines={1}>
                        {b.assignedUserNames && b.assignedUserNames.length > 0
                          ? b.assignedUserNames.join(', ')
                          : b.assignedUserName ?? 'All Cashiers (Unassigned)'}
                      </Text>
                      {b.assignedCashiers && b.assignedCashiers.length > 1 && (
                        <View style={{ backgroundColor: colors.brand.indigoLight, paddingHorizontal: 6, paddingVertical: 1, borderRadius: 4 }}>
                          <Text style={{ fontSize: 9, color: colors.brand.primary, fontWeight: '700' }}>
                            Shared ({b.assignedCashiers.length})
                          </Text>
                        </View>
                      )}
                    </View>
                  </View>
                  <View style={styles.metaItem}>
                    <Lucide name="calendar" size={14} color={colors.neutral[500]} />
                    <Text style={[styles.metaText, { color: colors.neutral[600] }]}>
                      {new Date(b.receivedDate).toLocaleDateString()}
                    </Text>
                  </View>
                </View>
              </View>
            );
          })}
        </ScrollView>
      )}

      <ActionPopoverMenu
        visible={activeBooklet !== null && (canEditSeries || canTransferCustody)}
        anchor={menuAnchor}
        onClose={closeMenu}
        menuWidth={206}
        estimatedMenuHeight={110}
      >
        {activeBooklet !== null && (
          <>
            {canEditSeries && (
              activeBooklet.issuedCount === 0 ? (
                <TouchableOpacity
                  activeOpacity={0.7}
                  onPress={() => {
                    const target = activeBooklet;
                    closeMenu();
                    onEditBooklet?.(target);
                  }}
                  style={styles.popoverItem}
                >
                  <Lucide name="edit-3" size={15} color={colors.text} />
                  <Text style={[styles.popoverText, { color: colors.text }]}>Edit Series</Text>
                </TouchableOpacity>
              ) : (
                <View style={[styles.popoverItem, { opacity: 0.55 }]}>
                  <Lucide name="lock" size={15} color={colors.neutral[400]} />
                  <View>
                    <Text style={[styles.popoverText, { color: colors.textMuted }]}>Edit Series</Text>
                    <Text style={{ fontSize: 9, color: colors.neutral[400], fontWeight: '500' }}>
                      Locked ({activeBooklet.issuedCount} issued)
                    </Text>
                  </View>
                </View>
              )
            )}

            {canTransferCustody && (
              <TouchableOpacity
                activeOpacity={0.7}
                onPress={() => {
                  const target = activeBooklet;
                  closeMenu();
                  onTransferBooklet?.(target);
                }}
                style={[styles.popoverItem, canEditSeries && { borderTopWidth: 1, borderTopColor: colors.border }]}
              >
                <Lucide name="repeat" size={15} color={colors.brand.primary} />
                <Text style={[styles.popoverText, { color: colors.brand.primary, fontWeight: '700' }]}>
                  Add / Transfer Custody
                </Text>
              </TouchableOpacity>
            )}
          </>
        )}
      </ActionPopoverMenu>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  centerBox: {
    padding: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  loadingText: {
    fontSize: 13,
    marginTop: 8,
  },
  statsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    marginBottom: 16,
  },
  statCard: {
    flex: 1,
    minWidth: 160,
    borderRadius: 8,
    padding: 14,
    borderWidth: 1,
  },
  statNumber: {
    fontSize: 22,
    fontWeight: '800',
    marginVertical: 4,
  },
  statLabel: {
    fontSize: 11,
    fontWeight: '600',
  },
  addBundleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: 8,
    paddingHorizontal: 16,
    paddingVertical: 12,
    minWidth: 200,
  },
  addBundleBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#fff',
  },
  emptyState: {
    alignItems: 'center',
    justifyContent: 'center',
    padding: 32,
    borderRadius: 12,
    borderWidth: 1,
    marginTop: 12,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '700',
    marginTop: 12,
  },
  emptySubtitle: {
    fontSize: 13,
    textAlign: 'center',
    maxWidth: 400,
    marginTop: 6,
    marginBottom: 16,
  },
  emptyActionBtn: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 8,
  },
  emptyActionBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#fff',
  },
  bookletGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    paddingBottom: 24,
  },
  bookletCard: {
    width: '100%',
    maxWidth: 380,
    borderRadius: 8,
    padding: 14,
    borderWidth: 1,
    shadowColor: '#000',
    shadowOpacity: 0.06,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
    position: 'relative',
  },
  bookletCardInactive: {
    backgroundColor: '#F8FAFC',
    opacity: 0.8,
  },
  bookletHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 8,
    position: 'relative',
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  bookletNum: {
    fontSize: 13,
    fontWeight: '800',
  },
  seriesRange: {
    fontSize: 11,
    marginTop: 2,
    fontFamily: 'monospace',
  },
  statusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 4,
  },
  statusActive: {
    backgroundColor: '#DCFCE7',
  },
  statusExhausted: {
    backgroundColor: '#F1F5F9',
  },
  statusText: {
    fontSize: 10,
    fontWeight: '800',
  },
  statusTextActive: {
    color: '#15803D',
  },
  statusTextExhausted: {
    color: '#64748B',
  },
  kebabBtn: {
    width: 30,
    height: 30,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
    ...Platform.select({
      web: { cursor: 'pointer' },
    }),
  },
  popoverMenu: {
    position: 'absolute',
    top: 36,
    right: 0,
    width: 190,
    borderRadius: 8,
    borderWidth: 1,
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
    elevation: 99,
    zIndex: 9999,
    paddingVertical: 4,
  },
  popoverItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    ...Platform.select({
      web: { cursor: 'pointer' },
    }),
  },
  popoverText: {
    fontSize: 13,
    fontWeight: '600',
  },
  progressContainer: {
    marginVertical: 10,
  },
  progressTrack: {
    height: 8,
    borderRadius: 4,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 4,
  },
  progressMeta: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 4,
  },
  progressText: {
    fontSize: 11,
  },
  bookletFooter: {
    borderTopWidth: 1,
    paddingTop: 8,
    marginTop: 4,
    gap: 4,
  },
  metaItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  metaText: {
    fontSize: 11,
  },
});
