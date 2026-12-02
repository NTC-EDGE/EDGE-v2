import React from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import { Icon, TYPOGRAPHY } from '@edge/ui';
import { Application, formatRelativeTime, isApplicationPaymentSubmitted, getStatusBgColor, getStatusColor } from '../../data/applicationsData';
import { safeGetStatusLabel } from './applicationDetailsTypes';
import { getStatusLabel } from '../../data/applicationsData';
import { styles } from './applicationDetailsStyles';

interface ApplicationHeaderCardProps {
  app: Application;
  isBulk: boolean;
  isDesktop: boolean;
  appApplicantsCount: number;
  statusBg: string;
  statusColor: string;
  resolvedServiceVariant?: string | null;
  applicationType?: string | null;
  elements?: string | null;
  primaryName: string;
  docsCount: number;
}

export function ApplicationHeaderCard({
  app,
  isBulk,
  isDesktop,
  appApplicantsCount,
  statusBg,
  statusColor,
  resolvedServiceVariant,
  applicationType,
  elements,
  primaryName,
  docsCount,
}: ApplicationHeaderCardProps) {
  const isPaymentSubmitted = isApplicationPaymentSubmitted(app);
  const isAssessmentOnly = Boolean(app.isAssessmentOnly || app.intent === 'AssessmentOnly');
  const effectiveStatus = isPaymentSubmitted ? 'PAYMENT_SUBMITTED' : app.status;
  const effectiveStatusBg = isPaymentSubmitted ? getStatusBgColor('PAYMENT_SUBMITTED') : statusBg;
  const effectiveStatusColor = isPaymentSubmitted ? getStatusColor('PAYMENT_SUBMITTED') : statusColor;

  return (
    <View style={styles.headerCard}>
      <View style={styles.badgeRow}>
        <View style={[styles.modeBadge, isBulk ? styles.bulkBadge : styles.singleBadge]}>
          <View style={[styles.modeDot, { backgroundColor: isBulk ? '#D97706' : '#1D4ED8' }]} />
          <Text style={[styles.modeBadgeText, { color: isBulk ? '#D97706' : '#1D4ED8' }]}>
            {isBulk ? `BULK APPLICATION (${appApplicantsCount})` : 'SINGLE APPLICATION'}
          </Text>
        </View>

        {isAssessmentOnly ? (
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              backgroundColor: '#FAF5FF',
              borderColor: '#DDD6FE',
              borderWidth: 1,
              borderRadius: 6,
              paddingHorizontal: 8,
              paddingVertical: 3,
              gap: 5,
            }}
          >
            <Icon name="search" size={12} color="#7C3AED" />
            <Text
              style={{
                fontFamily: TYPOGRAPHY.fonts.primary,
                fontSize: 11,
                fontWeight: TYPOGRAPHY.weights.bold,
                color: '#7C3AED',
                letterSpacing: 0.5,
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
              borderRadius: 6,
              paddingHorizontal: 8,
              paddingVertical: 3,
              gap: 5,
            }}
          >
            <Icon name="file-text" size={12} color="#1D4ED8" />
            <Text
              style={{
                fontFamily: TYPOGRAPHY.fonts.primary,
                fontSize: 11,
                fontWeight: TYPOGRAPHY.weights.bold,
                color: '#1D4ED8',
                letterSpacing: 0.5,
              }}
            >
              OFFICIAL APPLICATION
            </Text>
          </View>
        )}

        <View style={[styles.statusBadge, { backgroundColor: effectiveStatusBg }]}>
          <View style={[styles.statusDot, { backgroundColor: effectiveStatusColor }]} />
          <Text style={[styles.statusBadgeText, { color: effectiveStatusColor }]}>
            {safeGetStatusLabel(effectiveStatus, getStatusLabel)}
          </Text>
        </View>
      </View>

      <Text style={styles.appRefId}>
        {isBulk ? `Bulk Application #${app.referenceNumber}` : `#${app.referenceNumber}`}
      </Text>

      {/* Service Category & Service Variant Badges */}
      <View style={styles.headerBadgeRow}>
        {app.serviceCategory ? (
          <View style={styles.headerCategoryBadge}>
            <Icon name="grid" size={11} color="#0369A1" />
            <Text style={styles.headerCategoryBadgeText}>
              {app.serviceCategory.toUpperCase()}
            </Text>
          </View>
        ) : null}

        {app.combinationLabel && (app.includeDuplicate || Boolean(app.secondaryServiceVariantId) || app.combinationLabel.includes('+')) ? (
          <View style={[styles.headerVariantBadge, { backgroundColor: '#ECFDF5', borderColor: '#A7F3D0' }]}>
            <Icon name="layers" size={11} color="#047857" />
            <Text style={[styles.headerVariantBadgeText, { color: '#047857' }]}>
              {app.combinationLabel.toUpperCase()}
            </Text>
          </View>
        ) : resolvedServiceVariant ? (
          <View style={styles.headerVariantBadge}>
            <Icon name="layers" size={11} color="#4338CA" />
            <Text style={styles.headerVariantBadgeText}>
              {resolvedServiceVariant}
            </Text>
          </View>
        ) : null}

        {app.artaProcessingTier && (app.includeDuplicate || Boolean(app.secondaryServiceVariantId) || Boolean(app.combinationLabel && app.combinationLabel.includes('+'))) ? (
          <View style={[styles.headerVariantBadge, { backgroundColor: '#EFF6FF', borderColor: '#BFDBFE' }]}>
            <Icon name="clock" size={11} color="#1D4ED8" />
            <Text style={[styles.headerVariantBadgeText, { color: '#1D4ED8' }]}>
              ARTA: {app.artaProcessingTier}
            </Text>
          </View>
        ) : null}

        {applicationType &&
        (!resolvedServiceVariant ||
          !resolvedServiceVariant.toLowerCase().replace(/\s+/g, '').includes(applicationType.toLowerCase().replace(/\s+/g, ''))) ? (
          <View style={[styles.headerVariantBadge, { backgroundColor: '#F0FDF4', borderColor: '#BBF7D0' }]}>
            <Icon name="file-text" size={11} color="#16A34A" />
            <Text style={[styles.headerVariantBadgeText, { color: '#16A34A' }]}>
              {applicationType}
            </Text>
          </View>
        ) : null}

        {elements ? (
          <View style={[styles.headerVariantBadge, { backgroundColor: '#FEF3C7', borderColor: '#FDE68A' }]}>
            <Icon name="check-circle" size={11} color="#B45309" />
            <Text style={[styles.headerVariantBadgeText, { color: '#B45309' }]}>
              Elements: {elements}
            </Text>
          </View>
        ) : null}

        {docsCount > 0 ? (
          <View style={[styles.headerCategoryBadge, { backgroundColor: '#F0FDF4', borderColor: '#BBF7D0' }]}>
            <Icon name="paperclip" size={11} color="#16A34A" />
            <Text style={[styles.headerCategoryBadgeText, { color: '#16A34A' }]}>
              {docsCount} ATTACHED DOCUMENT{docsCount === 1 ? '' : 'S'}
            </Text>
          </View>
        ) : null}
      </View>

      <Text style={[styles.appTitle, { fontSize: isDesktop ? 24 : 20 }]}>{app.serviceName}</Text>
      {isBulk ? (
        <View style={styles.submittedAtRow}>
          <Icon name="calendar" size={14} color="#64748B" />
          <Text style={[styles.appSubtitleCompany, { marginTop: 0, marginBottom: 0 }]}>
            {primaryName} [BULK] Submitted {formatRelativeTime(app.submittedAt)}
          </Text>
        </View>
      ) : (
        <View style={styles.submittedAtRow}>
          <Icon name="calendar" size={14} color="#64748B" />
          <Text style={[styles.appSubtitleCompany, { marginTop: 0, marginBottom: 0 }]}>
            Submitted {formatRelativeTime(app.submittedAt)}
          </Text>
        </View>
      )}
    </View>
  );
}
