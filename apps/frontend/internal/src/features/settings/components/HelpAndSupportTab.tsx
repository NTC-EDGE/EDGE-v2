import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ActivityIndicator,
  StyleSheet,
  Platform,
} from 'react-native';
import {
  COLORS,
  SPACING,
  RADIUS,
  TYPOGRAPHY,
  Icon as Lucide,
  useTheme,
  AnimatedCard,
} from '@edge/ui';
import {
  supportTicketService,
  SupportTicketDto,
  SupportTicketStatus,
  SupportTicketPriority,
} from '@edge/api';
import { NTC_EDGE_MANUAL_CHAPTERS } from '../data/ntcManualContent';
import { NtcManualModal } from './NtcManualModal';
import { SubmitSupportTicketModal } from './SubmitSupportTicketModal';

export interface HelpAndSupportTabProps {
  reporterName: string;
  reporterEmail: string;
  reporterRole: string;
  tenantId?: string;
  cardPadding?: number;
}

function getStatusBadgeStyle(status: SupportTicketStatus): {
  bg: string;
  border: string;
  text: string;
} {
  switch (status) {
    case 'Resolved':
    case 'Closed':
      return { bg: '#ECFDF5', border: '#6EE7B7', text: '#047857' };
    case 'In Progress':
      return { bg: '#EFF6FF', border: '#93C5FD', text: '#1D4ED8' };
    case 'Open':
    default:
      return { bg: '#FFFBEB', border: '#FCD34D', text: '#B45309' };
  }
}

function getPriorityBadgeColor(priority: SupportTicketPriority): string {
  switch (priority) {
    case 'Urgent':
      return '#DC2626';
    case 'High':
      return '#EA580C';
    case 'Medium':
      return '#2563EB';
    case 'Low':
    default:
      return '#16A34A';
  }
}

