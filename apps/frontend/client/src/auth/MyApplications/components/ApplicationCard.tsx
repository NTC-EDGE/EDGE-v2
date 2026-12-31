import React from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  Platform,
} from 'react-native';
import { Icon } from '@edge/ui';
import { COLORS, SPACING, TYPOGRAPHY } from '@edge/ui';
import { formatDisplayScalar, formatElementsDisplayValue, isUuidString } from '@edge/api';
import {
  Application,
  ApplicationStatus,
  getStatusLabel,
  getStatusColor,
  getStatusBgColor,
  formatRelativeTime,
  isApplicationPaymentSubmitted,
  isEligibleForRenewal,
  getRenewalDaysRemaining,
} from '../data/applicationsData';
import {
  FIELD_ID_TYPE_OF_CERT,
  FIELD_ID_PERMIT_TYPE,
  FIELD_ID_APP_TYPE,
} from '../../../shared/constants/fieldIds';
import { formatOrDisplayNumber } from '../utils/clientSoaReportGenerator';

interface ApplicationCardProps {
  app: Application;
  onPress: () => void;
  onRenew?: (app: Application) => void;
  renewalWindowDays?: number;
  style?: object;
}

export function ApplicationCard({
  app,
  onPress,
  onRenew,
  renewalWindowDays,
  style,
}: ApplicationCardProps) {
  const isBulk = app.mode === 'BULK';
  const primaryName = isBulk ? app.companyName : app.applicantName;
  const isPaymentSubmitted = isApplicationPaymentSubmitted(app);
  const effectiveStatus: ApplicationStatus = isPaymentSubmitted ? 'PAYMENT_SUBMITTED' : app.status;
  const statusColor = getStatusColor(effectiveStatus);
  const statusBg = getStatusBgColor(effectiveStatus);
  const totalApplicants = isBulk ? app.applicants.length : 1;
  const eligibleForRenewal = isEligibleForRenewal(app, renewalWindowDays);
  const daysRemaining = getRenewalDaysRemaining(app);
  const hasActiveRenewal = Boolean(app.hasActiveRenewal);

  const isCombinedTransaction =
    Boolean(app.includeModification) ||
    Boolean(app.includeDuplicate) ||
    Boolean(app.secondaryServiceVariantId) ||
    Boolean(app.combinationLabel && app.combinationLabel.includes('+'));

  const rawVariantCandidate =
    (isCombinedTransaction && app.combinationLabel ? app.combinationLabel : undefined) ||
    app.serviceVariantName ||
    app.variant ||
    (app.formFieldValues?.find(
      (fv) =>
        fv.fieldId === FIELD_ID_TYPE_OF_CERT ||
        fv.fieldId === FIELD_ID_PERMIT_TYPE ||
        fv.fieldId === FIELD_ID_APP_TYPE ||
        (fv.fieldId !== undefined && fv.fieldId.toLowerCase().includes('variant')) ||
        (fv.fieldLabel !== undefined && (
          fv.fieldLabel.toLowerCase().includes('permit / license type') ||
          fv.fieldLabel.toLowerCase().includes('type of certificate') ||
          fv.fieldLabel.toLowerCase().includes('application variant') ||
          fv.fieldLabel.toLowerCase().includes('application type')
        ))
    )?.value) ||
    (!isBulk && Array.isArray(app.applicants) && app.applicants.length > 0 && app.applicants[0].applicationType && app.applicants[0].applicationType !== 'Individual' ? app.applicants[0].applicationType : undefined) ||
    (app.element !== 'New' ? formatElementsDisplayValue(app.element) ?? '' : '');

  const formattedVariant = formatDisplayScalar(rawVariantCandidate);
  const resolvedVariant =
    formattedVariant.length > 0 && !isUuidString(formattedVariant) ? formattedVariant : '';

  const orNumber = app.officialReceiptNumber || app.op?.officialReceiptNumber || null;
  const isPaid = Boolean(orNumber && orNumber.trim().length > 0);

  const isReadyForPayment =
    !isPaid &&
    !isPaymentSubmitted &&
    (effectiveStatus === 'READY_FOR_PAYMENT' ||
    (typeof app.rawStatus === 'string' && app.rawStatus.toUpperCase().includes('PAYMENT')));

  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.88}
      style={[styles.card, isPaid && { borderLeftColor: '#059669' }, isPaymentSubmitted && { borderLeftColor: '#0284C7' }, style]}
    >
      {/* ── Card Top Header ────────────────────── */}
      <View style={styles.cardTopHeader}>
        <View style={styles.leftBadges}>
          <View
            style={[
              styles.modeBadge,
              isBulk ? styles.bulkBadge : styles.singleBadge,
            ]}
          >
            <View
              style={[
                styles.modeDot,
                { backgroundColor: isBulk ? '#D97706' : '#1D4ED8' },
              ]}
            />
            <Text
              style={[
                styles.modeBadgeText,
                { color: isBulk ? '#D97706' : '#1D4ED8' },
              ]}
            >
              {isBulk ? `BULK (${totalApplicants})` : 'SINGLE'}
            </Text>
          </View>

          {hasActiveRenewal && (
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                backgroundColor: '#EFF6FF',
                borderColor: '#BFDBFE',
                borderWidth: 1,
                borderRadius: 20,
                paddingVertical: 2,
                paddingHorizontal: 8,
                gap: 4,
              }}
            >
              <Icon
                name={app.isAssessmentOnly || app.intent === 'AssessmentOnly' ? 'check-circle' : 'refresh-cw'}
                size={10}
                color="#2563EB"
              />
              <Text
                style={{
                  fontFamily: TYPOGRAPHY.fonts.primary,
                  fontSize: 10,
                  fontWeight: TYPOGRAPHY.weights.semibold,
                  color: '#2563EB',
                }}
              >
                {app.isAssessmentOnly || app.intent === 'AssessmentOnly'
                  ? `OFFICIAL APP FILED #${app.activeRenewalReferenceNumber ?? ''}`
                  : `RENEWAL IN PROGRESS #${app.activeRenewalReferenceNumber ?? ''}`}
              </Text>
            </View>
          )}

          {eligibleForRenewal && (
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                backgroundColor: daysRemaining !== null && daysRemaining <= 0 ? '#FEF2F2' : '#FFFBEB',
                borderColor: daysRemaining !== null && daysRemaining <= 0 ? '#FECACA' : '#FDE68A',
                borderWidth: 1,
                borderRadius: 20,
                paddingVertical: 2,
                paddingHorizontal: 8,
                gap: 4,
              }}
            >
              <Icon
                name={daysRemaining !== null && daysRemaining <= 0 ? 'alert-triangle' : 'clock'}
                size={10}
                color={daysRemaining !== null && daysRemaining <= 0 ? '#DC2626' : '#D97706'}
              />
              <Text
                style={{
                  fontFamily: TYPOGRAPHY.fonts.primary,
                  fontSize: 10,
                  fontWeight: TYPOGRAPHY.weights.semibold,
                  color: daysRemaining !== null && daysRemaining <= 0 ? '#DC2626' : '#D97706',
                }}
              >
                {daysRemaining !== null && daysRemaining === 0
                  ? 'EXPIRES TODAY'
                  : daysRemaining !== null && daysRemaining < 0
                  ? 'EXPIRED'
                  : `EXPIRES IN ${daysRemaining}D`}
              </Text>
            </View>
          )}

          {isPaid && (
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                backgroundColor: '#ECFDF5',
                borderColor: '#A7F3D0',
                borderWidth: 1,
                borderRadius: 20,
                paddingVertical: 2,
                paddingHorizontal: 8,
                gap: 4,
              }}
            >
              <Icon name="check-circle" size={10} color="#059669" />
              <Text
                style={{
                  fontFamily: TYPOGRAPHY.fonts.primary,
                  fontSize: 10,
                  fontWeight: TYPOGRAPHY.weights.semibold,
                  color: '#059669',
                }}
              >
                {formatOrDisplayNumber(orNumber)}
              </Text>
            </View>
          )}

          {app.isAssessmentOnly || app.intent === 'AssessmentOnly' ? (
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                backgroundColor: '#FAF5FF',
                borderColor: '#DDD6FE',
                borderWidth: 1,
                borderRadius: 20,
                paddingVertical: 2,
                paddingHorizontal: 8,
                gap: 4,
              }}
            >
              <Icon name="search" size={10} color="#7C3AED" />
              <Text
                style={{
                  fontFamily: TYPOGRAPHY.fonts.primary,
                  fontSize: 10,
                  fontWeight: TYPOGRAPHY.weights.semibold,
                  color: '#7C3AED',
                }}
              >
                FOR ASSESSMENT ONLY
              </Text>
            </View>
          ) : (
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                backgroundColor: '#EFF6FF',
                borderColor: '#BFDBFE',
                borderWidth: 1,
                borderRadius: 20,
                paddingVertical: 2,
                paddingHorizontal: 8,
                gap: 4,
              }}
            >
              <Icon name="file-text" size={10} color="#1D4ED8" />
              <Text
                style={{
                  fontFamily: TYPOGRAPHY.fonts.primary,
                  fontSize: 10,
                  fontWeight: TYPOGRAPHY.weights.semibold,
                  color: '#1D4ED8',
                }}
              >
                OFFICIAL APPLICATION
              </Text>
            </View>
          )}

          <Text style={styles.refNumber}>#{app.referenceNumber}</Text>
        </View>

        <View style={styles.rightHeaderGroup}>
          <View style={[styles.statusBadge, { backgroundColor: statusBg }]}>
            <View style={[styles.statusDot, { backgroundColor: statusColor }]} />
            <Text style={[styles.statusBadgeText, { color: statusColor }]}>
              {getStatusLabel(effectiveStatus)}
            </Text>
          </View>
        </View>
      </View>

      {/* ── Main Content Body ──────────────────── */}
      <View style={styles.cardBody}>
        {/* Service Category & Service Variant Badges */}
        <View style={styles.serviceMetaRow}>
          {app.serviceCategory ? (
            <View style={styles.categoryBadge}>
              <Icon name="grid" size={11} color="#0369A1" />
              <Text style={styles.categoryBadgeText}>
                {app.serviceCategory.toUpperCase()}
              </Text>
            </View>
          ) : null}

          {resolvedVariant ? (
            <View
              style={[
                styles.variantBadge,
                isCombinedTransaction
                  ? { backgroundColor: '#ECFDF5', borderColor: '#A7F3D0' }
                  : null,
              ]}
            >
              <Icon name="layers" size={11} color={isCombinedTransaction ? '#047857' : '#4338CA'} />
              <Text
                style={[
                  styles.variantBadgeText,
                  isCombinedTransaction ? { color: '#047857' } : null,
                ]}
                numberOfLines={1}
              >
                {resolvedVariant}
              </Text>
            </View>
          ) : null}
        </View>

        <Text style={styles.serviceName} numberOfLines={2}>
          {isBulk && ((typeof app.serviceCategory === 'string' && app.serviceCategory.toLowerCase().includes('exam')) || (typeof app.serviceName === 'string' && (app.serviceName.toLowerCase().includes('exam') || app.serviceName.toLowerCase().includes('admission slip')))) ? 'Bulk Examination Application' : app.serviceName}
        </Text>

        <View style={styles.detailsMetaRow}>
          <View style={styles.metaItem}>
            <Icon name="user" size={14} color="#64748B" />
            <Text style={styles.primaryName} numberOfLines={1}>
              {primaryName}
            </Text>
          </View>

          <View style={styles.metaItem}>
            <Icon name="clock" size={14} color="#64748B" />
            <Text style={styles.metaText}>{formatRelativeTime(app.submittedAt)}</Text>
          </View>
        </View>
      </View>

      {/* ── Card Footer Actions Bar ── */}
      <View style={styles.cardFooter}>
        <View style={styles.footerInfo}>
          <Icon name="map-pin" size={13} color="#64748B" />
          <Text style={styles.footerInfoText} numberOfLines={1}>
            {app.office || 'NTC Central Office'}
          </Text>
        </View>

        {eligibleForRenewal ? (
          <TouchableOpacity
            onPress={(e) => {
              if (onRenew) {
                onRenew(app);
              } else {
                onPress();
              }
            }}
            activeOpacity={0.8}
            style={[
              styles.viewDetailsBtn,
              {
                backgroundColor: '#D97706',
                borderColor: '#B45309',
                flexDirection: 'row',
                alignItems: 'center',
                paddingHorizontal: 12,
                gap: 6,
              },
            ]}
          >
            <Icon name="refresh-cw" size={13} color="#FFFFFF" />
            <Text style={[styles.viewDetailsBtnText, { color: '#FFFFFF', fontWeight: '700' }]}>
              Renew Application
            </Text>
            <Icon name="chevron-right" size={14} color="#FFFFFF" />
          </TouchableOpacity>
        ) : isPaid ? (
          <View style={[styles.viewDetailsBtn, { backgroundColor: '#059669', borderColor: '#047857' }]}>
            <Icon name="check-circle" size={13} color="#FFFFFF" />
            <Text style={[styles.viewDetailsBtnText, { marginLeft: 4, marginRight: 2 }]}>View Receipt</Text>
            <Icon name="chevron-right" size={14} color="#FFFFFF" />
          </View>
        ) : isReadyForPayment ? (
          <View style={styles.payNowBtn}>
            <Icon name="credit-card" size={13} color="#FFFFFF" />
            <Text style={styles.payNowBtnText}>Proceed to Payment</Text>
            <Icon name="chevron-right" size={14} color="#FFFFFF" />
          </View>
        ) : isPaymentSubmitted ? (
          <View style={[styles.viewDetailsBtn, { backgroundColor: '#F0F9FF', borderColor: '#BAE6FD' }]}>
            <Icon name="clock" size={13} color="#0284C7" />
            <Text style={[styles.viewDetailsBtnText, { color: '#0284C7', marginLeft: 4, marginRight: 2 }]}>Awaiting Verification</Text>
            <Icon name="chevron-right" size={14} color="#0284C7" />
          </View>
        ) : effectiveStatus === 'DECLINED' ? (
          <View style={[styles.viewDetailsBtn, { backgroundColor: '#DC2626', borderColor: '#B91C1C' }]}>
            <Icon name="edit-3" size={13} color="#FFFFFF" />
            <Text style={[styles.viewDetailsBtnText, { marginLeft: 4, marginRight: 2 }]}>Edit Application</Text>
            <Icon name="chevron-right" size={14} color="#FFFFFF" />
          </View>
        ) : (
          <View style={styles.viewDetailsBtn}>
            <Text style={styles.viewDetailsBtnText}>View Details</Text>
            <Icon name="chevron-right" size={14} color="#FFFFFF" />
          </View>
        )}
      </View>
    </TouchableOpacity>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Styles
