import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { FormFieldInput, Icon, ModalDialog, useTheme } from '@edge/ui';
import {
  DirectoryRoleOption,
  EligibleColleague,
  useEligibleColleagues,
} from '@edge/api';
import { createDirectMeetingSchema, CreateDirectMeetingFormValues } from '../schemas/meetSchemas';

interface CreateDirectMeetingModalProps {
  visible: boolean;
  onClose: () => void;
  onSubmit: (values: CreateDirectMeetingFormValues) => Promise<void>;
  isSubmitting: boolean;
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

export const CreateDirectMeetingModal: React.FC<CreateDirectMeetingModalProps> = ({
  visible,
  onClose,
  onSubmit,
  isSubmitting,
}) => {
  const { colors, isDark } = useTheme();
  const [selectedTenantId, setSelectedTenantId] = useState<string>('all');
  const [selectedRole, setSelectedRole] = useState<string>('all');
  const [debouncedQuery, setDebouncedQuery] = useState<string>('');

  const { control, handleSubmit, setValue, reset } = useForm<CreateDirectMeetingFormValues>({
    resolver: zodResolver(createDirectMeetingSchema),
    defaultValues: {
      colleagueEmailOrId: '',
      title: '',
      scope: 'IntraRegional',
    },
  });

  const colleagueQuery = useWatch({ control, name: 'colleagueEmailOrId' }) || '';
  const scope = useWatch({ control, name: 'scope' }) || 'IntraRegional';

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(colleagueQuery.trim());
    }, 250);
    return () => clearTimeout(timer);
  }, [colleagueQuery]);

  const {
    members,
    availableRoles,
    availableRegions,
    isLoading,
    isValidating,
  } = useEligibleColleagues({
    scope,
    targetTenantId:
      scope === 'InterRegional' && selectedTenantId !== 'all' ? selectedTenantId : undefined,
    role: selectedRole !== 'all' ? selectedRole : undefined,
    search: debouncedQuery.length > 0 ? debouncedQuery : undefined,
    excludeSelf: true,
    pageSize: 30,
    enabled: visible,
  });

  const roleOptions = availableRoles.length > 0 ? availableRoles : FALLBACK_ROLE_OPTIONS;

  const matchingUsers = useMemo(() => {
    const q = colleagueQuery.trim().toLowerCase();
    const shouldShowList =
      q.length > 0 || selectedRole !== 'all' || (scope === 'InterRegional' && selectedTenantId !== 'all');
    if (!shouldShowList) return [];
    return members.filter((u) => u.email.toLowerCase() !== q).slice(0, 8);
  }, [members, colleagueQuery, selectedRole, scope, selectedTenantId]);

  const handleScopeSwitch = (nextScope: 'IntraRegional' | 'InterRegional') => {
    setValue('scope', nextScope, { shouldValidate: true });
    setSelectedTenantId('all');
  };

  const handleSelectUser = (officer: EligibleColleague) => {
    setValue('colleagueEmailOrId', officer.email, { shouldValidate: true });
  };

  const handleFormSubmit = async (values: CreateDirectMeetingFormValues) => {
    await onSubmit(values);
    reset();
    setSelectedTenantId('all');
    setSelectedRole('all');
    onClose();
  };

  return (
    <ModalDialog
      visible={visible}
      onClose={onClose}
      title="Start Direct Meeting"
      subtitle="Call an officer from your region or across regions."
      icon="video"
      iconVariant="accent"
      confirmText="Start Meeting"
      cancelText="Cancel"
      onConfirm={handleSubmit(handleFormSubmit)}
      isLoading={isSubmitting}
      maxWidth={540}
    >
      <View style={styles.inputContainer}>
        {/* Access Scope Toggle */}
        <View style={styles.scopeRow}>
          <Pressable
            onPress={() => handleScopeSwitch('IntraRegional')}
            style={[
              styles.scopePill,
              {
                borderColor: scope === 'IntraRegional' ? colors.brand.primary : colors.border,
                backgroundColor: scope === 'IntraRegional' ? colors.brand.primary : 'transparent',
              },
            ]}
          >
            <Text
              style={[
                styles.pillText,
                { color: scope === 'IntraRegional' ? '#FFFFFF' : colors.text },
              ]}
            >
              My Regional Office
            </Text>
          </Pressable>
          <Pressable
            onPress={() => handleScopeSwitch('InterRegional')}
            style={[
              styles.scopePill,
              {
                borderColor: scope === 'InterRegional' ? colors.brand.primary : colors.border,
                backgroundColor: scope === 'InterRegional' ? colors.brand.primary : 'transparent',
              },
            ]}
          >
            <Text
              style={[
                styles.pillText,
                { color: scope === 'InterRegional' ? '#FFFFFF' : colors.text },
              ]}
            >
              Inter-Regional
            </Text>
          </Pressable>
        </View>

        {/* Region Filter when Inter-Regional */}
        {scope === 'InterRegional' && availableRegions.length > 0 && (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.filterPillsRow}
          >
            <Pressable
              onPress={() => setSelectedTenantId('all')}
              style={[
                styles.filterPill,
                { borderColor: colors.border },
                selectedTenantId === 'all' && {
                  backgroundColor: colors.brand.primary,
                  borderColor: colors.brand.primary,
                },
              ]}
            >
              <Text
                style={[
                  styles.pillText,
                  { color: selectedTenantId === 'all' ? '#FFFFFF' : colors.text },
                ]}
              >
                All Regions
              </Text>
            </Pressable>
            {availableRegions.map((reg) => {
              const active = selectedTenantId === reg.tenantId;
              return (
                <Pressable
                  key={reg.tenantId}
                  onPress={() => setSelectedTenantId(reg.tenantId)}
                  style={[
                    styles.filterPill,
                    { borderColor: colors.border },
                    active && {
                      backgroundColor: colors.brand.primary,
                      borderColor: colors.brand.primary,
                    },
                  ]}
                >
                  <Text style={[styles.pillText, { color: active ? '#FFFFFF' : colors.text }]}>
                    {reg.tenantCode || reg.tenantName}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        )}

        {/* Role Filter */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterPillsRow}
        >
          <Pressable
            onPress={() => setSelectedRole('all')}
            style={[
              styles.filterPill,
              { borderColor: colors.border },
              selectedRole === 'all' && {
                backgroundColor: colors.brand.primary,
                borderColor: colors.brand.primary,
              },
            ]}
          >
            <Text style={[styles.pillText, { color: selectedRole === 'all' ? '#FFFFFF' : colors.text }]}>
              All Roles
            </Text>
          </Pressable>
          {roleOptions.map((r) => {
            const active = selectedRole.toLowerCase() === r.key.toLowerCase();
            return (
              <Pressable
                key={r.key}
                onPress={() => setSelectedRole(r.key)}
                style={[
                  styles.filterPill,
                  { borderColor: colors.border },
                  active && {
                    backgroundColor: colors.brand.primary,
                    borderColor: colors.brand.primary,
                  },
                ]}
              >
                <Text style={[styles.pillText, { color: active ? '#FFFFFF' : colors.text }]}>
                  {r.shortLabel || r.name}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        <FormFieldInput
          control={control}
          name="colleagueEmailOrId"
          label="Officer Email"
          placeholder="Type officer name or email..."
        />

        {(isLoading || isValidating) && matchingUsers.length === 0 && debouncedQuery.length > 0 ? (
          <View style={styles.loadingRow}>
            <ActivityIndicator size="small" color={colors.brand.primary} />
            <Text style={[styles.loadingText, { color: colors.textMuted }]}>Searching officers...</Text>
          </View>
        ) : null}

        {matchingUsers.length > 0 && (
          <View style={[styles.suggestionsBox, { backgroundColor: colors.cardBg, borderColor: colors.border }]}>
            <Text style={[styles.suggestionHeader, { color: colors.textMuted }]}>
              Matching Officers ({matchingUsers.length})
            </Text>
            <ScrollView style={styles.suggestionsScroll} nestedScrollEnabled>
              {matchingUsers.map((u) => {
                const initials = u.fullName
                  .split(' ')
                  .filter(Boolean)
                  .slice(0, 2)
                  .map((p) => p.charAt(0).toUpperCase())
                  .join('');
                return (
                  <Pressable
                    key={u.userId}
                    style={({ pressed }) => [
                      styles.suggestionItem,
                      { borderBottomColor: colors.border },
                      pressed && { backgroundColor: colors.bg },
                    ]}
                    onPress={() => handleSelectUser(u)}
                  >
                    <View style={[styles.avatarBadge, { backgroundColor: colors.brand.primary }]}>
                      <Text style={styles.avatarText}>{initials || 'U'}</Text>
                    </View>
                    <View style={styles.itemInfo}>
                      <Text style={[styles.itemName, { color: colors.text }]} numberOfLines={1}>
                        {u.fullName}{' '}
                        <Text style={[styles.itemEmail, { color: colors.textMuted }]}>({u.email})</Text>
                      </Text>
                      <View style={styles.badgeRow}>
                        <View
                          style={[
                            styles.locBadge,
                            { backgroundColor: isDark ? colors.neutral[800] : colors.neutral[100] },
                          ]}
                        >
                          <Icon name="map-pin" size={10} color={colors.brand[700]} />
                          <Text style={[styles.badgeText, { color: colors.text }]} numberOfLines={1}>
                            {u.tenantCode || u.tenantName}
                          </Text>
                        </View>
                        {u.roleName ? (
                          <View
                            style={[
                              styles.locBadge,
                              { backgroundColor: colors.brand.primary + '1A' },
                            ]}
                          >
                            <Text
                              style={[styles.badgeText, { color: colors.brand.primary }]}
                              numberOfLines={1}
                            >
                              {u.roleName}
                            </Text>
                          </View>
                        ) : null}
                      </View>
                    </View>
                    <Icon name="chevron-right" size={14} color={colors.textMuted} />
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        )}
      </View>

      <FormFieldInput
        control={control}
        name="title"
        label="Subject / Topic (Optional)"
        placeholder="e.g. Quick Permit Clarification"
      />
    </ModalDialog>
  );
};

const styles = StyleSheet.create({
  inputContainer: { position: 'relative', gap: 6 },
  scopeRow: { flexDirection: 'row', gap: 8 },
  scopePill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 14,
    borderWidth: 1,
  },
  filterPillsRow: { flexDirection: 'row', gap: 6, paddingVertical: 2 },
  filterPill: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 12,
    borderWidth: 1,
  },
  pillText: { fontSize: 11, fontWeight: '600' },
  loadingRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 6 },
  loadingText: { fontSize: 12 },
  suggestionsBox: {
    marginTop: -4,
    marginBottom: 10,
    borderRadius: 8,
    borderWidth: 1,
    overflow: 'hidden',
  },
  suggestionsScroll: { maxHeight: 190 },
  suggestionHeader: {
    fontSize: 11,
    fontWeight: '600',
    paddingHorizontal: 12,
    paddingTop: 8,
    paddingBottom: 4,
    textTransform: 'uppercase',
  },
  suggestionItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderBottomWidth: 1,
    gap: 10,
  },
  avatarBadge: {
    width: 32,
    height: 32,
    borderRadius: 16,
    justifyContent: 'center',
    alignItems: 'center',
  },
  avatarText: { color: '#FFFFFF', fontSize: 12, fontWeight: '700' },
  itemInfo: { flex: 1, gap: 3 },
  itemName: { fontSize: 13, fontWeight: '600' },
  itemEmail: { fontSize: 11, fontWeight: '400' },
  badgeRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  locBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    gap: 4,
  },
  badgeText: { fontSize: 10, fontWeight: '600' },
});
