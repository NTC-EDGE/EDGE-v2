import React, { useState, useMemo, useEffect } from 'react';
import {
  Modal,
  View,
  Text,
  TextInput,
  ScrollView,
  TouchableOpacity,
  Pressable,
  Platform,
  StyleSheet,
  useWindowDimensions,
} from 'react-native';
import {
  COLORS,
  SPACING,
  RADIUS,
  SHADOWS,
  TYPOGRAPHY,
  Icon as Lucide,
  useTheme,
} from '@edge/ui';
import {
  NTC_EDGE_MANUAL_CHAPTERS,
  MANUAL_ROLE_FILTERS,
  ManualRoleFilter,
  filterManualChapters,
  generatePrintableNtcManualHtml,
} from '../data/ntcManualContent';

export interface NtcManualModalProps {
  visible: boolean;
  currentRole?: string;
  onClose: () => void;
  onOpenSupportTicket?: () => void;
}

function mapCurrentRoleToFilter(role?: string): ManualRoleFilter {
  const lower = (role ?? '').toLowerCase();
  if (lower.includes('evaluator')) return 'Evaluator';
  if (lower.includes('accountant')) return 'Accountant';
  if (lower.includes('cashier')) return 'Cashier';
  if (lower.includes('issu')) return 'Issuance';
  if (lower.includes('admin') || lower.includes('director')) return 'Admin';
  return 'ALL';
}

