import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Icon, useTheme } from '@edge/ui';
import {
  DirectoryRoleOption,
  resolveEffectiveTenantId,
  useEligibleColleagues,
} from '@edge/api';
import { useAuthContext } from '../../features/auth/context/AuthContext';

export interface TenantParticipantPickerProps {
  scope?: 'IntraRegional' | 'InterRegional';
  lockedTenantId?: string | null;
  selectedUserIds: string[];
  onSelectedUserIdsChange: (userIds: string[]) => void;
  excludeUserIds?: string[];
  label?: string;
  listMaxHeight?: number;
  enabled?: boolean;
}

const FALLBACK_ROLE_OPTIONS: DirectoryRoleOption[] = [
  { key: 'accountant', name: 'Accountant', shortLabel: 'Accountant' },
  { key: 'cashier', name: 'Cashier', shortLabel: 'Cashier' },
  { key: 'regional_director', name: 'Regional Director', shortLabel: 'RD' },
  { key: 'evaluator', name: 'Evaluator', shortLabel: 'Evaluator' },
  { key: 'chief_of_eod', name: 'Chief of EOD', shortLabel: 'Chief of EOD' },
  { key: 'legal', name: 'Legal Officer', shortLabel: 'Legal' },
  { key: 'admin', name: 'Administrator', shortLabel: 'Admin' },
];

