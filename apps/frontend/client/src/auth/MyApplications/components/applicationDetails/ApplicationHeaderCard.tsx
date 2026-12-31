import React, { useState } from 'react';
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
  onApplyModification?: () => void;
  isApplyingModification?: boolean;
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
  onApplyModification,
  isApplyingModification = false,
}: ApplicationHeaderCardProps) {
  const [showCombinationInfo, setShowCombinationInfo] = useState(false);
  const isPaymentSubmitted = isApplicationPaymentSubmitted(app);
  const isAssessmentOnly = Boolean(app.isAssessmentOnly || app.intent === 'AssessmentOnly');
  const effectiveStatus = isPaymentSubmitted ? 'PAYMENT_SUBMITTED' : app.status;
  const effectiveStatusBg = isPaymentSubmitted ? getStatusBgColor('PAYMENT_SUBMITTED') : statusBg;
  const effectiveStatusColor = isPaymentSubmitted ? getStatusColor('PAYMENT_SUBMITTED') : statusColor;
  const isCombinedTransaction =
    Boolean(app.includeModification) ||
    Boolean(app.includeDuplicate) ||
    Boolean(app.secondaryServiceVariantId) ||
    Boolean(app.combinationLabel && app.combinationLabel.includes('+'));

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

        {app.combinationLabel && isCombinedTransaction ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1, maxWidth: '100%', flexWrap: 'wrap' }}>
            <View style={[styles.headerVariantBadge, { backgroundColor: '#ECFDF5', borderColor: '#A7F3D0', flexShrink: 1, maxWidth: '100%' }]}>
              <Icon name="layers" size={11} color="#047857" />
              <Text style={[styles.headerVariantBadgeText, { color: '#047857', flexShrink: 1 }]}>
                {app.combinationLabel.toUpperCase()}
              </Text>
            </View>
            <TouchableOpacity
              activeOpacity={0.75}
              onPress={() => setShowCombinationInfo((prev) => !prev)}
              accessibilityRole="button"
              accessibilityLabel="Toggle combination filing guidelines"
              style={{
                width: 24,
                height: 24,
                borderRadius: 12,
                backgroundColor: showCombinationInfo ? '#DBEAFE' : '#F1F5F9',
                borderWidth: 1,
                borderColor: showCombinationInfo ? '#93C5FD' : '#CBD5E1',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Icon name="info" size={12} color={showCombinationInfo ? '#1D4ED8' : '#475569'} />
            </TouchableOpacity>
          </View>
        ) : resolvedServiceVariant ? (
          <View style={[styles.headerVariantBadge, { flexShrink: 1, maxWidth: '100%' }]}>
            <Icon name="layers" size={11} color="#4338CA" />
            <Text style={[styles.headerVariantBadgeText, { flexShrink: 1 }]}>
              {resolvedServiceVariant}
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

      {isCombinedTransaction && showCombinationInfo && (
        <View
          style={{
            marginTop: 8,
            marginBottom: 4,
            backgroundColor: '#F8FAFC',
            borderWidth: 1,
            borderColor: '#CBD5E1',
            borderRadius: 8,
            padding: 10,
            gap: 4,
          }}
        >
          <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 12, fontWeight: '700', color: '#0F2C59' }}>
            Combined Application Regulations (NTC Citizen&apos;s Charter &amp; RA 11032)
          </Text>
          <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 11.5, color: '#475569', lineHeight: 16 }}>
            Processed as one unified filing with a single Statement of Account and a single ₱30.00 Documentary Stamp Tax (DST).
            {app.includeDuplicate
              ? ' Includes Duplicate Replacement (Notarized Affidavit of Loss substitutes for surrendering the original credential).'
              : ''}
          </Text>
          {app.artaProcessingTier ? (
            <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 11.5, fontWeight: '600', color: '#1D4ED8' }}>
              ARTA Processing Classification: {app.artaProcessingTier}
            </Text>
          ) : null}
        </View>
      )}

      <View
        style={{
          flexDirection: isDesktop ? 'row' : 'column',
          alignItems: isDesktop ? 'center' : 'flex-start',
          justifyContent: 'space-between',
          gap: 12,
          marginTop: 4,
        }}
      >
        <View style={{ flex: 1, minWidth: 0 }}>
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

        {!isBulk && app.canApplyForModification && onApplyModification ? (
          <TouchableOpacity
            onPress={onApplyModification}
            disabled={isApplyingModification}
            activeOpacity={0.8}
            style={{
              backgroundColor: isApplyingModification ? '#93C5FD' : '#1D4ED8',
              paddingHorizontal: 16,
              paddingVertical: 10,
              borderRadius: 10,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
              alignSelf: isDesktop ? 'center' : 'flex-start',
            }}
          >
            <Icon name="edit-3" size={15} color="#FFFFFF" />
            <Text
              style={{
                fontFamily: TYPOGRAPHY.fonts.primary,
                fontSize: 13,
                fontWeight: TYPOGRAPHY.weights.bold,
                color: '#FFFFFF',
              }}
            >
              {isApplyingModification ? 'Preparing...' : 'Apply for Modification'}
            </Text>
          </TouchableOpacity>
        ) : null}
      </View>
    </View>
  );
}