export function NtcManualModal({
  visible,
  currentRole,
  onClose,
  onOpenSupportTicket,
}: NtcManualModalProps): React.ReactElement | null {
  const { colors, isDark } = useTheme();
  const { width, height } = useWindowDimensions();
  const isMobile = width < 640;

  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<ManualRoleFilter>('ALL');
  const [expandedId, setExpandedId] = useState<string | null>(
    NTC_EDGE_MANUAL_CHAPTERS[0]?.id ?? null
  );

  useEffect(() => {
    if (visible) {
      setSearchQuery('');
      setRoleFilter('ALL');
      setExpandedId(NTC_EDGE_MANUAL_CHAPTERS[0]?.id ?? null);
    }
  }, [visible]);

  const suggestedRole = useMemo(() => mapCurrentRoleToFilter(currentRole), [currentRole]);

  const filteredChapters = useMemo(
    () => filterManualChapters(NTC_EDGE_MANUAL_CHAPTERS, searchQuery, roleFilter),
    [searchQuery, roleFilter]
  );

  const handlePrintManual = () => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') {
      return;
    }
    const chaptersToPrint =
      filteredChapters.length > 0 ? filteredChapters : NTC_EDGE_MANUAL_CHAPTERS;
    const html = generatePrintableNtcManualHtml(chaptersToPrint, roleFilter);
    const printWin = window.open('', '_blank', 'width=960,height=760');
    if (printWin !== null) {
      printWin.document.open();
      printWin.document.write(html);
      printWin.document.close();
      printWin.focus();
      setTimeout(() => {
        try {
          printWin.print();
        } catch {
          // ignore browser print cancellation
        }
      }, 250);
    }
  };

  if (!visible) return null;

  const modalMaxHeight = Math.max(460, height - (isMobile ? 24 : 56));

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={[styles.overlay, isMobile && { padding: SPACING[10] }]}>
        <Pressable style={styles.backdrop} onPress={onClose} />

        <View
          style={[
            styles.modalCard,
            SHADOWS.modal,
            {
              backgroundColor: colors.cardBg,
              borderColor: colors.border,
              maxHeight: modalMaxHeight,
            },
          ]}
        >
          {/* Header */}
          <View
            style={[
              styles.header,
              { borderBottomColor: isDark ? colors.neutral[800] : colors.neutral[100] },
            ]}
          >
            <View style={styles.headerLeft}>
              <View
                style={[
                  styles.headerIcon,
                  { backgroundColor: isDark ? colors.neutral[800] : colors.brand.light },
                ]}
              >
                <Lucide
                  name="book-open"
                  size={20}
                  color={isDark ? colors.brand[400] : colors.brand.secondary}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.headerTitle, { color: colors.text }]} numberOfLines={1}>
                  NTC EDGE Staff &amp; Workstation Manual
                </Text>
                <Text style={[styles.headerSubtitle, { color: colors.textMuted }]} numberOfLines={1}>
                  Operational procedures for evaluation, billing, cashiering, issuance &amp; schedules
                </Text>
              </View>
            </View>

            <View style={styles.headerRight}>
              {Platform.OS === 'web' && !isMobile && (
                <TouchableOpacity
                  onPress={handlePrintManual}
                  activeOpacity={0.8}
                  style={[
                    styles.printBtn,
                    {
                      backgroundColor: isDark ? colors.neutral[800] : colors.brand.light,
                      borderColor: isDark ? colors.neutral[700] : colors.brand[200],
                    },
                  ]}
                >
                  <Lucide
                    name="printer"
                    size={14}
                    color={isDark ? colors.brand[400] : colors.brand.secondary}
                  />
                  <Text
                    style={[
                      styles.printBtnText,
                      { color: isDark ? colors.brand[300] : colors.brand.secondary },
                    ]}
                  >
                    Print / Save PDF
                  </Text>
                </TouchableOpacity>
              )}

              <TouchableOpacity
                onPress={onClose}
                activeOpacity={0.75}
                style={[
                  styles.closeBtn,
                  { backgroundColor: isDark ? colors.neutral[800] : colors.neutral[100] },
                ]}
              >
                <Lucide name="x" size={16} color={colors.text} />
              </TouchableOpacity>
            </View>
          </View>

          {/* Search & Role Filters */}
          <View
            style={[
              styles.toolbar,
              {
                backgroundColor: isDark ? colors.neutral[900] : colors.neutral[50],
                borderBottomColor: colors.border,
              },
            ]}
          >
            <View
              style={[
                styles.searchBox,
                {
                  backgroundColor: isDark ? colors.neutral[800] : COLORS.neutral.white,
                  borderColor: colors.border,
                },
              ]}
            >
              <Lucide name="search" size={15} color={colors.textMuted} />
              <TextInput
                value={searchQuery}
                onChangeText={setSearchQuery}
                placeholder="Search procedures (e.g., SOA, AF-51, QR scanner, calibration, return)..."
                placeholderTextColor={colors.textMuted}
                style={[styles.searchInput, { color: colors.text }]}
              />
              {searchQuery.length > 0 && (
                <TouchableOpacity onPress={() => setSearchQuery('')}>
                  <Lucide name="x" size={15} color={colors.textMuted} />
                </TouchableOpacity>
              )}
            </View>

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.roleFilterRow}
            >
              {MANUAL_ROLE_FILTERS.map((opt) => {
                const isActive = roleFilter === opt.id;
                const isYourRole = opt.id !== 'ALL' && opt.id === suggestedRole;
                return (
                  <TouchableOpacity
                    key={opt.id}
                    onPress={() => setRoleFilter(opt.id)}
                    activeOpacity={0.75}
                    style={[
                      styles.rolePill,
                      {
                        backgroundColor: isActive
                          ? isDark
                            ? colors.brand[600]
                            : colors.brand.primary
                          : isDark
                            ? colors.neutral[800]
                            : COLORS.neutral.white,
                        borderColor: isActive
                          ? isDark
                            ? colors.brand[500]
                            : colors.brand.primary
                          : colors.border,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.rolePillText,
                        { color: isActive ? COLORS.neutral.white : colors.textMuted },
                      ]}
                    >
                      {opt.label}
                      {isYourRole ? ' (Your Role)' : ''}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>

          {/* Chapters Body */}
          <ScrollView
            style={styles.bodyScroll}
            contentContainerStyle={styles.bodyContent}
            showsVerticalScrollIndicator={true}
          >
            {filteredChapters.length === 0 ? (
              <View style={styles.emptyBox}>
                <Lucide name="search" size={28} color={colors.textMuted} />
                <Text style={[styles.emptyTitle, { color: colors.text }]}>
                  No matching manual sections
                </Text>
                <Text style={[styles.emptyDesc, { color: colors.textMuted }]}>
                  Try clearing your search keyword or switching to &quot;All Roles&quot;.
                </Text>
              </View>
            ) : (
              filteredChapters.map((chapter) => {
                const isExpanded =
                  expandedId === chapter.id || searchQuery.trim().length > 0;
                return (
                  <View
                    key={chapter.id}
                    style={[
                      styles.chapterCard,
                      {
                        backgroundColor: isDark ? colors.neutral[900] : COLORS.neutral.white,
                        borderColor: isExpanded
                          ? isDark
                            ? colors.brand[600]
                            : colors.brand[300]
                          : colors.border,
                      },
                    ]}
                  >
                    <TouchableOpacity
                      onPress={() =>
                        setExpandedId((prev) => (prev === chapter.id ? null : chapter.id))
                      }
                      activeOpacity={0.75}
                      style={styles.chapterHeader}
                    >
                      <View
                        style={[
                          styles.chapterIconBox,
                          {
                            backgroundColor: isDark
                              ? colors.neutral[800]
                              : colors.brand.light,
                          },
                        ]}
                      >
                        <Lucide
                          name={chapter.icon}
                          size={17}
                          color={isDark ? colors.brand[400] : colors.brand.secondary}
                        />
                      </View>

                      <View style={{ flex: 1 }}>
                        <View style={styles.chapterMetaRow}>
                          <Text
                            style={[
                              styles.chapterNumber,
                              { color: isDark ? colors.brand[400] : colors.brand.primary },
                            ]}
                          >
                            CHAPTER {chapter.number}
                          </Text>
                          <Text style={[styles.chapterRoles, { color: colors.textMuted }]}>
                            {chapter.roles.join(' • ')}
                          </Text>
                        </View>
                        <Text style={[styles.chapterTitle, { color: colors.text }]}>
                          {chapter.title}
                        </Text>
                        <Text style={[styles.chapterSummary, { color: colors.textMuted }]}>
                          {chapter.summary}
                        </Text>
                      </View>

                      <Lucide
                        name={isExpanded ? 'chevron-up' : 'chevron-down'}
                        size={18}
                        color={colors.textMuted}
                      />
                    </TouchableOpacity>

                    {isExpanded && (
                      <View
                        style={[
                          styles.chapterBody,
                          { borderTopColor: isDark ? colors.neutral[800] : colors.neutral[100] },
                        ]}
                      >
                        {chapter.steps.map((step, idx) => (
                          <View key={step.title} style={styles.stepRow}>
                            <View
                              style={[
                                styles.stepIndex,
                                {
                                  backgroundColor: isDark
                                    ? colors.neutral[800]
                                    : colors.brand.light,
                                },
                              ]}
                            >
                              <Text
                                style={[
                                  styles.stepIndexText,
                                  { color: isDark ? colors.brand[400] : colors.brand.secondary },
                                ]}
                              >
                                {idx + 1}
                              </Text>
                            </View>
                            <View style={{ flex: 1 }}>
                              <Text style={[styles.stepTitle, { color: colors.text }]}>
                                {step.title}
                              </Text>
                              <Text style={[styles.stepDetail, { color: colors.textMuted }]}>
                                {step.detail}
                              </Text>
                            </View>
                          </View>
                        ))}

                        <View
                          style={[
                            styles.tipBox,
                            {
                              backgroundColor: isDark ? colors.neutral[800] : '#EFF6FF',
                              borderColor: isDark ? colors.brand[700] : '#BFDBFE',
                            },
                          ]}
                        >
                          <Lucide
                            name="info"
                            size={15}
                            color={isDark ? colors.brand[400] : '#1D4ED8'}
                          />
                          <Text
                            style={[
                              styles.tipText,
                              { color: isDark ? colors.text : '#1E3A8A' },
                            ]}
                          >
                            <Text style={{ fontWeight: '700' }}>Operational Tip: </Text>
                            {chapter.tip}
                          </Text>
                        </View>
                      </View>
                    )}
                  </View>
                );
              })
            )}
          </ScrollView>

          {/* Footer */}
          <View
            style={[
              styles.footer,
              {
                backgroundColor: isDark ? colors.neutral[900] : colors.neutral[50],
                borderTopColor: colors.border,
                flexDirection: isMobile ? 'column' : 'row',
              },
            ]}
          >
            <View style={styles.footerLeft}>
              <Text style={[styles.footerHint, { color: colors.textMuted }]}>
                Still need technical assistance?
              </Text>
              {onOpenSupportTicket !== undefined && (
                <TouchableOpacity
                  onPress={() => {
                    onClose();
                    onOpenSupportTicket();
                  }}
                  activeOpacity={0.75}
                >
                  <Text
                    style={[
                      styles.footerLink,
                      { color: isDark ? colors.brand[400] : colors.brand.primary },
                    ]}
                  >
                    Submit a Support Ticket
                  </Text>
                </TouchableOpacity>
              )}
            </View>

            <View style={styles.footerActions}>
              {Platform.OS === 'web' && isMobile && (
                <TouchableOpacity
                  onPress={handlePrintManual}
                  activeOpacity={0.8}
                  style={[
                    styles.footerSecondaryBtn,
                    {
                      backgroundColor: isDark ? colors.neutral[800] : colors.brand.light,
                      borderColor: colors.border,
                    },
                  ]}
                >
                  <Lucide name="printer" size={14} color={colors.text} />
                  <Text style={[styles.footerBtnText, { color: colors.text }]}>Print</Text>
                </TouchableOpacity>
              )}

              <TouchableOpacity
                onPress={onClose}
                activeOpacity={0.8}
                style={[
                  styles.footerCloseBtn,
                  {
                    backgroundColor: isDark ? colors.brand.primary : colors.brand.secondary,
                  },
                ]}
              >
                <Text style={styles.footerCloseBtnText}>Close Manual</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.65)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: SPACING[16],
  },
  backdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  modalCard: {
    width: '100%',
    maxWidth: 860,
    alignSelf: 'center',
    borderRadius: RADIUS.dialog,
    borderWidth: 1,
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING[20],
    paddingVertical: SPACING[16],
    borderBottomWidth: 1,
    gap: SPACING[12],
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[12],
    flex: 1,
    minWidth: 0,
  },
  headerIcon: {
    width: 40,
    height: 40,
    borderRadius: RADIUS.card,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 17,
    fontWeight: TYPOGRAPHY.weights.bold,
  },
  headerSubtitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    marginTop: 2,
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  printBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: RADIUS.button,
    borderWidth: 1,
  },
  printBtnText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    fontWeight: TYPOGRAPHY.weights.bold,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: RADIUS.circle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  toolbar: {
    paddingHorizontal: SPACING[20],
    paddingVertical: SPACING[12],
    borderBottomWidth: 1,
    gap: 10,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 40,
    borderRadius: RADIUS.input,
    borderWidth: 1,
    paddingHorizontal: 12,
  },
  searchInput: {
    flex: 1,
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    height: '100%',
  },
  roleFilterRow: {
    flexDirection: 'row',
    gap: 8,
  },
  rolePill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  rolePillText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11.5,
    fontWeight: TYPOGRAPHY.weights.semibold,
  },
  bodyScroll: {
    flexShrink: 1,
  },
  bodyContent: {
    padding: SPACING[20],
    gap: 12,
  },
  emptyBox: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 40,
    gap: 8,
  },
  emptyTitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 15,
    fontWeight: TYPOGRAPHY.weights.bold,
  },
  emptyDesc: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    textAlign: 'center',
  },
  chapterCard: {
    borderRadius: RADIUS.card,
    borderWidth: 1,
    overflow: 'hidden',
  },
  chapterHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: SPACING[16],
    gap: 12,
  },
  chapterIconBox: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chapterMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 2,
  },
  chapterNumber: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 10.5,
    fontWeight: TYPOGRAPHY.weights.bold,
    letterSpacing: 0.6,
  },
  chapterRoles: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 10.5,
    fontWeight: TYPOGRAPHY.weights.medium,
  },
  chapterTitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 15,
    fontWeight: TYPOGRAPHY.weights.bold,
  },
  chapterSummary: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12.5,
    marginTop: 2,
    lineHeight: 18,
  },
  chapterBody: {
    borderTopWidth: 1,
    padding: SPACING[16],
    gap: 12,
  },
  stepRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  stepIndex: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  stepIndexText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    fontWeight: TYPOGRAPHY.weights.bold,
  },
  stepTitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    fontWeight: TYPOGRAPHY.weights.bold,
  },
  stepDetail: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12.5,
    lineHeight: 18,
    marginTop: 2,
  },
  tipBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    padding: 10,
    borderRadius: 8,
    borderWidth: 1,
    marginTop: 2,
  },
  tipText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    lineHeight: 17,
    flex: 1,
  },
  footer: {
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: SPACING[20],
    paddingVertical: SPACING[12],
    borderTopWidth: 1,
    gap: 10,
  },
  footerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexWrap: 'wrap',
  },
  footerHint: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12.5,
  },
  footerLink: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12.5,
    fontWeight: TYPOGRAPHY.weights.bold,
    textDecorationLine: 'underline',
  },
  footerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  footerSecondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: RADIUS.button,
    borderWidth: 1,
  },
  footerBtnText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    fontWeight: TYPOGRAPHY.weights.semibold,
  },
  footerCloseBtn: {
    paddingHorizontal: 18,
    paddingVertical: 9,
    borderRadius: RADIUS.button,
  },
  footerCloseBtnText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: COLORS.neutral.white,
  },
});