// ─────────────────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  card: {
    backgroundColor: COLORS.neutral.white,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderLeftWidth: 6,
    borderLeftColor: '#1D4ED8',
    overflow: 'hidden',
    display: 'flex',
    flexDirection: 'column',
    justifyContent: 'space-between',
    minHeight: 190,
    marginBottom: 16,
    ...Platform.select({
      web: {
        boxShadow: '0 8px 16px -2px rgba(15, 23, 42, 0.06), 0 2px 4px -1px rgba(15, 23, 42, 0.04)',
        cursor: 'pointer',
      },
    }),
  },

  cardTopHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING[16],
    paddingVertical: 12,
    backgroundColor: '#F8FAFC',
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
    flexWrap: 'wrap',
    gap: 8,
  },

  leftBadges: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flexWrap: 'wrap',
    flex: 1,
    flexShrink: 1,
    minWidth: 0,
  },

  rightHeaderGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },

  modeBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 6,
  },
  singleBadge: {
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
  },
  bulkBadge: {
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
  },
  modeDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    marginRight: 6,
  },
  modeBadgeText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    fontWeight: TYPOGRAPHY.weights.bold,
  },

  refNumber: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: '#334155',
  },

  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 12,
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    marginRight: 6,
  },
  statusBadgeText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    fontWeight: TYPOGRAPHY.weights.bold,
  },

  cardBody: {
    padding: SPACING[16],
    flex: 1,
    justifyContent: 'center',
  },

  serviceMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 8,
    flexWrap: 'wrap',
  },
  categoryBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    backgroundColor: '#F0F9FF',
    borderWidth: 1,
    borderColor: '#BAE6FD',
  },
  categoryBadgeText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 10.5,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: '#0369A1',
    letterSpacing: 0.5,
  },
  variantBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    backgroundColor: '#EEF2FF',
    borderWidth: 1,
    borderColor: '#C7D2FE',
    maxWidth: '100%',
    flexShrink: 1,
  },
  variantBadgeText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    fontWeight: TYPOGRAPHY.weights.semibold,
    color: '#4338CA',
    flexShrink: 1,
  },

  serviceName: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 17,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: '#0F172A',
    marginBottom: 14,
    lineHeight: 24,
  },

  detailsMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    flexWrap: 'wrap',
  },

  metaItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  primaryName: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    fontWeight: TYPOGRAPHY.weights.semibold,
    color: '#334155',
    maxWidth: 200,
  },
  metaText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    color: '#64748B',
  },

  cardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING[16],
    paddingVertical: 12,
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
    flexWrap: 'wrap',
    gap: 8,
  },

  footerInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
    minWidth: 120,
  },
  footerInfoText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    color: '#64748B',
    fontWeight: TYPOGRAPHY.weights.medium,
  },

  viewDetailsBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 8,
    backgroundColor: COLORS.brand[700],
    gap: 6,
  },
  viewDetailsBtnText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    fontWeight: TYPOGRAPHY.weights.semibold,
    color: '#FFFFFF',
  },
  payNowBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 8,
    backgroundColor: '#16A34A',
    gap: 6,
  },
  payNowBtnText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: '#FFFFFF',
  },
});