export function HelpAndSupportTab({
  reporterName,
  reporterEmail,
  reporterRole,
  tenantId,
  cardPadding = 28,
}: HelpAndSupportTabProps): React.ReactElement {
  const { colors, isDark } = useTheme();

  const [isManualOpen, setIsManualOpen] = useState(false);
  const [isTicketModalOpen, setIsTicketModalOpen] = useState(false);

  const [myTickets, setMyTickets] = useState<SupportTicketDto[]>([]);
  const [isLoadingTickets, setIsLoadingTickets] = useState(false);
  const [ticketsError, setTicketsError] = useState<string | null>(null);
  const [expandedTicketId, setExpandedTicketId] = useState<string | null>(null);

  const loadMyTickets = useCallback(async () => {
    setIsLoadingTickets(true);
    setTicketsError(null);
    const [data, err] = await supportTicketService.getMyTickets();
    setIsLoadingTickets(false);
    if (err !== null) {
      setTicketsError(err);
      return;
    }
    if (Array.isArray(data)) {
      setMyTickets(data);
    }
  }, []);

  useEffect(() => {
    void loadMyTickets();
  }, [loadMyTickets]);

  const handleTicketCreated = useCallback((created: SupportTicketDto) => {
    setMyTickets((prev) => [created, ...prev.filter((t) => t.id !== created.id)]);
    setExpandedTicketId(created.id);
  }, []);

  return (
    <>
      <AnimatedCard delay={0} padding={cardPadding} style={styles.card}>
        <View style={styles.cardHeader}>
          <Text style={[styles.cardTitle, { color: colors.text }]}>
            Help &amp; System Support
          </Text>
          <Text style={[styles.cardSubtitle, { color: colors.textMuted }]}>
            NTC EDGE operational guide and technical support desk.
          </Text>
        </View>

        {/* Interactive Support Actions */}
        <View style={styles.supportList}>
          <TouchableOpacity
            onPress={() => setIsManualOpen(true)}
            activeOpacity={0.78}
            style={[
              styles.supportItem,
              {
                backgroundColor: isDark ? colors.neutral[800] : colors.neutral[50],
                borderColor: colors.border,
              },
              Platform.select({ web: { cursor: 'pointer' } }),
            ]}
          >
            <View
              style={[
                styles.supportIconCircle,
                { backgroundColor: isDark ? colors.neutral[700] : colors.brand.light },
              ]}
            >
              <Lucide
                name="book-open"
                size={20}
                color={isDark ? colors.brand[400] : colors.brand.secondary}
              />
            </View>
            <View style={styles.supportText}>
              <View style={styles.supportTitleRow}>
                <Text style={[styles.supportTitle, { color: colors.text }]}>
                  NTC Edge Staff &amp; Workstation Manual
                </Text>
                <View
                  style={[
                    styles.metaPill,
                    { backgroundColor: isDark ? colors.neutral[700] : '#DBEAFE' },
                  ]}
                >
                  <Text
                    style={[
                      styles.metaPillText,
                      { color: isDark ? colors.brand[300] : '#1D4ED8' },
                    ]}
                  >
                    {NTC_EDGE_MANUAL_CHAPTERS.length} Chapters • Printable
                  </Text>
                </View>
              </View>
              <Text style={[styles.supportDesc, { color: colors.textMuted }]}>
                Comprehensive operational guidelines on queue evaluation, SOA/OP/OR, issuance &amp; QR check-in.
              </Text>
            </View>
            <Lucide name="chevron-right" size={18} color={colors.textMuted} />
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => setIsTicketModalOpen(true)}
            activeOpacity={0.78}
            style={[
              styles.supportItem,
              {
                backgroundColor: isDark ? colors.neutral[800] : colors.neutral[50],
                borderColor: colors.border,
              },
              Platform.select({ web: { cursor: 'pointer' } }),
            ]}
          >
            <View
              style={[
                styles.supportIconCircle,
                { backgroundColor: isDark ? colors.neutral[700] : colors.semantic.successBg },
              ]}
            >
              <Lucide name="mail" size={20} color={colors.semantic.success} />
            </View>
            <View style={styles.supportText}>
              <View style={styles.supportTitleRow}>
                <Text style={[styles.supportTitle, { color: colors.text }]}>
                  Submit Support Ticket
                </Text>
                <View
                  style={[
                    styles.metaPill,
                    { backgroundColor: isDark ? colors.neutral[700] : colors.semantic.successBg },
                  ]}
                >
                  <Text
                    style={[
                      styles.metaPillText,
                      { color: isDark ? colors.semantic.success : '#047857' },
                    ]}
                  >
                    Central IT Helpdesk
                  </Text>
                </View>
              </View>
              <Text style={[styles.supportDesc, { color: colors.textMuted }]}>
                Report system errors, RBAC permission issues, or billing/printing incidents directly to NTC Central IT.
              </Text>
            </View>
            <Lucide name="chevron-right" size={18} color={colors.textMuted} />
          </TouchableOpacity>
        </View>

        {/* My Submitted Support Tickets Tracker */}
        <View
          style={[
            styles.ticketsSection,
            { borderTopColor: isDark ? colors.neutral[800] : colors.neutral[100] },
          ]}
        >
          <View style={styles.ticketsHeaderRow}>
            <View>
              <Text style={[styles.ticketsSectionTitle, { color: colors.text }]}>
                My Submitted Support Tickets ({myTickets.length})
              </Text>
              <Text style={[styles.ticketsSectionSub, { color: colors.textMuted }]}>
                Track status updates and technical resolutions from NTC Central IT.
              </Text>
            </View>

            <TouchableOpacity
              onPress={() => {
                void loadMyTickets();
              }}
              disabled={isLoadingTickets}
              activeOpacity={0.75}
              style={[
                styles.refreshBtn,
                {
                  backgroundColor: isDark ? colors.neutral[800] : colors.neutral[100],
                  borderColor: colors.border,
                },
              ]}
            >
              <Lucide name="refresh-cw" size={13} color={colors.text} />
              <Text style={[styles.refreshBtnText, { color: colors.text }]}>Refresh</Text>
            </TouchableOpacity>
          </View>

          {isLoadingTickets && myTickets.length === 0 ? (
            <View style={styles.loadingRow}>
              <ActivityIndicator size="small" color={colors.brand.primary} />
              <Text style={[styles.loadingText, { color: colors.textMuted }]}>
                Loading your support tickets...
              </Text>
            </View>
          ) : ticketsError !== null ? (
            <View
              style={[
                styles.errorBox,
                {
                  backgroundColor: colors.semantic.errorBg,
                  borderColor: colors.semantic.errorBorder,
                },
              ]}
            >
              <Lucide name="alert-circle" size={15} color={colors.semantic.error} />
              <Text style={[styles.errorText, { color: colors.semantic.errorText }]}>
                {ticketsError}
              </Text>
            </View>
          ) : myTickets.length === 0 ? (
            <View
              style={[
                styles.emptyTicketsBox,
                {
                  backgroundColor: isDark ? colors.neutral[900] : colors.neutral[50],
                  borderColor: colors.border,
                },
              ]}
            >
              <Lucide name="check-circle" size={20} color={colors.textMuted} />
              <Text style={[styles.emptyTicketsText, { color: colors.textMuted }]}>
                You have no submitted support tickets yet. Click &quot;Submit Support Ticket&quot; above whenever you need technical assistance.
              </Text>
            </View>
          ) : (
            <View style={styles.ticketsList}>
              {myTickets.map((ticket) => {
                const isExpanded = expandedTicketId === ticket.id;
                const statusBadge = getStatusBadgeStyle(ticket.status);
                const priorityColor = getPriorityBadgeColor(ticket.priority);
                return (
                  <View
                    key={ticket.id}
                    style={[
                      styles.ticketCard,
                      {
                        backgroundColor: isDark ? colors.neutral[900] : COLORS.neutral.white,
                        borderColor: colors.border,
                      },
                    ]}
                  >
                    <TouchableOpacity
                      onPress={() =>
                        setExpandedTicketId((prev) => (prev === ticket.id ? null : ticket.id))
                      }
                      activeOpacity={0.75}
                      style={styles.ticketRowTop}
                    >
                      <View style={{ flex: 1, gap: 4 }}>
                        <View style={styles.ticketCodeLine}>
                          <Text
                            style={[
                              styles.ticketNumberText,
                              { color: isDark ? colors.brand[400] : colors.brand.primary },
                            ]}
                          >
                            {ticket.ticketNumber}
                          </Text>
                          <View
                            style={[
                              styles.statusPill,
                              {
                                backgroundColor: statusBadge.bg,
                                borderColor: statusBadge.border,
                              },
                            ]}
                          >
                            <Text style={[styles.statusPillText, { color: statusBadge.text }]}>
                              {ticket.status}
                            </Text>
                          </View>
                          <Text style={[styles.priorityTag, { color: priorityColor }]}>
                            • {ticket.priority} Priority
                          </Text>
                        </View>

                        <Text style={[styles.ticketSubjectText, { color: colors.text }]}>
                          {ticket.subject}
                        </Text>

                        <Text style={[styles.ticketMetaText, { color: colors.textMuted }]}>
                          {ticket.category}
                          {ticket.affectedModule ? ` • ${ticket.affectedModule}` : ''} • Submitted{' '}
                          {new Date(ticket.createdAt).toLocaleDateString()}
                        </Text>
                      </View>

                      <Lucide
                        name={isExpanded ? 'chevron-up' : 'chevron-down'}
                        size={16}
                        color={colors.textMuted}
                      />
                    </TouchableOpacity>

                    {isExpanded && (
                      <View
                        style={[
                          styles.ticketDetailsBox,
                          { borderTopColor: isDark ? colors.neutral[800] : colors.neutral[100] },
                        ]}
                      >
                        <Text style={[styles.detailLabel, { color: colors.textMuted }]}>
                          ISSUE DESCRIPTION
                        </Text>
                        <Text style={[styles.detailBody, { color: colors.text }]}>
                          {ticket.description}
                        </Text>

                        {ticket.resolutionNotes !== undefined &&
                          ticket.resolutionNotes !== null &&
                          ticket.resolutionNotes.trim().length > 0 && (
                            <View
                              style={[
                                styles.resolutionBox,
                                {
                                  backgroundColor: isDark
                                    ? colors.neutral[800]
                                    : colors.semantic.successBg,
                                  borderColor: colors.semantic.successBorder,
                                },
                              ]}
                            >
                              <Text
                                style={[
                                  styles.resolutionLabel,
                                  { color: colors.semantic.successText },
                                ]}
                              >
                                CENTRAL IT RESOLUTION NOTES
                              </Text>
                              <Text
                                style={[
                                  styles.resolutionBody,
                                  { color: isDark ? colors.text : colors.semantic.successText },
                                ]}
                              >
                                {ticket.resolutionNotes}
                              </Text>
                            </View>
                          )}
                      </View>
                    )}
                  </View>
                );
              })}
            </View>
          )}
        </View>

        {/* Technical Desk Info Strip */}
        <View
          style={[
            styles.deskInfoStrip,
            {
              backgroundColor: isDark ? colors.neutral[900] : '#F8FAFC',
              borderColor: colors.border,
            },
          ]}
        >
          <Lucide name="clock" size={14} color={colors.textMuted} />
          <Text style={[styles.deskInfoText, { color: colors.textMuted }]}>
            NTC Central IT Helpdesk • Mon–Fri, 8:00 AM – 5:00 PM PHT • edge-support@ntc.gov.ph
          </Text>
        </View>
      </AnimatedCard>

      <NtcManualModal
        visible={isManualOpen}
        currentRole={reporterRole}
        onClose={() => setIsManualOpen(false)}
        onOpenSupportTicket={() => setIsTicketModalOpen(true)}
      />

      <SubmitSupportTicketModal
        visible={isTicketModalOpen}
        reporterName={reporterName}
        reporterEmail={reporterEmail}
        reporterRole={reporterRole}
        tenantId={tenantId}
        onClose={() => setIsTicketModalOpen(false)}
        onTicketCreated={handleTicketCreated}
      />
    </>
  );
}