export const TenantParticipantPicker: React.FC<TenantParticipantPickerProps> = ({
  scope = 'IntraRegional',
  lockedTenantId,
  selectedUserIds,
  onSelectedUserIdsChange,
  excludeUserIds,
  label,
  listMaxHeight = 180,
  enabled = true,
}) => {
  const { colors, isDark } = useTheme();
  const { user: currentUser } = useAuthContext();

  const [searchQuery, setSearchQuery] = useState<string>('');
  const [debouncedSearch, setDebouncedSearch] = useState<string>('');
  const [selectedTenantId, setSelectedTenantId] = useState<string>('all');
  const [selectedRole, setSelectedRole] = useState<string>('all');
  const [scopePruneNotice, setScopePruneNotice] = useState<string | null>(null);

  const userTenantMapRef = useRef<Map<string, string>>(new Map());
  const prevScopeRef = useRef<'IntraRegional' | 'InterRegional'>(scope);
  const selectedUserIdsRef = useRef<string[]>(selectedUserIds);
  selectedUserIdsRef.current = selectedUserIds;
  const onSelectedChangeRef = useRef(onSelectedUserIdsChange);
  onSelectedChangeRef.current = onSelectedUserIdsChange;

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchQuery.trim());
    }, 250);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  const homeTenantFallback = lockedTenantId ?? currentUser?.tenantId ?? resolveEffectiveTenantId() ?? null;
  const effectiveTargetTenantId =
    scope === 'IntraRegional'
      ? homeTenantFallback ?? undefined
      : selectedTenantId !== 'all'
        ? selectedTenantId
        : undefined;

  const {
    members,
    totalCount,
    callerTenantId,
    availableRoles,
    availableRegions,
    isLoading,
    isValidating,
    isError,
  } = useEligibleColleagues({
    scope,
    targetTenantId: effectiveTargetTenantId,
    role: selectedRole !== 'all' ? selectedRole : undefined,
    search: debouncedSearch.length > 0 ? debouncedSearch : undefined,
    excludeSelf: true,
    pageSize: 200,
    enabled,
  });

  // Track known userId -> tenantId so switching InterRegional -> IntraRegional cleanly prunes cross-region picks
  useEffect(() => {
    members.forEach((m) => {
      if (m.userId && m.tenantId) {
        userTenantMapRef.current.set(m.userId, m.tenantId);
      }
    });
  }, [members]);

  // Synchronize region filter and prune cross-region selections when Access Scope switches
  useEffect(() => {
    const prevScope = prevScopeRef.current;
    prevScopeRef.current = scope;

    if (prevScope === scope) return;

    if (scope === 'IntraRegional') {
      setSelectedTenantId('all');
      const allowedTenantId = lockedTenantId ?? callerTenantId ?? homeTenantFallback;
      if (allowedTenantId) {
        const currentSelected = selectedUserIdsRef.current;
        const retained = currentSelected.filter((uid) => {
          const knownTenant = userTenantMapRef.current.get(uid);
          return knownTenant === undefined || knownTenant === allowedTenantId;
        });
        if (retained.length !== currentSelected.length) {
          onSelectedChangeRef.current(retained);
          setScopePruneNotice('Removed cross-region selections for Regional Only scope.');
          setTimeout(() => setScopePruneNotice(null), 3500);
        }
      }
    } else {
      setScopePruneNotice(null);
      setSelectedTenantId('all');
    }
  }, [scope, lockedTenantId, callerTenantId, homeTenantFallback]);

  const roleOptions = useMemo<DirectoryRoleOption[]>(() => {
    if (availableRoles.length > 0) {
      return availableRoles;
    }
    return FALLBACK_ROLE_OPTIONS;
  }, [availableRoles]);

  // Reset selectedRole if a custom role disappears after changing region/scope
  useEffect(() => {
    if (selectedRole === 'all') return;
    const stillExists = roleOptions.some(
      (r) => r.key.toLowerCase() === selectedRole.toLowerCase()
    );
    if (!stillExists) {
      setSelectedRole('all');
    }
  }, [roleOptions, selectedRole]);

  const visibleMembers = useMemo(() => {
    const excludeSet = new Set<string>();
    if (excludeUserIds !== undefined) {
      for (const id of excludeUserIds) {
        excludeSet.add(id.toLowerCase());
      }
    }
    if (currentUser?.id !== undefined && currentUser.id.trim().length > 0) {
      excludeSet.add(currentUser.id.toLowerCase());
    }
    return members.filter((m) => !excludeSet.has(m.userId.toLowerCase()));
  }, [members, excludeUserIds, currentUser?.id]);

  const homeRegionLabel = useMemo(() => {
    const match =
      availableRegions.find((r) => r.tenantId === (lockedTenantId ?? callerTenantId ?? homeTenantFallback)) ??
      availableRegions[0];
    if (match) {
      return match.tenantName || match.tenantCode || 'My Regional Office';
    }
    return 'My Regional Office';
  }, [availableRegions, lockedTenantId, callerTenantId, homeTenantFallback]);

  const isAllSelected =
    visibleMembers.length > 0 && visibleMembers.every((u) => selectedUserIds.includes(u.userId));

  const handleToggleUser = (userId: string) => {
    const updated = selectedUserIds.includes(userId)
      ? selectedUserIds.filter((id) => id !== userId)
      : [...selectedUserIds, userId];
    onSelectedUserIdsChange(updated);
  };

  const handleSelectAllToggle = () => {
    if (isAllSelected) {
      const matchIds = new Set(visibleMembers.map((u) => u.userId));
      onSelectedUserIdsChange(selectedUserIds.filter((id) => !matchIds.has(id)));
    } else {
      onSelectedUserIdsChange(
        Array.from(new Set([...selectedUserIds, ...visibleMembers.map((u) => u.userId)]))
      );
    }
  };

  const activeRegionHeader =
    scope === 'IntraRegional'
      ? homeRegionLabel
      : selectedTenantId === 'all'
        ? 'All Regions'
        : availableRegions.find((r) => r.tenantId === selectedTenantId)?.tenantCode ??
          availableRegions.find((r) => r.tenantId === selectedTenantId)?.tenantName ??
          'Selected Region';

  return (
    <View style={styles.container}>
      {label !== undefined && <Text style={[styles.fieldLabel, { color: colors.text }]}>{label}</Text>}

      {/* Search Input */}
      <View
        style={[
          styles.searchBoxWrapper,
          {
            borderColor: colors.border,
            backgroundColor: isDark ? colors.neutral[900] : colors.neutral[50],
          },
        ]}
      >
        <Icon name="search" size={14} color={colors.textMuted} />
        <TextInput
          style={[styles.searchInput, { color: colors.text }]}
          placeholder="Search officer by name, email, or role..."
          placeholderTextColor={isDark ? 'rgba(148, 163, 184, 0.55)' : 'rgba(100, 116, 139, 0.6)'}
          value={searchQuery}
          onChangeText={setSearchQuery}
        />
        {isValidating && <ActivityIndicator size="small" color={colors.brand.primary} />}
      </View>

      {/* Region Filter Row */}
      <View style={styles.filterGroup}>
        <Text style={[styles.filterLabel, { color: colors.textMuted }]}>Region</Text>
        {scope === 'IntraRegional' ? (
          <View
            style={[
              styles.lockedRegionBadge,
              {
                borderColor: colors.brand.primary + '55',
                backgroundColor: colors.brand.primary + '14',
              },
            ]}
          >
            <Icon name="shield" size={12} color={colors.brand.primary} />
            <Text style={[styles.lockedRegionText, { color: colors.brand.primary }]} numberOfLines={1}>
              {homeRegionLabel}
            </Text>
          </View>
        ) : (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.pillsRow}
          >
            <Pressable
              style={[
                styles.filterPill,
                { borderColor: colors.border },
                selectedTenantId === 'all' && {
                  backgroundColor: colors.brand.primary,
                  borderColor: colors.brand.primary,
                },
              ]}
              onPress={() => setSelectedTenantId('all')}
            >
              <Text
                style={[
                  styles.filterPillText,
                  { color: selectedTenantId === 'all' ? '#FFFFFF' : colors.text },
                ]}
              >
                All Regions
              </Text>
            </Pressable>
            {availableRegions.map((region) => {
              const isActive = selectedTenantId === region.tenantId;
              return (
                <Pressable
                  key={region.tenantId}
                  style={[
                    styles.filterPill,
                    { borderColor: colors.border },
                    isActive && {
                      backgroundColor: colors.brand.primary,
                      borderColor: colors.brand.primary,
                    },
                  ]}
                  onPress={() => setSelectedTenantId(region.tenantId)}
                >
                  <Text
                    style={[
                      styles.filterPillText,
                      { color: isActive ? '#FFFFFF' : colors.text },
                    ]}
                  >
                    {region.tenantCode || region.tenantName}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        )}
      </View>

      {/* Role Filter Row */}
      <View style={styles.filterGroup}>
        <Text style={[styles.filterLabel, { color: colors.textMuted }]}>Role</Text>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.pillsRow}
        >
          <Pressable
            style={[
              styles.filterPill,
              { borderColor: colors.border },
              selectedRole === 'all' && {
                backgroundColor: colors.brand.primary,
                borderColor: colors.brand.primary,
              },
            ]}
            onPress={() => setSelectedRole('all')}
          >
            <Text
              style={[
                styles.filterPillText,
                { color: selectedRole === 'all' ? '#FFFFFF' : colors.text },
              ]}
            >
              All
            </Text>
          </Pressable>
          {roleOptions.map((roleOpt) => {
            const isActive = selectedRole.toLowerCase() === roleOpt.key.toLowerCase();
            return (
              <Pressable
                key={roleOpt.key}
                style={[
                  styles.filterPill,
                  { borderColor: colors.border },
                  isActive && {
                    backgroundColor: colors.brand.primary,
                    borderColor: colors.brand.primary,
                  },
                ]}
                onPress={() => setSelectedRole(roleOpt.key)}
              >
                <Text
                  style={[
                    styles.filterPillText,
                    { color: isActive ? '#FFFFFF' : colors.text },
                  ]}
                >
                  {roleOpt.shortLabel || roleOpt.name}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      {scopePruneNotice !== null && (
        <Text style={[styles.pruneNotice, { color: colors.brand.primary }]}>
          {scopePruneNotice}
        </Text>
      )}

      {/* Results List */}
      <View style={[styles.suggestionsBox, { backgroundColor: colors.cardBg, borderColor: colors.border }]}>
        <View style={[styles.suggestionsHeaderRow, { borderBottomColor: colors.border }]}>
          <Text style={[styles.suggestionHeader, { color: colors.textMuted }]} numberOfLines={1}>
            {activeRegionHeader} ({visibleMembers.length}
            {totalCount > visibleMembers.length && visibleMembers.length > 0 ? ` of ${totalCount}` : ''})
          </Text>
          {visibleMembers.length > 0 && (
            <Pressable onPress={handleSelectAllToggle} hitSlop={8}>
              <Text style={[styles.selectAllText, { color: colors.brand.primary }]}>
                {isAllSelected ? 'Deselect All' : `Select All (${visibleMembers.length})`}
              </Text>
            </Pressable>
          )}
        </View>
        <ScrollView style={[styles.membersListScroll, { maxHeight: listMaxHeight }]} nestedScrollEnabled>
          {isError ? (
            <View style={styles.emptyContainer}>
              <Text style={[styles.emptyText, { color: '#EF4444' }]}>
                Unable to load regional officers. Please try again.
              </Text>
            </View>
          ) : isLoading && visibleMembers.length === 0 ? (
            <View style={styles.loadingRow}>
              <ActivityIndicator size="small" color={colors.brand.primary} />
              <Text style={[styles.emptyText, { color: colors.textMuted }]}>Loading officers...</Text>
            </View>
          ) : visibleMembers.length === 0 ? (
            <View style={styles.emptyContainer}>
              <Text style={[styles.emptyText, { color: colors.textMuted }]}>
                No matching officers found.
              </Text>
            </View>
          ) : (
            visibleMembers.map((u) => {
              const isSelected = selectedUserIds.includes(u.userId);
              const regionText = u.tenantCode || u.tenantName || 'Regional Office';
              const subUnit = u.fieldOfficeName || u.division || '';
              return (
                <Pressable
                  key={u.userId}
                  style={({ pressed }) => [
                    styles.suggestionItem,
                    { borderBottomColor: colors.border },
                    isSelected && {
                      backgroundColor: isDark
                        ? 'rgba(59, 130, 246, 0.15)'
                        : 'rgba(59, 130, 246, 0.08)',
                    },
                    pressed && { opacity: 0.8 },
                  ]}
                  onPress={() => handleToggleUser(u.userId)}
                >
                  <Icon
                    name={isSelected ? 'check-square' : 'square'}
                    size={18}
                    color={isSelected ? colors.brand.primary : colors.textMuted}
                  />
                  <View style={styles.itemInfo}>
                    <View style={styles.itemTopLine}>
                      <Text style={[styles.itemName, { color: colors.text }]} numberOfLines={1}>
                        {u.fullName}
                      </Text>
                      {u.roleName ? (
                        <View
                          style={[
                            styles.roleTag,
                            {
                              backgroundColor: isDark
                                ? 'rgba(59, 130, 246, 0.2)'
                                : 'rgba(59, 130, 246, 0.1)',
                            },
                          ]}
                        >
                          <Text style={[styles.roleTagText, { color: colors.brand.primary }]} numberOfLines={1}>
                            {u.roleName}
                          </Text>
                        </View>
                      ) : null}
                    </View>
                    <Text style={[styles.itemOffice, { color: colors.textMuted }]} numberOfLines={1}>
                      {u.email} • {regionText}
                      {subUnit ? ` • ${subUnit}` : ''}
                    </Text>
                  </View>
                </Pressable>
              );
            })
          )}
        </ScrollView>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    gap: 8,
  },
  fieldLabel: {
    fontSize: 13,
    fontWeight: '600',
  },
  searchBoxWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: 13,
    padding: 0,
  },
  filterGroup: {
    gap: 4,
  },
  filterLabel: {
    fontSize: 11,
    fontWeight: '600',
  },
  lockedRegionBadge: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 12,
    borderWidth: 1,
  },
  lockedRegionText: {
    fontSize: 11,
    fontWeight: '700',
  },
  pillsRow: {
    flexDirection: 'row',
    gap: 6,
    paddingVertical: 2,
  },
  filterPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    borderWidth: 1,
  },
  filterPillText: {
    fontSize: 11,
    fontWeight: '600',
  },
  pruneNotice: {
    fontSize: 11,
    fontWeight: '500',
  },
  suggestionsBox: {
    borderWidth: 1,
    borderRadius: 8,
    overflow: 'hidden',
  },
  suggestionsHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderBottomWidth: 1,
  },
  suggestionHeader: {
    flex: 1,
    fontSize: 11,
    fontWeight: '600',
    textTransform: 'uppercase',
  },
  selectAllText: {
    fontSize: 11,
    fontWeight: '700',
  },
  membersListScroll: {
    maxHeight: 180,
  },
  suggestionItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 10,
  },
  itemInfo: {
    flex: 1,
    gap: 2,
  },
  itemTopLine: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  itemName: {
    flex: 1,
    fontSize: 13,
    fontWeight: '600',
  },
  roleTag: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
    maxWidth: 140,
  },
  roleTagText: {
    fontSize: 10,
    fontWeight: '700',
  },
  itemOffice: {
    fontSize: 11,
  },
  emptyContainer: {
    padding: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    padding: 16,
  },
  emptyText: {
    fontSize: 12,
  },
});
