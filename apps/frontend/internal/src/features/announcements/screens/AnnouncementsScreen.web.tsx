import React, { useState, useMemo, useRef } from 'react';
import {
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import { Icon as Lucide, SPACING, TYPOGRAPHY, useTheme, SkeletonLoader, toast } from '@edge/ui';
import { mutate as globalMutate } from 'swr';
import {
  useManagedAnnouncements,
  announcementService,
  matchesSwrKeyPrefix,
  SystemAnnouncementDto,
  AnnouncementAudience,
  AnnouncementType,
  ANNOUNCEMENT_TYPES,
  normalizeAnnouncementAudience,
  normalizeAnnouncementScope,
  normalizeAnnouncementType,
  getAnnouncementAudienceLabel,
  getAnnouncementScopeLabel,
  getAnnouncementScheduleStatus,
} from '@edge/api';
import { useAuthContext } from '../../auth/context/AuthContext';

type StatusFilter = 'All' | 'Active' | 'Inactive';
type ScopeTab = 'All' | 'Regional' | 'SystemWide';

const STATUS_FILTERS: readonly StatusFilter[] = ['All', 'Active', 'Inactive'];
const SCOPE_TABS: readonly { key: ScopeTab; label: string }[] = [
  { key: 'All', label: 'All Notices' },
  { key: 'Regional', label: 'My Regional Office' },
  { key: 'SystemWide', label: 'System-Wide (Read-Only)' },
];

const AUDIENCE_OPTIONS: readonly {
  value: AnnouncementAudience;
  label: string;
  description: string;
}[] = [
  {
    value: 'All',
    label: 'Officers & Clients',
    description: 'Regional internal officers + clients with transactions in this region',
  },
  {
    value: 'Staff',
    label: 'Officers Only',
    description: 'Internal officers and employees assigned to this regional office',
  },
  {
    value: 'Clients',
    label: 'Clients Only',
    description: 'Authenticated clients who have submitted/active transactions in this region',
  },
];

const TYPE_STYLE: Record<
  AnnouncementType,
  { text: string; bg: string; icon: 'info' | 'bell' | 'alert-triangle' | 'alert-circle' | 'tool' }
> = {
  Info: { text: '#1E40AF', bg: '#DBEAFE', icon: 'info' },
  Reminder: { text: '#115E59', bg: '#CCFBF1', icon: 'bell' },
  Warning: { text: '#92400E', bg: '#FEF3C7', icon: 'alert-triangle' },
  Maintenance: { text: '#5B21B6', bg: '#EDE9FE', icon: 'tool' },
  Emergency: { text: '#991B1B', bg: '#FEE2E2', icon: 'alert-circle' },
};

function toDateOnlyInput(isoStr?: string | null): string {
  if (isoStr === null || isoStr === undefined || isoStr.trim().length === 0) return '';
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function parseDateInputToIso(dateStr: string, endOfDay: boolean): string | null | 'INVALID' {
  const trimmed = dateStr.trim();
  if (trimmed.length === 0) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return 'INVALID';
  const parts = trimmed.split('-').map((p) => Number(p));
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) return 'INVALID';
  const [year, month, day] = parts;
  // Construct in local time (e.g. PHT UTC+8) so publishing "today" is active immediately instead of waiting for UTC midnight (Row 43)
  const parsed = endOfDay
    ? new Date(year, month - 1, day, 23, 59, 59, 999)
    : new Date(year, month - 1, day, 0, 0, 0, 0);
  if (Number.isNaN(parsed.getTime())) return 'INVALID';
  return parsed.toISOString();
}

function formatDate(dateStr?: string | null): string {
  if (dateStr === null || dateStr === undefined || dateStr.trim().length === 0) return '—';
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

interface ScheduleDatePickerProps {
  label: string;
  value: string;
  onChange: (next: string) => void;
  minDate?: string;
  inputBg: string;
  borderColor: string;
  textColor: string;
  mutedColor: string;
  isDark: boolean;
}

function ScheduleDatePicker({
  label,
  value,
  onChange,
  minDate,
  inputBg,
  borderColor,
  textColor,
  mutedColor,
  isDark,
}: ScheduleDatePickerProps) {
  return (
    <View style={{ flex: 1 }}>
      <Text style={[styles.inputLabel, { color: textColor }]}>{label}</Text>
      {Platform.OS === 'web' ? (
        <div
          style={{
            display: 'flex',
            flexDirection: 'row',
            alignItems: 'center',
            gap: '8px',
            height: '42px',
            borderWidth: '1px',
            borderStyle: 'solid',
            borderColor,
            backgroundColor: inputBg,
            borderRadius: '8px',
            paddingLeft: '10px',
            paddingRight: '10px',
            boxSizing: 'border-box',
          }}
        >
          <Lucide name="calendar" size={15} color={mutedColor} />
          <input
            type="date"
            value={value}
            min={minDate}
            onChange={(e) => {
              const target = e.currentTarget;
              if (target !== null && typeof target.value === 'string') {
                onChange(target.value);
              }
            }}
            style={{
              flex: 1,
              height: '100%',
              background: 'transparent',
              border: 'none',
              outline: 'none',
              fontFamily: TYPOGRAPHY.fonts.primary,
              fontSize: '13px',
              color: textColor,
              cursor: 'pointer',
              colorScheme: isDark ? 'dark' : 'light',
            }}
          />
        </div>
      ) : (
        <View
          style={[
            styles.nativeDateBox,
            { backgroundColor: inputBg, borderColor },
          ]}
        >
          <Lucide name="calendar" size={15} color={mutedColor} />
          <TextInput
            style={[styles.nativeDateInput, { color: textColor }]}
            placeholder="YYYY-MM-DD"
            placeholderTextColor={mutedColor}
            value={value}
            onChangeText={onChange}
          />
        </View>
      )}
    </View>
  );
}

export function AnnouncementsScreen() {
  const { colors, isDark } = useTheme();
  const { width, height } = useWindowDimensions();
  const isMobile = width < 768;
  const { user } = useAuthContext();

  const activeTenantId = user?.tenantId;
  const activeTenantName = user?.tenantName ?? 'Your Regional Office';

  const { announcements, isLoading, isError, refetch } = useManagedAnnouncements({
    tenantId: activeTenantId,
    includeSystemWide: true,
    pageSize: 100,
    revalidateOnFocus: true,
  });

  const [scopeTab, setScopeTab] = useState<ScopeTab>('All');
  const [activeFilter, setActiveFilter] = useState<StatusFilter>('All');
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [editingAnn, setEditingAnn] = useState<SystemAnnouncementDto | null>(null);
  const [annToDelete, setAnnToDelete] = useState<SystemAnnouncementDto | null>(null);
  const [publishModalTarget, setPublishModalTarget] = useState<{ ann: SystemAnnouncementDto; nextState: boolean } | null>(null);

  // Modal Error States
  const [formError, setFormError] = useState<string | null>(null);
  const [publishError, setPublishError] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  // Form State
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [type, setType] = useState<AnnouncementType>('Info');
  const [targetAudience, setTargetAudience] = useState<AnnouncementAudience>('All');
  const [isAudienceDropdownOpen, setIsAudienceDropdownOpen] = useState(false);
  const [audienceMenuRect, setAudienceMenuRect] = useState<{
    top: number;
    left: number;
    width: number;
  } | null>(null);
  const audienceTriggerRef = useRef<View | null>(null);
  const [startDateInput, setStartDateInput] = useState('');
  const [endDateInput, setEndDateInput] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const canvasBg = isDark ? colors.neutral[900] : colors.neutral[50];
  const cardBg = isDark ? colors.neutral[800] : '#FFFFFF';
  const borderColor = isDark ? colors.neutral[700] : colors.neutral[200];
  const textColor = isDark ? colors.neutral[100] : colors.neutral[900];
  const mutedColor = isDark ? colors.neutral[400] : colors.neutral[500];
  const inputBg = isDark ? colors.neutral[900] : colors.neutral[50];

  const showToast = (msg: string, kind: 'success' | 'error' = 'success') => {
    if (kind === 'error') {
      toast.error(msg);
    } else {
      toast.success(msg);
    }
  };

  const filtered = useMemo(() => {
    return announcements.filter((a) => {
      const scope = normalizeAnnouncementScope(a.scope, a.tenantId);
      if (scopeTab === 'Regional' && scope !== 'Regional') return false;
      if (scopeTab === 'SystemWide' && scope !== 'SystemWide') return false;

      if (activeFilter === 'Active' && !a.isActive) return false;
      if (activeFilter === 'Inactive' && a.isActive) return false;
      return true;
    });
  }, [announcements, scopeTab, activeFilter]);

  const regionalCount = useMemo(
    () => announcements.filter((a) => normalizeAnnouncementScope(a.scope, a.tenantId) === 'Regional').length,
    [announcements]
  );
  const systemWideCount = useMemo(
    () => announcements.filter((a) => normalizeAnnouncementScope(a.scope, a.tenantId) === 'SystemWide').length,
    [announcements]
  );

  const openCreateModal = () => {
    setEditingAnn(null);
    setTitle('');
    setMessage('');
    setType('Info');
    setTargetAudience('All');
    setIsAudienceDropdownOpen(false);
    setAudienceMenuRect(null);
    setStartDateInput('');
    setEndDateInput('');
    setIsActive(true);
    setFormError(null);
    setIsAddModalOpen(true);
  };

  const openEditModal = (ann: SystemAnnouncementDto) => {
    setEditingAnn(ann);
    setTitle(ann.title);
    setMessage(ann.message);
    setType(normalizeAnnouncementType(ann.type));
    setTargetAudience(normalizeAnnouncementAudience(ann.targetAudience));
    setIsAudienceDropdownOpen(false);
    setAudienceMenuRect(null);
    setStartDateInput(toDateOnlyInput(ann.startDate));
    setEndDateInput(toDateOnlyInput(ann.endDate));
    setIsActive(ann.isActive);
    setFormError(null);
    setIsAddModalOpen(true);
  };

  const handleToggleAudienceDropdown = () => {
    if (isAudienceDropdownOpen) {
      setIsAudienceDropdownOpen(false);
      return;
    }

    const triggerNode = audienceTriggerRef.current;
    if (triggerNode !== null && typeof triggerNode.measureInWindow === 'function') {
      triggerNode.measureInWindow((x, y, triggerW, triggerH) => {
        const estimatedMenuHeight = 210;
        const menuWidth = Math.max(220, Math.min(triggerW > 0 ? triggerW : width - 48, width - 24));
        const spaceBelow = height - (y + triggerH);
        const top =
          spaceBelow >= estimatedMenuHeight + 12
            ? y + triggerH + 4
            : Math.max(16, y - estimatedMenuHeight - 4);
        const left = Math.max(12, Math.min(x, width - menuWidth - 12));
        setAudienceMenuRect({ top, left, width: menuWidth });
        setIsAudienceDropdownOpen(true);
      });
    } else {
      const menuWidth = Math.min(480, width - 32);
      setAudienceMenuRect({
        top: Math.max(80, Math.floor((height - 210) / 2)),
        left: Math.max(16, Math.floor((width - menuWidth) / 2)),
        width: menuWidth,
      });
      setIsAudienceDropdownOpen(true);
    }
  };

  const handleSaveAnnouncement = async () => {
    if (title.trim().length === 0 || message.trim().length === 0) {
      setFormError('Please enter both a title and a message.');
      return;
    }

    const parsedStart = parseDateInputToIso(startDateInput, false);
    const parsedEnd = parseDateInputToIso(endDateInput, true);
    if (parsedStart === 'INVALID' || parsedEnd === 'INVALID') {
      setFormError('Schedule dates must use YYYY-MM-DD format (e.g. 2026-12-31).');
      return;
    }
    if (parsedStart !== null && parsedEnd !== null && new Date(parsedEnd) < new Date(parsedStart)) {
      setFormError('End date must be on or after the start date.');
      return;
    }

    setIsSubmitting(true);
    setFormError(null);

    if (editingAnn !== null) {
      const [data, err] = await announcementService.updateAnnouncement(editingAnn.id, {
        id: editingAnn.id,
        title: title.trim(),
        message: message.trim(),
        type,
        targetAudience,
        isActive,
        startDate: parsedStart,
        endDate: parsedEnd,
        scope: 'Regional',
        tenantId: editingAnn.tenantId ?? activeTenantId ?? null,
      });

      setIsSubmitting(false);

      if (data !== null) {
        setIsAddModalOpen(false);
        setEditingAnn(null);
        showToast('Regional announcement updated successfully.', 'success');
        await refetch();
        await globalMutate(
          (key: unknown) => matchesSwrKeyPrefix(key, ['/api/v2/announcements']),
          undefined,
          { revalidate: true }
        );
      } else {
        setFormError(err ?? 'Failed to update announcement. Please check your input and try again.');
      }
    } else {
      const [data, err] = await announcementService.createAnnouncement({
        title: title.trim(),
        message: message.trim(),
        type,
        targetAudience,
        isActive,
        startDate: parsedStart,
        endDate: parsedEnd,
        scope: 'Regional',
        tenantId: activeTenantId ?? null,
      });

      setIsSubmitting(false);

      if (data !== null) {
        setIsAddModalOpen(false);
        showToast(
          isActive
            ? 'Regional announcement published successfully.'
            : 'Regional announcement saved as draft.',
          'success'
        );
        await refetch();
        await globalMutate(
          (key: unknown) => matchesSwrKeyPrefix(key, ['/api/v2/announcements']),
          undefined,
          { revalidate: true }
        );
      } else {
        setFormError(err ?? 'Failed to create announcement. Please check your input and try again.');
      }
    }
  };

  const handleConfirmTogglePublish = async () => {
    if (publishModalTarget === null) return;
    const { ann, nextState } = publishModalTarget;
    setIsSubmitting(true);
    setPublishError(null);

    const [data, err] = await announcementService.togglePublish(ann.id, nextState);
    setIsSubmitting(false);

    if (data !== null) {
      setPublishModalTarget(null);
      showToast(
        `Announcement ${nextState ? 'published' : 'unpublished'} successfully.`,
        'success'
      );
      await refetch();
      await globalMutate(
        (key: unknown) => matchesSwrKeyPrefix(key, ['/api/v2/announcements']),
        undefined,
        { revalidate: true }
      );
    } else {
      setPublishError(err ?? `Failed to ${nextState ? 'publish' : 'unpublish'} announcement.`);
    }
  };

  const handleDeleteAnnouncement = async () => {
    if (annToDelete === null) return;
    setIsSubmitting(true);
    setDeleteError(null);

    const [ok, err] = await announcementService.deleteAnnouncement(annToDelete.id);
    setIsSubmitting(false);

    if (ok === true) {
      setAnnToDelete(null);
      showToast('Announcement deleted successfully.', 'success');
      await refetch();
      await globalMutate(
        (key: unknown) => matchesSwrKeyPrefix(key, ['/api/v2/announcements']),
        undefined,
        { revalidate: true }
      );
    } else {
      setDeleteError(err ?? 'Failed to delete announcement.');
    }
  };

  return (
    <ScrollView
      style={[styles.scroll, { backgroundColor: canvasBg }]}
      contentContainerStyle={[styles.content, isMobile && styles.contentMobile]}
      showsVerticalScrollIndicator={false}
    >
      {/* Page Title */}
      <View style={styles.titleRow}>
        <View style={{ flex: 1, minWidth: 180 }}>
          <Text style={[styles.pageTitle, { color: textColor }]}>Regional Announcements & Reminders</Text>
          <Text style={[styles.pageSub, { color: mutedColor }]}>
            {activeTenantName} · Broadcast notices to regional officers, transacting clients, or both
          </Text>
        </View>
        <Pressable
          style={[styles.newBtn, { backgroundColor: isDark ? colors.brand[800] : colors.brand[700] }]}
          onPress={openCreateModal}
        >
          <Lucide name="plus" size={13} color="#FFFFFF" />
          <Text style={styles.newBtnText}>New Regional Notice</Text>
        </Pressable>
      </View>

      {/* Scope Tabs */}
      <View style={styles.filterRow}>
        {SCOPE_TABS.map((tab) => {
          const count =
            tab.key === 'All'
              ? announcements.length
              : tab.key === 'Regional'
              ? regionalCount
              : systemWideCount;
          const active = scopeTab === tab.key;
          return (
            <Pressable
              key={tab.key}
              onPress={() => setScopeTab(tab.key)}
              style={[
                styles.filterPill,
                {
                  backgroundColor: active
                    ? isDark ? colors.brand[800] : colors.brand[700]
                    : isDark ? colors.neutral[800] : colors.neutral[100],
                  borderWidth: 1,
                  borderColor: active ? 'transparent' : borderColor,
                },
              ]}
            >
              <Text style={[styles.filterPillText, { color: active ? '#FFFFFF' : mutedColor }]}>
                {tab.label} ({count})
              </Text>
            </Pressable>
          );
        })}
      </View>

      {/* Status Filter Pills */}
      <View style={styles.filterRow}>
        {STATUS_FILTERS.map((f) => (
          <Pressable
            key={f}
            onPress={() => setActiveFilter(f)}
            style={[
              styles.statusFilterPill,
              {
                backgroundColor:
                  activeFilter === f
                    ? isDark ? colors.neutral[700] : colors.neutral[200]
                    : 'transparent',
                borderColor,
              },
            ]}
          >
            <Text style={[styles.filterPillText, { color: activeFilter === f ? textColor : mutedColor }]}>
              {f}
            </Text>
          </Pressable>
        ))}
      </View>

      {/* Error State */}
      {isError && !isLoading && (
        <View style={[styles.emptyState, { backgroundColor: cardBg, borderColor }]}>
          <Lucide name="alert-circle" size={28} color="#EF4444" />
          <Text style={[styles.emptyTitle, { color: textColor }]}>Failed to load announcements</Text>
          <Pressable
            style={[styles.newBtn, { backgroundColor: isDark ? colors.brand[800] : colors.brand[700] }]}
            onPress={() => {
              void refetch();
            }}
          >
            <Text style={styles.newBtnText}>Retry</Text>
          </Pressable>
        </View>
      )}

      {/* Loading Skeleton */}
      {isLoading && (
        <View style={{ gap: SPACING[12] }}>
          <SkeletonLoader height={110} borderRadius={12} />
          <SkeletonLoader height={110} borderRadius={12} />
        </View>
      )}

      {/* Announcement Cards */}
      {!isLoading && !isError && (
        <View style={styles.cardList}>
          {filtered.length === 0 ? (
            <View style={[styles.emptyState, { backgroundColor: cardBg, borderColor }]}>
              <Lucide name="volume-x" size={32} color={mutedColor} />
              <Text style={[styles.emptyTitle, { color: textColor }]}>No Announcements Found</Text>
              <Text style={[styles.emptySub, { color: mutedColor }]}>
                No regional or system-wide announcements match your current filter.
              </Text>
            </View>
          ) : (
            filtered.map((ann) => {
              const normType = normalizeAnnouncementType(ann.type);
              const typeSt = TYPE_STYLE[normType];
              const isRegional = normalizeAnnouncementScope(ann.scope, ann.tenantId) === 'Regional';
              const scopeLabel = getAnnouncementScopeLabel(ann);
              const audienceLabel = getAnnouncementAudienceLabel(ann.targetAudience, ann.scope);
              const scheduleStatus = getAnnouncementScheduleStatus(ann);
              const canManage = ann.canManage === true;
              const hasSchedule =
                (ann.startDate !== null && ann.startDate !== undefined && ann.startDate.length > 0) ||
                (ann.endDate !== null && ann.endDate !== undefined && ann.endDate.length > 0);

              return (
                <View
                  key={ann.id}
                  style={[
                    styles.annCard,
                    { backgroundColor: cardBg, borderColor, borderLeftColor: typeSt.text },
                  ]}
                >
                  {/* Card header */}
                  <View style={styles.annCardHeader}>
                    <View style={styles.annTitleRow}>
                      <View style={[styles.typeBadge, { backgroundColor: typeSt.bg }]}>
                        <Lucide name={typeSt.icon} size={11} color={typeSt.text} />
                        <Text style={[styles.typeBadgeText, { color: typeSt.text }]}>
                          {normType}
                        </Text>
                      </View>

                      <View
                        style={[
                          styles.scopePill,
                          {
                            backgroundColor: isRegional ? '#EEF2FF' : isDark ? colors.neutral[700] : '#F1F5F9',
                            borderColor: isRegional ? '#C7D2FE' : borderColor,
                          },
                        ]}
                      >
                        <Lucide
                          name={isRegional ? 'map-pin' : 'globe'}
                          size={10}
                          color={isRegional ? '#3730A3' : mutedColor}
                        />
                        <Text
                          style={[
                            styles.scopePillText,
                            { color: isRegional ? '#3730A3' : textColor },
                          ]}
                        >
                          {scopeLabel}
                        </Text>
                      </View>

                      {canManage ? (
                        <Pressable
                          onPress={() => {
                            setPublishError(null);
                            setPublishModalTarget({ ann, nextState: !ann.isActive });
                          }}
                          style={[
                            styles.statusToggleBtn,
                            {
                              backgroundColor:
                                scheduleStatus === 'Published'
                                  ? '#D1FAE5'
                                  : scheduleStatus === 'Scheduled'
                                  ? '#DBEAFE'
                                  : '#FEF3C7',
                              borderColor:
                                scheduleStatus === 'Published'
                                  ? '#10B981'
                                  : scheduleStatus === 'Scheduled'
                                  ? '#3B82F6'
                                  : '#F59E0B',
                            },
                          ]}
                        >
                          <Lucide
                            name={ann.isActive ? 'check-circle' : 'pause-circle'}
                            size={12}
                            color={
                              scheduleStatus === 'Published'
                                ? '#065F46'
                                : scheduleStatus === 'Scheduled'
                                ? '#1E40AF'
                                : '#92400E'
                            }
                          />
                          <Text
                            style={[
                              styles.statusBadgeText,
                              {
                                color:
                                  scheduleStatus === 'Published'
                                    ? '#065F46'
                                    : scheduleStatus === 'Scheduled'
                                    ? '#1E40AF'
                                    : '#92400E',
                              },
                            ]}
                          >
                            {scheduleStatus}
                          </Text>
                        </Pressable>
                      ) : (
                        <View style={[styles.readOnlyBadge, { borderColor }]}>
                          <Lucide name="lock" size={10} color={mutedColor} />
                          <Text style={[styles.readOnlyText, { color: mutedColor }]}>
                            System Admin · Read-Only
                          </Text>
                        </View>
                      )}
                    </View>

                    {canManage && (
                      <View style={styles.annActions}>
                        <Pressable
                          style={styles.iconActionBtn}
                          onPress={() => openEditModal(ann)}
                          accessibilityLabel="Edit announcement"
                        >
                          <Lucide name="edit-2" size={13} color={mutedColor} />
                        </Pressable>
                        <Pressable
                          style={styles.iconActionBtn}
                          onPress={() => {
                            setDeleteError(null);
                            setAnnToDelete(ann);
                          }}
                          accessibilityLabel="Delete announcement"
                        >
                          <Lucide name="trash-2" size={13} color={isDark ? '#F87171' : '#EF4444'} />
                        </Pressable>
                      </View>
                    )}
                  </View>

                  <Text style={[styles.annTitle, { color: textColor }]}>{ann.title}</Text>
                  <Text style={[styles.annBody, { color: mutedColor }]}>{ann.message}</Text>

                  {/* Card footer */}
                  <View style={[styles.annCardFooter, { borderTopColor: borderColor }]}>
                    <View style={styles.footerMeta}>
                      <Lucide name="users" size={11} color={mutedColor} />
                      <Text style={[styles.footerText, { color: mutedColor }]}>
                        {audienceLabel}
                      </Text>
                    </View>
                    {hasSchedule && (
                      <View style={styles.footerMeta}>
                        <Lucide name="calendar" size={11} color={mutedColor} />
                        <Text style={[styles.footerText, { color: mutedColor }]}>
                          {ann.startDate ? formatDate(ann.startDate) : 'Immediate'} –{' '}
                          {ann.endDate ? formatDate(ann.endDate) : 'No expiry'}
                        </Text>
                      </View>
                    )}
                    <View style={styles.footerMeta}>
                      <Lucide name="clock" size={11} color={mutedColor} />
                      <Text style={[styles.footerText, { color: mutedColor }]}>
                        {formatDate(ann.createdAt)}
                      </Text>
                    </View>
                  </View>
                </View>
              );
            })
          )}
        </View>
      )}

      {/* Publish / Unpublish Confirmation Modal */}
      {publishModalTarget !== null && (
        <Modal
          transparent
          animationType="fade"
          visible={true}
          onRequestClose={() => setPublishModalTarget(null)}
        >
          <View style={styles.modalOverlay}>
            <View style={[styles.modalContent, { maxWidth: 460, backgroundColor: cardBg, borderColor }]}>
              <View style={[styles.modalHeader, { borderBottomColor: borderColor }]}>
                <Text style={[styles.modalTitle, { color: textColor }]}>
                  {publishModalTarget.nextState ? 'Publish Regional Notice' : 'Unpublish Regional Notice'}
                </Text>
                <Pressable onPress={() => setPublishModalTarget(null)}>
                  <Lucide name="x" size={18} color={textColor} />
                </Pressable>
              </View>

              <View style={{ padding: SPACING[20], gap: 12 }}>
                {publishError !== null && (
                  <View style={[styles.errorBox, { backgroundColor: isDark ? '#7F1D1D' : '#FEE2E2' }]}>
                    <Lucide name="alert-triangle" size={16} color={isDark ? '#FCA5A5' : '#991B1B'} />
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.errorText, { color: isDark ? '#FCA5A5' : '#991B1B' }]}>
                        {publishError}
                      </Text>
                    </View>
                  </View>
                )}

                <Text style={{ fontSize: 14, color: textColor }}>
                  Are you sure you want to {publishModalTarget.nextState ? 'publish' : 'unpublish'}{' '}
                  <Text style={{ fontWeight: '700' }}>"{publishModalTarget.ann.title}"</Text>?
                </Text>
                <Text style={{ fontSize: 12, color: mutedColor, lineHeight: 16 }}>
                  {publishModalTarget.nextState
                    ? `Target audience: ${getAnnouncementAudienceLabel(publishModalTarget.ann.targetAudience, publishModalTarget.ann.scope)}.`
                    : 'Unpublishing will hide this notice from targeted officers and regional clients until re-activated.'}
                </Text>
              </View>

              <View style={[styles.modalFooter, { borderTopColor: borderColor }]}>
                <Pressable style={[styles.cancelBtn, { borderColor }]} onPress={() => setPublishModalTarget(null)}>
                  <Text style={[styles.cancelBtnText, { color: textColor }]}>Cancel</Text>
                </Pressable>
                <Pressable
                  style={[
                    styles.submitBtn,
                    {
                      backgroundColor: publishModalTarget.nextState
                        ? isDark ? colors.brand[800] : colors.brand[700]
                        : isDark ? '#B91C1C' : '#EF4444',
                    },
                  ]}
                  onPress={handleConfirmTogglePublish}
                  disabled={isSubmitting}
                >
                  <Text style={styles.submitBtnText}>
                    {isSubmitting
                      ? 'Updating...'
                      : publishModalTarget.nextState
                      ? 'Publish Now'
                      : 'Unpublish Now'}
                  </Text>
                </Pressable>
              </View>
            </View>
          </View>
        </Modal>
      )}

      {/* Create / Edit Modal */}
      {isAddModalOpen && (
        <Modal transparent animationType="fade" visible={isAddModalOpen} onRequestClose={() => setIsAddModalOpen(false)}>
          <View style={styles.modalOverlay}>
            <View style={[styles.modalContent, { backgroundColor: cardBg, borderColor }]}>
              <View style={[styles.modalHeader, { borderBottomColor: borderColor }]}>
                <Text style={[styles.modalTitle, { color: textColor }]}>
                  {editingAnn !== null ? 'Edit Announcement' : 'New Announcement'}
                </Text>
                <Pressable onPress={() => setIsAddModalOpen(false)}>
                  <Lucide name="x" size={18} color={textColor} />
                </Pressable>
              </View>

              <ScrollView style={{ padding: SPACING[20] }} showsVerticalScrollIndicator={false}>
                {formError !== null && (
                  <View style={[styles.errorBox, { backgroundColor: isDark ? '#7F1D1D' : '#FEE2E2', marginTop: SPACING[12] }]}>
                    <Lucide name="alert-triangle" size={16} color={isDark ? '#FCA5A5' : '#991B1B'} />
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.errorText, { color: isDark ? '#FCA5A5' : '#991B1B' }]}>
                        {formError}
                      </Text>
                    </View>
                  </View>
                )}

                <Text style={[styles.inputLabel, { color: textColor, marginTop: SPACING[12] }]}>Title</Text>
                <TextInput
                  style={[styles.textInput, { backgroundColor: inputBg, borderColor, color: textColor }]}
                  placeholder="e.g. Regional Office Holiday Schedule or Filing Reminder"
                  placeholderTextColor={mutedColor}
                  maxLength={200}
                  value={title}
                  onChangeText={setTitle}
                />

                <Text style={[styles.inputLabel, { color: textColor, marginTop: SPACING[12] }]}>Message</Text>
                <TextInput
                  style={[styles.textInput, styles.textArea, { backgroundColor: inputBg, borderColor, color: textColor }]}
                  placeholder="Detailed regional announcement or reminder..."
                  placeholderTextColor={mutedColor}
                  multiline
                  numberOfLines={4}
                  maxLength={4000}
                  value={message}
                  onChangeText={setMessage}
                />

                <Text style={[styles.inputLabel, { color: textColor, marginTop: SPACING[12] }]}>Type</Text>
                <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                  {ANNOUNCEMENT_TYPES.map((t) => (
                    <Pressable
                      key={t}
                      onPress={() => setType(t)}
                      style={[
                        styles.typeOption,
                        {
                          backgroundColor: type === t ? (isDark ? colors.brand[800] : colors.brand[700]) : inputBg,
                          borderColor: type === t ? 'transparent' : borderColor,
                        },
                      ]}
                    >
                      <Text style={{ fontSize: 12, fontWeight: '600', color: type === t ? '#FFFFFF' : textColor }}>
                        {t}
                      </Text>
                    </Pressable>
                  ))}
                </View>

                <Text style={[styles.inputLabel, { color: textColor, marginTop: SPACING[16] }]}>
                  Target Audience
                </Text>
                <View ref={audienceTriggerRef} collapsable={false} style={styles.dropdownWrapper}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Select target audience"
                    onPress={handleToggleAudienceDropdown}
                    style={[
                      styles.dropdownTrigger,
                      {
                        backgroundColor: inputBg,
                        borderColor: isAudienceDropdownOpen
                          ? isDark ? colors.brand[500] : colors.brand[600]
                          : borderColor,
                      },
                    ]}
                  >
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={{ fontSize: 13, fontWeight: '600', color: textColor }} numberOfLines={1}>
                        {(AUDIENCE_OPTIONS.find((o) => o.value === targetAudience) ?? AUDIENCE_OPTIONS[0]).label}
                      </Text>
                      <Text style={{ fontSize: 11, color: mutedColor, marginTop: 1 }} numberOfLines={1}>
                        {(AUDIENCE_OPTIONS.find((o) => o.value === targetAudience) ?? AUDIENCE_OPTIONS[0]).description}
                      </Text>
                    </View>
                    <Lucide
                      name={isAudienceDropdownOpen ? 'chevron-up' : 'chevron-down'}
                      size={16}
                      color={mutedColor}
                    />
                  </Pressable>
                </View>

                <View style={[styles.dateRow, isMobile && { flexDirection: 'column' }]}>
                  <ScheduleDatePicker
                    label="Start Date (Optional)"
                    value={startDateInput}
                    onChange={setStartDateInput}
                    inputBg={inputBg}
                    borderColor={borderColor}
                    textColor={textColor}
                    mutedColor={mutedColor}
                    isDark={isDark}
                  />
                  <ScheduleDatePicker
                    label="End Date (Optional)"
                    value={endDateInput}
                    onChange={setEndDateInput}
                    minDate={startDateInput.length > 0 ? startDateInput : undefined}
                    inputBg={inputBg}
                    borderColor={borderColor}
                    textColor={textColor}
                    mutedColor={mutedColor}
                    isDark={isDark}
                  />
                </View>

                <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: SPACING[16], marginBottom: SPACING[8] }}>
                  <Text style={[styles.inputLabel, { color: textColor, marginBottom: 0, flexShrink: 1 }]}>
                    Publish Immediately (Active)
                  </Text>
                  <Switch value={isActive} onValueChange={setIsActive} />
                </View>
              </ScrollView>

              <View style={[styles.modalFooter, { borderTopColor: borderColor }]}>
                <Pressable style={[styles.cancelBtn, { borderColor }]} onPress={() => setIsAddModalOpen(false)}>
                  <Text style={[styles.cancelBtnText, { color: textColor }]}>Cancel</Text>
                </Pressable>
                <Pressable
                  style={[styles.submitBtn, { backgroundColor: isDark ? colors.brand[800] : colors.brand[700] }]}
                  onPress={handleSaveAnnouncement}
                  disabled={isSubmitting}
                >
                  <Text style={styles.submitBtnText}>
                    {isSubmitting
                      ? 'Saving...'
                      : editingAnn !== null
                      ? isActive ? 'Save & Publish' : 'Save as Draft'
                      : isActive ? 'Publish Notice' : 'Save as Draft'}
                  </Text>
                </Pressable>
              </View>
            </View>
          </View>
        </Modal>
      )}

      {/* Floating Target Audience Dropdown Overlay (prevents dialog layout shift) */}
      {isAudienceDropdownOpen && audienceMenuRect !== null && (
        <Modal
          transparent
          animationType="none"
          visible={true}
          onRequestClose={() => setIsAudienceDropdownOpen(false)}
        >
          <Pressable
            style={styles.dropdownBackdrop}
            onPress={() => setIsAudienceDropdownOpen(false)}
          >
            <View
              style={[
                styles.floatingDropdownMenu,
                {
                  top: audienceMenuRect.top,
                  left: audienceMenuRect.left,
                  width: audienceMenuRect.width,
                  backgroundColor: cardBg,
                  borderColor,
                },
              ]}
            >
              {AUDIENCE_OPTIONS.map((opt, idx) => {
                const selected = targetAudience === opt.value;
                return (
                  <Pressable
                    key={opt.value}
                    onPress={() => {
                      setTargetAudience(opt.value);
                      setIsAudienceDropdownOpen(false);
                    }}
                    style={[
                      styles.dropdownOption,
                      idx > 0 && { borderTopWidth: 1, borderTopColor: borderColor },
                      selected && {
                        backgroundColor: isDark ? 'rgba(59, 130, 246, 0.16)' : '#EFF6FF',
                      },
                    ]}
                  >
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={{ fontSize: 13, fontWeight: '600', color: textColor }}>
                        {opt.label}
                      </Text>
                      <Text style={{ fontSize: 11, color: mutedColor, marginTop: 2 }}>
                        {opt.description}
                      </Text>
                    </View>
                    {selected && (
                      <Lucide
                        name="check"
                        size={15}
                        color={isDark ? colors.brand[400] : colors.brand[600]}
                      />
                    )}
                  </Pressable>
                );
              })}
            </View>
          </Pressable>
        </Modal>
      )}

      {/* Delete Confirmation Modal */}
      {annToDelete !== null && (
        <Modal transparent animationType="fade" visible={true} onRequestClose={() => setAnnToDelete(null)}>
          <View style={styles.modalOverlay}>
            <View style={[styles.modalContent, { maxWidth: 440, backgroundColor: cardBg, borderColor }]}>
              <View style={[styles.modalHeader, { borderBottomColor: borderColor }]}>
                <Text style={[styles.modalTitle, { color: textColor }]}>Delete Announcement</Text>
                <Pressable onPress={() => setAnnToDelete(null)}>
                  <Lucide name="x" size={18} color={textColor} />
                </Pressable>
              </View>
              <View style={{ padding: SPACING[20], gap: 12 }}>
                {deleteError !== null && (
                  <View style={[styles.errorBox, { backgroundColor: isDark ? '#7F1D1D' : '#FEE2E2' }]}>
                    <Lucide name="alert-triangle" size={16} color={isDark ? '#FCA5A5' : '#991B1B'} />
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.errorText, { color: isDark ? '#FCA5A5' : '#991B1B' }]}>
                        {deleteError}
                      </Text>
                    </View>
                  </View>
                )}

                <Text style={{ fontSize: 14, color: textColor }}>
                  Are you sure you want to delete <Text style={{ fontWeight: '700' }}>"{annToDelete.title}"</Text>?
                </Text>
                <Text style={{ fontSize: 12, color: mutedColor }}>
                  This action cannot be undone and will remove the announcement from your regional office feed.
                </Text>
              </View>
              <View style={[styles.modalFooter, { borderTopColor: borderColor }]}>
                <Pressable style={[styles.cancelBtn, { borderColor }]} onPress={() => setAnnToDelete(null)}>
                  <Text style={[styles.cancelBtnText, { color: textColor }]}>Cancel</Text>
                </Pressable>
                <Pressable
                  style={[styles.submitBtn, { backgroundColor: isDark ? '#B91C1C' : '#EF4444' }]}
                  onPress={handleDeleteAnnouncement}
                  disabled={isSubmitting}
                >
                  <Text style={styles.submitBtnText}>
                    {isSubmitting ? 'Deleting...' : 'Delete'}
                  </Text>
                </Pressable>
              </View>
            </View>
          </View>
        </Modal>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1 },
  content: {
    padding: SPACING[24],
    gap: SPACING[16],
    width: '100%',
  },
  contentMobile: {
    padding: SPACING[16],
  },
  titleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: SPACING[12],
    flexWrap: 'wrap',
  },
  pageTitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: TYPOGRAPHY.sizes.pageTitle,
    fontWeight: TYPOGRAPHY.weights.bold,
  },
  pageSub: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: TYPOGRAPHY.sizes.caption,
    marginTop: 2,
  },
  newBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: SPACING[16],
    paddingVertical: 10,
    borderRadius: 8,
  },
  newBtnText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '600',
  },
  filterRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING[8],
  },
  filterPill: {
    paddingHorizontal: SPACING[12],
    paddingVertical: 7,
    borderRadius: 8,
  },
  statusFilterPill: {
    paddingHorizontal: SPACING[10],
    paddingVertical: 5,
    borderRadius: 6,
    borderWidth: 1,
  },
  filterPillText: {
    fontSize: 12,
    fontWeight: '600',
  },
  cardList: {
    gap: SPACING[12],
  },
  annCard: {
    borderRadius: 12,
    borderWidth: 1,
    borderLeftWidth: 4,
    padding: SPACING[16],
    gap: SPACING[8],
  },
  annCardHeader: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: SPACING[8],
  },
  annTitleRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING[6],
    alignItems: 'center',
    flex: 1,
    minWidth: 160,
  },
  typeBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  typeBadgeText: {
    fontSize: 11,
    fontWeight: '600',
  },
  scopePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    borderWidth: 1,
  },
  scopePillText: {
    fontSize: 11,
    fontWeight: '600',
  },
  statusToggleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    borderWidth: 1,
  },
  statusBadgeText: {
    fontSize: 11,
    fontWeight: '600',
  },
  readOnlyBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    borderWidth: 1,
  },
  readOnlyText: {
    fontSize: 10,
    fontWeight: '600',
  },
  annActions: {
    flexDirection: 'row',
    gap: SPACING[4],
  },
  iconActionBtn: {
    padding: 6,
    borderRadius: 6,
  },
  annTitle: {
    fontSize: 15,
    fontWeight: '700',
  },
  annBody: {
    fontSize: 13,
    lineHeight: 18,
  },
  annCardFooter: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: SPACING[12],
    paddingTop: SPACING[12],
    marginTop: SPACING[4],
    borderTopWidth: 1,
  },
  footerMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  footerText: {
    fontSize: 11,
  },
  emptyState: {
    padding: SPACING[32],
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    gap: 8,
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: '700',
  },
  emptySub: {
    fontSize: 13,
    textAlign: 'center',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: SPACING[16],
  },
  modalContent: {
    width: '100%',
    maxWidth: 560,
    alignSelf: 'center',
    maxHeight: '90%',
    borderRadius: 16,
    borderWidth: 1,
    overflow: 'hidden',
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING[20],
    paddingVertical: SPACING[16],
    borderBottomWidth: 1,
  },
  modalTitle: {
    fontSize: 16,
    fontWeight: '700',
    flex: 1,
    minWidth: 0,
  },
  scopeInfoBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    padding: 12,
    borderRadius: 10,
    borderWidth: 1,
  },
  scopeInfoText: {
    fontSize: 12,
    lineHeight: 17,
    flex: 1,
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: 8,
  },
  errorText: {
    fontSize: 12,
    fontWeight: '600',
  },
  inputLabel: {
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 6,
  },
  textInput: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13,
  },
  textArea: {
    minHeight: 96,
    textAlignVertical: 'top',
  },
  typeOption: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
    borderWidth: 1,
  },
  dropdownWrapper: {
    gap: 6,
  },
  dropdownTrigger: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  dropdownBackdrop: {
    flex: 1,
    backgroundColor: 'transparent',
  },
  floatingDropdownMenu: {
    position: 'absolute',
    borderWidth: 1,
    borderRadius: 10,
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.18,
    shadowRadius: 16,
    elevation: 12,
  },
  dropdownOption: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  dateRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: SPACING[16],
  },
  nativeDateBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    height: 42,
  },
  nativeDateInput: {
    flex: 1,
    fontSize: 13,
    paddingVertical: 6,
  },
  modalFooter: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    gap: 10,
    paddingHorizontal: SPACING[20],
    paddingVertical: SPACING[16],
    borderTopWidth: 1,
  },
  cancelBtn: {
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 8,
    borderWidth: 1,
  },
  cancelBtnText: {
    fontSize: 13,
    fontWeight: '600',
  },
  submitBtn: {
    paddingHorizontal: 18,
    paddingVertical: 9,
    borderRadius: 8,
  },
  submitBtnText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '600',
  },
});