const styles = StyleSheet.create({
  card: {
    width: '100%',
    borderRadius: 16,
  },
  cardHeader: {
    marginBottom: 20,
  },
  cardTitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 18,
    fontWeight: TYPOGRAPHY.weights.bold,
    marginBottom: 4,
  },
  cardSubtitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
  },
  supportList: {
    gap: 12,
  },
  supportItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    padding: 16,
    borderRadius: 12,
    borderWidth: 1,
  },
  supportIconCircle: {
    width: 42,
    height: 42,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  supportText: {
    flex: 1,
    gap: 3,
  },
  supportTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  supportTitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 14.5,
    fontWeight: TYPOGRAPHY.weights.bold,
  },
  metaPill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
  },
  metaPillText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 10.5,
    fontWeight: TYPOGRAPHY.weights.bold,
  },
  supportDesc: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12.5,
    lineHeight: 18,
  },
  ticketsSection: {
    marginTop: 22,
    paddingTop: 20,
    borderTopWidth: 1,
    gap: 12,
  },
  ticketsHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 10,
  },
  ticketsSectionTitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 15,
    fontWeight: TYPOGRAPHY.weights.bold,
  },
  ticketsSectionSub: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    marginTop: 2,
  },
  refreshBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
    borderWidth: 1,
  },
  refreshBtnText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    fontWeight: TYPOGRAPHY.weights.semibold,
  },
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 14,
  },
  loadingText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    borderRadius: 8,
    borderWidth: 1,
  },
  errorText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12.5,
    flex: 1,
  },
  emptyTicketsBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 14,
    borderRadius: 10,
    borderWidth: 1,
  },
  emptyTicketsText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12.5,
    lineHeight: 18,
    flex: 1,
  },
  ticketsList: {
    gap: 10,
  },
  ticketCard: {
    borderRadius: RADIUS.card,
    borderWidth: 1,
    overflow: 'hidden',
  },
  ticketRowTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 14,
    gap: 10,
  },
  ticketCodeLine: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  ticketNumberText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    fontWeight: TYPOGRAPHY.weights.bold,
  },
  statusPill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    borderWidth: 1,
  },
  statusPillText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 10.5,
    fontWeight: TYPOGRAPHY.weights.bold,
  },
  priorityTag: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    fontWeight: TYPOGRAPHY.weights.semibold,
  },
  ticketSubjectText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 14,
    fontWeight: TYPOGRAPHY.weights.semibold,
  },
  ticketMetaText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11.5,
  },
  ticketDetailsBox: {
    borderTopWidth: 1,
    padding: 14,
    gap: 8,
  },
  detailLabel: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 10,
    fontWeight: TYPOGRAPHY.weights.bold,
    letterSpacing: 0.6,
  },
  detailBody: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    lineHeight: 19,
  },
  resolutionBox: {
    padding: 10,
    borderRadius: 8,
    borderWidth: 1,
    marginTop: 4,
    gap: 4,
  },
  resolutionLabel: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 10,
    fontWeight: TYPOGRAPHY.weights.bold,
    letterSpacing: 0.6,
  },
  resolutionBody: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12.5,
    lineHeight: 18,
  },
  deskInfoStrip: {
    marginTop: 18,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 8,
    borderWidth: 1,
  },
  deskInfoText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11.5,
    flex: 1,
  },
});
