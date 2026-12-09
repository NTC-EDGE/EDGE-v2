import React, { useState, useMemo } from 'react';
import {
  StyleSheet,
  View,
  Text,
  TextInput,
  Pressable,
  useWindowDimensions,
  ActivityIndicator,
} from 'react-native';
import { COLORS, SPACING, RADIUS, SHADOWS, TYPOGRAPHY, Icon as Lucide, SkeletonLoader } from '@edge/ui';
import { useAdminFeedback, parseNtcCsmSurveyRatings } from '@edge/api';
import { useAuthContext } from '../../auth/context/AuthContext';
import { StatutoryReportPreviewModal } from '../../reports/components/StatutoryReportPreviewModal';
import { STATUTORY_REPORTS_LIST } from '../../reports/utils/statutoryReportGenerator';
import { FeedbackItem } from '../types/adminSettingsTypes';

interface FeedbackTabProps {
  feedback?: FeedbackItem[];
  onDeleteFeedback?: (id: string, subject: string) => void;
}

export function FeedbackTab({ onDeleteFeedback }: FeedbackTabProps) {
  const { width } = useWindowDimensions();
  const isMobile = width < 768;
  const { user } = useAuthContext();

  const { feedback: apiFeedback, isLoading, isError, refetch } = useAdminFeedback(user?.tenantId);

  const [searchQuery, setSearchQuery] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [showArtaCsmModal, setShowArtaCsmModal] = useState(false);

  const artaCsmReportMeta = useMemo(
    () => STATUTORY_REPORTS_LIST.find((r) => r.code === 'ARTA-CSM-EXT') ?? null,
    []
  );

  const defaultMonthRange = useMemo(() => {
    const now = new Date();
    const start = new Date(now.getFullYear(), now.getMonth(), 1).toISOString().slice(0, 10);
    const end = now.toISOString().slice(0, 10);
    return { start, end, period: `${start} to ${end}` };
  }, []);

  const tenantDisplayName = useMemo(() => {
    const fromFb = apiFeedback.find((f) => typeof f.tenantName === 'string' && f.tenantName.trim().length > 0)?.tenantName;
    if (typeof fromFb === 'string' && fromFb.trim().length > 0) return fromFb.trim();
    if (typeof user?.tenantName === 'string' && user.tenantName.trim().length > 0) return user.tenantName.trim();
    return 'NTC Regional Office';
  }, [apiFeedback, user?.tenantName]);

  const filteredFeedback = useMemo(() => {
    if (searchQuery.trim() === '') return apiFeedback;
    const lower = searchQuery.toLowerCase();
    return apiFeedback.filter(
      (item) =>
        item.senderName.toLowerCase().includes(lower) ||
        item.senderEmail.toLowerCase().includes(lower) ||
        item.subject.toLowerCase().includes(lower) ||
        item.message.toLowerCase().includes(lower) ||
        (item.tenantName ?? '').toLowerCase().includes(lower) ||
        (item.tenantCode ?? '').toLowerCase().includes(lower) ||
        (item.referenceNumber ?? '').toLowerCase().includes(lower) ||
        (item.serviceName ?? '').toLowerCase().includes(lower)
    );
  }, [apiFeedback, searchQuery]);

  const toggleExpand = (id: string) => {
    setExpandedId((prev) => (prev === id ? null : id));
  };

  const renderRatingStars = (rating: number) => {
    const stars = [];
    for (let i = 1; i <= 5; i++) {
      stars.push(
        <Lucide
          key={i}
          name="star"
          size={14}
          color={i <= rating ? COLORS.semantic.warning : COLORS.neutral[300]}
          style={{ marginRight: 2 }}
        />
      );
    }
    return <View style={styles.starsRow}>{stars}</View>;
  };

  return (
    <View style={styles.container}>
      {/* Control Toolbar */}
      <View style={[styles.controlBar, isMobile && styles.controlBarMobile]}>
        {/* Search Box */}
        <View style={styles.searchBox}>
          <Lucide name="search" size={18} color={COLORS.neutral[400]} />
          <TextInput
            style={styles.searchInput}
            placeholder="Search Feedbacks..."
            placeholderTextColor={COLORS.neutral[400]}
            value={searchQuery}
            onChangeText={setSearchQuery}
          />
          {searchQuery.length > 0 && (
            <Pressable onPress={() => setSearchQuery('')}>
              <Lucide name="x" size={16} color={COLORS.neutral[400]} />
            </Pressable>
          )}
        </View>

        {/* Refresh & Filter Controls */}
        <View style={styles.filterControlsRow}>
          {artaCsmReportMeta !== null && (
            <Pressable
              style={[styles.filterBtn, styles.csmReportBtn]}
              onPress={() => setShowArtaCsmModal(true)}
            >
              <Lucide name="file-text" size={15} color="#0F766E" />
              <Text style={[styles.filterBtnText, styles.csmReportBtnText]}>ARTA CSM Report</Text>
            </Pressable>
          )}
          <Pressable style={styles.filterBtn} onPress={() => refetch()}>
            <Lucide name="refresh-cw" size={15} color={COLORS.brand[700]} />
            <Text style={styles.filterBtnText}>Refresh</Text>
          </Pressable>
        </View>
      </View>

      {/* Loading state */}
      {isLoading && (
        <View style={styles.listContainer}>
          <SkeletonLoader height={80} borderRadius={RADIUS.card} />
          <SkeletonLoader height={80} borderRadius={RADIUS.card} />
        </View>
      )}

      {/* Error state */}
      {isError && !isLoading && (
        <View style={styles.centeredState}>
          <Lucide name="alert-triangle" size={32} color={COLORS.brand[600]} />
          <Text style={styles.stateText}>Failed to load feedback from server.</Text>
          <Pressable style={styles.retryButton} onPress={() => refetch()}>
            <Text style={styles.retryText}>Retry</Text>
          </Pressable>
        </View>
      )}

      {/* Feedback Accordion Cards List */}
      {!isLoading && !isError && (
        <View style={styles.listContainer}>
          {filteredFeedback.length === 0 ? (
            <View style={[styles.emptyCard, SHADOWS.card]}>
              <Lucide name="message-square" size={36} color={COLORS.neutral[400]} />
              <Text style={styles.emptyTitle}>No feedback entries found</Text>
              <Text style={styles.emptySubtitle}>No customer feedback submissions recorded in the database yet.</Text>
            </View>
          ) : (
            filteredFeedback.map((item) => {
              const isExpanded = expandedId === item.id;
              const isPreReleaseCsm = item.feedbackContext === 'PreRelease';
              const csmRatings = parseNtcCsmSurveyRatings(item.surveyRatingsJson);

              return (
                <View key={item.id} style={[styles.card, SHADOWS.card]}>
                  {/* Header Row */}
                  <View style={styles.cardHeader}>
                    <View style={styles.senderWrapper}>
                      <Text style={styles.senderName}>{item.senderName}</Text>

                      <View style={styles.subtextRow}>
                        <View style={styles.emailRow}>
                          <Lucide name="mail" size={14} color={COLORS.neutral[400]} />
                          <Text style={styles.senderEmail}>{item.senderEmail}</Text>
                        </View>

                        <Text style={styles.separatorDot}>·</Text>
                        {renderRatingStars(item.rating)}

                        {isPreReleaseCsm && (
                          <View
                            style={{
                              backgroundColor: '#ECFDF5',
                              borderWidth: 1,
                              borderColor: '#A7F3D0',
                              paddingHorizontal: 8,
                              paddingVertical: 2,
                              borderRadius: 999,
                            }}
                          >
                            <Text
                              style={{
                                fontFamily: TYPOGRAPHY.fonts.primary,
                                fontSize: 11,
                                fontWeight: '700',
                                color: '#047857',
                              }}
                            >
                              Pre-Release CSM{csmRatings?.channel === 'WalkIn' ? ' (Walk-In)' : ''}
                            </Text>
                          </View>
                        )}

                        {typeof item.referenceNumber === 'string' && item.referenceNumber.length > 0 && (
                          <View
                            style={{
                              backgroundColor: '#EFF6FF',
                              borderWidth: 1,
                              borderColor: '#BFDBFE',
                              paddingHorizontal: 8,
                              paddingVertical: 2,
                              borderRadius: 999,
                            }}
                          >
                            <Text
                              style={{
                                fontFamily: TYPOGRAPHY.fonts.primary,
                                fontSize: 11,
                                fontWeight: '700',
                                color: '#1D4ED8',
                              }}
                            >
                              Ref: {item.referenceNumber}
                            </Text>
                          </View>
                        )}

                        <Text style={styles.separatorDot}>·</Text>
                        <View style={styles.badgePurple}>
                          <Text style={styles.badgeTextPurple}>{item.subject || 'Feedback'}</Text>
                        </View>

                        <View style={styles.badgeOffice}>
                          <Lucide name="map-pin" size={11} color={COLORS.brand[700]} />
                          <Text style={styles.badgeOfficeText}>
                            {item.tenantName || 'NTC Central Office'}
                          </Text>
                        </View>

                        <View style={styles.badgeDate}>
                          <Text style={styles.badgeDateText}>
                            DATE: {new Date(item.createdAt).toLocaleDateString()}
                          </Text>
                        </View>
                      </View>
                    </View>

                    <View style={styles.headerRight}>
                      {onDeleteFeedback && (
                        <Pressable
                          style={[styles.actionBtn, styles.deleteBtn]}
                          onPress={() => onDeleteFeedback(item.id, item.senderName)}
                        >
                          <Lucide name="trash-2" size={15} color={COLORS.semantic.error} />
                        </Pressable>
                      )}

                      <View style={styles.verticalDivider} />

                      <Pressable
                        style={styles.expandBtn}
                        onPress={() => toggleExpand(item.id)}
                      >
                        <Lucide
                          name={isExpanded ? 'chevron-up' : 'chevron-down'}
                          size={18}
                          color={COLORS.neutral[600]}
                        />
                      </Pressable>
                    </View>
                  </View>

                  {/* Expanded Content */}
                  {isExpanded && (
                    <View style={styles.expandedContent}>
                      <View style={styles.expandedHeaderLeft}>
                        <Lucide name="message-square" size={16} color={COLORS.brand[600]} />
                        <Text style={styles.expandedHeaderText}>FEEDBACK MESSAGE</Text>
                      </View>

                      <View style={styles.messageBox}>
                        <Text style={styles.messageText}>
                          {item.message || 'No comment provided.'}
                        </Text>
                      </View>

                      {csmRatings !== null && (
                        <View
                          style={{
                            marginTop: 10,
                            padding: 12,
                            borderRadius: RADIUS.button,
                            backgroundColor: '#F8FAFC',
                            borderWidth: 1,
                            borderColor: '#E2E8F0',
                            gap: 8,
                          }}
                        >
                          <Text
                            style={{
                              fontFamily: TYPOGRAPHY.fonts.primary,
                              fontSize: 11,
                              fontWeight: '700',
                              color: '#0F2C59',
                              letterSpacing: 0.4,
                            }}
                          >
                            ARTA CSM BREAKDOWN ({csmRatings.clientType} · CC1: {csmRatings.cc1} · CC2: {csmRatings.cc2} · CC3: {csmRatings.cc3})
                          </Text>
                          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                            {[
                              { label: 'SQD0 Overall', score: csmRatings.sqd0 },
                              { label: 'SQD1 Time', score: csmRatings.sqd1 },
                              { label: 'SQD2 Steps', score: csmRatings.sqd2 },
                              { label: 'SQD3 Ease', score: csmRatings.sqd3 },
                              { label: 'SQD4 Info', score: csmRatings.sqd4 },
                              { label: 'SQD5 Fees', score: csmRatings.sqd5 },
                              { label: 'SQD6 Fairness', score: csmRatings.sqd6 },
                              { label: 'SQD7 Staff', score: csmRatings.sqd7 },
                              { label: 'SQD8 Outcome', score: csmRatings.sqd8 },
                            ].map(({ label, score }) => (
                              <View
                                key={label}
                                style={{
                                  paddingHorizontal: 8,
                                  paddingVertical: 4,
                                  borderRadius: 6,
                                  backgroundColor: '#FFFFFF',
                                  borderWidth: 1,
                                  borderColor: '#CBD5E1',
                                }}
                              >
                                <Text
                                  style={{
                                    fontFamily: TYPOGRAPHY.fonts.primary,
                                    fontSize: 11,
                                    fontWeight: '600',
                                    color: '#334155',
                                  }}
                                >
                                  {label}: {String(score)}
                                </Text>
                              </View>
                            ))}
                          </View>
                        </View>
                      )}
                    </View>
                  )}
                </View>
              );
            })
          )}
        </View>
      )}

      {/* Footer Pagination Bar */}
      {!isLoading && !isError && (
        <View style={[styles.paginationBar, isMobile && styles.paginationBarMobile]}>
          <Text style={styles.paginationShowing}>
            Showing {filteredFeedback.length} of {apiFeedback.length} entries
          </Text>
        </View>
      )}

      {/* Official ARTA CSM Report Preview & Export Modal */}
      {artaCsmReportMeta !== null && (
        <StatutoryReportPreviewModal
          visible={showArtaCsmModal}
          report={artaCsmReportMeta}
          tenantName={tenantDisplayName}
          tenantId={user?.tenantId ?? null}
          period={defaultMonthRange.period}
          startDate={defaultMonthRange.start}
          endDate={defaultMonthRange.end}
          applications={[]}
          transactions={[]}
          feedback={apiFeedback}
          userName={user?.name ?? null}
          onClose={() => setShowArtaCsmModal(false)}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: SPACING[16],
    paddingBottom: SPACING[32],
  },
  controlBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING[12],
    flexWrap: 'wrap',
  },
  controlBarMobile: {
    flexDirection: 'column',
    alignItems: 'stretch',
  },
  searchBox: {
    flex: 1,
    minWidth: 260,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[8],
    backgroundColor: COLORS.neutral.white,
    borderColor: COLORS.neutral[200],
    borderWidth: 1,
    borderRadius: RADIUS.input,
    paddingHorizontal: SPACING[12],
    height: 44,
  },
  searchInput: {
    flex: 1,
    fontSize: TYPOGRAPHY.sizes.body,
    fontFamily: TYPOGRAPHY.fonts.primary,
    color: COLORS.neutral[900],
  },
  filterControlsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[8],
  },
  filterBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: COLORS.brand.light,
    paddingHorizontal: 14,
    height: 44,
    borderRadius: RADIUS.input,
  },
  filterBtnText: {
    fontSize: 13,
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontWeight: '700',
    color: COLORS.brand[700],
  },
  listContainer: {
    gap: SPACING[12],
  },
  card: {
    backgroundColor: COLORS.neutral.white,
    borderRadius: RADIUS.card,
    borderColor: COLORS.neutral[200],
    borderWidth: 1,
    overflow: 'hidden',
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: SPACING[16],
    gap: SPACING[12],
    flexWrap: 'wrap',
  },
  senderWrapper: {
    flex: 1,
    minWidth: 280,
  },
  senderName: {
    fontSize: TYPOGRAPHY.sizes.cardTitle,
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontWeight: '700',
    color: COLORS.neutral[900],
  },
  subtextRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: SPACING[8],
    marginTop: 4,
  },
  emailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  senderEmail: {
    fontSize: TYPOGRAPHY.sizes.caption,
    fontFamily: TYPOGRAPHY.fonts.primary,
    color: COLORS.neutral[500],
  },
  separatorDot: {
    color: COLORS.neutral[400],
    fontWeight: '700',
  },
  starsRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  badgePurple: {
    backgroundColor: COLORS.brand.light,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: RADIUS.circle,
  },
  badgeTextPurple: {
    fontSize: 11,
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontWeight: '700',
    color: COLORS.brand[700],
  },
  badgeOffice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#EFF6FF',
    borderColor: '#BFDBFE',
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: RADIUS.circle,
  },
  badgeOfficeText: {
    fontSize: 11,
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontWeight: '700',
    color: COLORS.brand[700],
  },
  badgeDate: {
    backgroundColor: COLORS.neutral[100],
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: RADIUS.circle,
  },
  badgeDateText: {
    fontSize: 11,
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontWeight: '700',
    color: COLORS.neutral[500],
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[4],
  },
  actionBtn: {
    width: 32,
    height: 32,
    borderRadius: RADIUS.input,
    backgroundColor: COLORS.neutral[100],
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: COLORS.neutral[200],
  },
  deleteBtn: {
    backgroundColor: COLORS.semantic.errorBg,
    borderColor: COLORS.semantic.errorBorder,
  },
  verticalDivider: {
    width: 1,
    height: 20,
    backgroundColor: COLORS.neutral[200],
    marginHorizontal: SPACING[4],
  },
  expandBtn: {
    width: 32,
    height: 32,
    justifyContent: 'center',
    alignItems: 'center',
  },
  expandedContent: {
    borderTopWidth: 1,
    borderTopColor: COLORS.neutral[200],
    backgroundColor: COLORS.neutral[50],
    padding: SPACING[16],
    gap: SPACING[12],
  },
  expandedHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  expandedHeaderText: {
    fontSize: 12,
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontWeight: '700',
    color: COLORS.neutral[400],
    letterSpacing: 0.5,
  },
  messageBox: {
    backgroundColor: COLORS.neutral.white,
    borderColor: COLORS.neutral[200],
    borderWidth: 1,
    borderRadius: 12,
    padding: SPACING[16],
  },
  messageText: {
    fontSize: 14,
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontWeight: '500',
    color: COLORS.neutral[700],
    lineHeight: 20,
  },
  centeredState: {
    padding: SPACING[32],
    alignItems: 'center',
    gap: 12,
  },
  stateText: {
    fontSize: 14,
    color: COLORS.neutral[600],
  },
  retryButton: {
    paddingHorizontal: SPACING[16],
    paddingVertical: 8,
    backgroundColor: COLORS.brand[600],
    borderRadius: RADIUS.button,
  },
  retryText: {
    color: COLORS.neutral.white,
    fontWeight: '600',
  },
  emptyCard: {
    backgroundColor: COLORS.neutral.white,
    borderRadius: RADIUS.card,
    padding: SPACING[32],
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING[4],
  },
  emptyTitle: {
    fontSize: TYPOGRAPHY.sizes.cardTitle,
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontWeight: '700',
    color: COLORS.neutral[700],
  },
  emptySubtitle: {
    fontSize: TYPOGRAPHY.sizes.caption,
    fontFamily: TYPOGRAPHY.fonts.primary,
    color: COLORS.neutral[500],
  },
  paginationBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: SPACING[12],
    flexWrap: 'wrap',
    gap: SPACING[12],
  },
  paginationBarMobile: {
    flexDirection: 'column',
    alignItems: 'flex-start',
  },
  paginationShowing: {
    fontSize: TYPOGRAPHY.sizes.caption,
    fontFamily: TYPOGRAPHY.fonts.primary,
    color: COLORS.neutral[500],
    fontWeight: '500',
  },
  csmReportBtn: {
    backgroundColor: '#F0FDFA',
    borderColor: '#99F6E4',
  },
  csmReportBtnText: {
    color: '#0F766E',
  },
});
