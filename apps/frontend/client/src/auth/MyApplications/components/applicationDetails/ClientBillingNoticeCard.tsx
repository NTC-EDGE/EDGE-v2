import React, { useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Platform, useWindowDimensions } from 'react-native';
import { Icon, SPACING, TYPOGRAPHY } from '@edge/ui';
import { Application } from '../../data/applicationsData';
import {
  formatCurrency,
  formatOrDisplayNumber,
} from '../../utils/clientSoaReportGenerator';
import { ClientReportTab } from './clientSoaOpPreview/clientSoaOpPreviewTypes';
import { getPreviewApplicationMetadata } from './clientSoaOpPreview/clientSoaOpPreviewHelpers';

interface CompiledDocPill {
  tab: ClientReportTab;
  label: string;
  badge: string;
  iconName: 'file-text' | 'credit-card' | 'check-circle' | 'award';
  accentColor: string;
  bgColor: string;
  borderColor: string;
}

interface ClientBillingNoticeCardProps {
  app: Application;
  isDesktop: boolean;
  onProceedToPayment: () => void;
  onViewReports?: (initialTab?: ClientReportTab) => void;
  onViewSoa?: () => void;
  onViewOp?: () => void;
  onViewOr?: () => void;
  onConvertToReal?: () => void;
  onRequestReassessment?: () => void;
  onOpenOfficialApplication?: (appId: string) => void;
  isFeedbackPending?: boolean;
  isFeedbackOptionalAvailable?: boolean;
  hasSkippedOptionalFeedback?: boolean;
  hasSubmittedFeedback?: boolean;
  feedbackRating?: number | null;
  onOpenFeedbackModal?: () => void;
  onSkipOptionalFeedback?: () => void;
}

export function ClientBillingNoticeCard({
  app,
  isDesktop,
  onProceedToPayment,
  onViewReports,
  onViewSoa,
  onViewOp,
  onViewOr,
  onConvertToReal,
  onRequestReassessment,
  onOpenOfficialApplication,
  isFeedbackPending = false,
  isFeedbackOptionalAvailable = false,
  hasSkippedOptionalFeedback = false,
  hasSubmittedFeedback = false,
  feedbackRating = null,
  onOpenFeedbackModal,
  onSkipOptionalFeedback,
}: ClientBillingNoticeCardProps) {
  const { width } = useWindowDimensions();
  const isMobile = width < 640;
  const [showFeeDetails, setShowFeeDetails] = useState(true);

  const meta = getPreviewApplicationMetadata(app);
  const {
    orNum: orNumber,
    isPaid: hasOr,
    orList,
    isAssessmentOnly,
    isPaymentSubmitted,
    isUnderAccountantReview,
    hasBillingSection,
    hasForm,
    hasSoa,
    hasOp,
    hasIssuedDoc,
    canonicalFormNumber,
    issuedDocLabel,
    issuedDocBadge,
    lineItems,
    totalAmount,
    refNum,
    soaNum: soaNumber,
    opNum,
    defaultReportTab,
  } = meta;

  if (!hasBillingSection && !hasForm && !hasIssuedDoc) {
    return null;
  }

  const handleOpenReports = (tab?: ClientReportTab) => {
    const selectedTab = tab || defaultReportTab;
    if (onViewReports) {
      onViewReports(selectedTab);
    } else if (selectedTab === 'or' && onViewOr) {
      onViewOr();
    } else if (selectedTab === 'op' && onViewOp) {
      onViewOp();
    } else if (onViewSoa) {
      onViewSoa();
    }
  };

  const compiledDocs: CompiledDocPill[] = [];
  if (hasForm) {
    compiledDocs.push({
      tab: 'form',
      label: 'Application Form',
      badge: canonicalFormNumber,
      iconName: 'file-text',
      accentColor: '#1D4ED8',
      bgColor: '#EFF6FF',
      borderColor: '#BFDBFE',
    });
  }
  if (hasSoa) {
    compiledDocs.push({
      tab: 'soa',
      label: 'SOA',
      badge: soaNumber,
      iconName: 'file-text',
      accentColor: '#0369A1',
      bgColor: '#F0F9FF',
      borderColor: '#BAE6FD',
    });
  }
  if (hasOp) {
    compiledDocs.push({
      tab: 'op',
      label: 'OP',
      badge: opNum,
      iconName: 'credit-card',
      accentColor: '#047857',
      bgColor: '#ECFDF5',
      borderColor: '#A7F3D0',
    });
  }
  if (hasOr) {
    compiledDocs.push({
      tab: 'or',
      label: 'OR',
      badge:
        orList.length > 1
          ? `${orList.length} Receipts`
          : formatOrDisplayNumber(orList[0] || orNumber),
      iconName: 'check-circle',
      accentColor: '#059669',
      bgColor: '#ECFDF5',
      borderColor: '#6EE7B7',
    });
  }
  if (hasIssuedDoc) {
    compiledDocs.push({
      tab: 'issued',
      label: issuedDocLabel,
      badge: isFeedbackPending ? 'Feedback Required' : issuedDocBadge,
      iconName: 'award',
      accentColor: isFeedbackPending ? '#B45309' : '#6D28D9',
      bgColor: isFeedbackPending ? '#FFFBEB' : '#F5F3FF',
      borderColor: isFeedbackPending ? '#FDE68A' : '#DDD6FE',
    });
  }

  const renderFeedbackNoticeBanner = () => {
    if (!hasOr && !hasIssuedDoc && !isFeedbackPending && !isFeedbackOptionalAvailable && !hasSubmittedFeedback) return null;

    if (hasSubmittedFeedback) {
      return (
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 8,
            backgroundColor: '#ECFDF5',
            borderWidth: 1,
            borderColor: '#A7F3D0',
            borderRadius: 10,
            paddingHorizontal: 12,
            paddingVertical: 10,
            marginBottom: 12,
          }}
        >
          <Icon name="check-circle" size={16} color="#059669" />
          <Text
            style={{
              flex: 1,
              fontFamily: TYPOGRAPHY.fonts.primary,
              fontSize: 12.5,
              fontWeight: '600',
              color: '#065F46',
            }}
          >
            Feedback completed
            {typeof feedbackRating === 'number' ? ` (${feedbackRating}/5)` : ''}.
            {hasIssuedDoc ? ' Document unlocked.' : ' Document will unlock once released.'}
          </Text>
        </View>
      );
    }

    if (isFeedbackPending && onOpenFeedbackModal !== undefined) {
      return (
        <View
          style={{
            flexDirection: isDesktop ? 'row' : 'column',
            alignItems: isDesktop ? 'center' : 'flex-start',
            justifyContent: 'space-between',
            gap: 12,
            backgroundColor: '#FFFBEB',
            borderWidth: 1,
            borderColor: '#FCD34D',
            borderLeftWidth: 4,
            borderLeftColor: '#D97706',
            borderRadius: 10,
            padding: 14,
            marginBottom: 12,
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10, flex: 1 }}>
            <View
              style={{
                width: 34,
                height: 34,
                borderRadius: 8,
                backgroundColor: '#FEF3C7',
                alignItems: 'center',
                justifyContent: 'center',
                marginTop: 2,
              }}
            >
              <Icon name="clipboard" size={17} color="#B45309" />
            </View>
            <View style={{ flex: 1, gap: 3 }}>
              <Text
                style={{
                  fontFamily: TYPOGRAPHY.fonts.primary,
                  fontSize: 13.5,
                  fontWeight: '700',
                  color: '#92400E',
                }}
              >
                {hasIssuedDoc
                  ? 'Complete feedback to unlock your document'
                  : 'Payment verified — complete feedback'}
              </Text>
              <Text
                style={{
                  fontFamily: TYPOGRAPHY.fonts.primary,
                  fontSize: 12,
                  lineHeight: 17,
                  color: '#78350F',
                }}
              >
                {hasIssuedDoc
                  ? 'Submit the short feedback form to view and download your issued document.'
                  : 'Submit the short feedback form so your document unlocks once released.'}
              </Text>
            </View>
          </View>

          <TouchableOpacity
            onPress={onOpenFeedbackModal}
            activeOpacity={0.85}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 6,
              backgroundColor: '#0F2C59',
              paddingHorizontal: 14,
              paddingVertical: 10,
              borderRadius: 8,
              alignSelf: isDesktop ? 'center' : 'stretch',
              justifyContent: 'center',
            }}
          >
            <Icon name="edit-3" size={14} color="#FFFFFF" />
            <Text
              style={{
                fontFamily: TYPOGRAPHY.fonts.primary,
                fontSize: 12.5,
                fontWeight: '700',
                color: '#FFFFFF',
              }}
            >
              Complete NTC Feedback
            </Text>
          </TouchableOpacity>
        </View>
      );
    }

    if (isFeedbackOptionalAvailable && onOpenFeedbackModal !== undefined) {
      if (hasSkippedOptionalFeedback) {
        return (
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              backgroundColor: '#F8FAFC',
              borderWidth: 1,
              borderColor: '#E2E8F0',
              borderRadius: 10,
              paddingHorizontal: 12,
              paddingVertical: 9,
              marginBottom: 12,
            }}
          >
            <Text
              style={{
                flex: 1,
                fontFamily: TYPOGRAPHY.fonts.primary,
                fontSize: 12,
                color: '#475569',
              }}
            >
              CSM feedback skipped (optional).
            </Text>
            <TouchableOpacity onPress={onOpenFeedbackModal} activeOpacity={0.8}>
              <Text
                style={{
                  fontFamily: TYPOGRAPHY.fonts.primary,
                  fontSize: 12,
                  fontWeight: '700',
                  color: '#1D4ED8',
                }}
              >
                Give Feedback
              </Text>
            </TouchableOpacity>
          </View>
        );
      }

      return (
        <View
          style={{
            flexDirection: isDesktop ? 'row' : 'column',
            alignItems: isDesktop ? 'center' : 'flex-start',
            justifyContent: 'space-between',
            gap: 12,
            backgroundColor: '#EFF6FF',
            borderWidth: 1,
            borderColor: '#BFDBFE',
            borderLeftWidth: 4,
            borderLeftColor: '#2563EB',
            borderRadius: 10,
            padding: 14,
            marginBottom: 12,
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10, flex: 1 }}>
            <View
              style={{
                width: 34,
                height: 34,
                borderRadius: 8,
                backgroundColor: '#DBEAFE',
                alignItems: 'center',
                justifyContent: 'center',
                marginTop: 2,
              }}
            >
              <Icon name="clipboard" size={17} color="#1D4ED8" />
            </View>
            <View style={{ flex: 1, gap: 3 }}>
              <Text
                style={{
                  fontFamily: TYPOGRAPHY.fonts.primary,
                  fontSize: 13.5,
                  fontWeight: '700',
                  color: '#1E3A8A',
                }}
              >
                Share feedback (Optional)
              </Text>
              <Text
                style={{
                  fontFamily: TYPOGRAPHY.fonts.primary,
                  fontSize: 12,
                  lineHeight: 17,
                  color: '#1E40AF',
                }}
              >
                Rate your NTC service experience, or skip to continue.
              </Text>
            </View>
          </View>

          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 8,
              alignSelf: isDesktop ? 'center' : 'stretch',
            }}
          >
            {onSkipOptionalFeedback !== undefined && (
              <TouchableOpacity
                onPress={onSkipOptionalFeedback}
                activeOpacity={0.8}
                style={{
                  paddingHorizontal: 14,
                  paddingVertical: 10,
                  borderRadius: 8,
                  borderWidth: 1,
                  borderColor: '#CBD5E1',
                  backgroundColor: '#FFFFFF',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flex: isDesktop ? 0 : 1,
                }}
              >
                <Text
                  style={{
                    fontFamily: TYPOGRAPHY.fonts.primary,
                    fontSize: 12.5,
                    fontWeight: '600',
                    color: '#475569',
                  }}
                >
                  Skip
                </Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity
              onPress={onOpenFeedbackModal}
              activeOpacity={0.85}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 6,
                backgroundColor: '#0F2C59',
                paddingHorizontal: 14,
                paddingVertical: 10,
                borderRadius: 8,
                justifyContent: 'center',
                flex: isDesktop ? 0 : 1,
              }}
            >
              <Icon name="edit-3" size={14} color="#FFFFFF" />
              <Text
                style={{
                  fontFamily: TYPOGRAPHY.fonts.primary,
                  fontSize: 12.5,
                  fontWeight: '700',
                  color: '#FFFFFF',
                }}
              >
                Give Feedback
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      );
    }

    return null;
  };

  // Compact Official Printable Documents card before SOA/billing is generated (or for zero-fee applications)
  if (!hasBillingSection) {
    return (
      <View style={styles.compactDocsCard}>
        <View
          style={[
            styles.compactDocsHeader,
            {
              flexDirection: isDesktop ? 'row' : 'column',
              alignItems: isDesktop ? 'center' : 'flex-start',
            },
          ]}
        >
          <View style={styles.headerTitleRow}>
            <View style={[styles.iconCircle, { backgroundColor: '#EFF6FF' }]}>
              <Icon name="file-text" size={20} color="#1D4ED8" />
            </View>
            <View style={styles.headerTexts}>
              <Text style={styles.headerTitle}>Official Printable Documents & Reports</Text>
              <Text style={styles.headerSubtitle}>
                All generated application forms, billing statements, receipts, and issued permits are compiled here.
              </Text>
            </View>
          </View>

          <TouchableOpacity
            style={styles.compactOpenViewerBtn}
            onPress={() => handleOpenReports(defaultReportTab)}
            activeOpacity={0.8}
          >
            <Icon name="printer" size={14} color="#FFFFFF" />
            <Text style={styles.compactOpenViewerBtnText}>Open Document Viewer</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.compiledPillsRow}>
          {compiledDocs.map((item) => (
            <TouchableOpacity
              key={item.tab}
              style={[
                styles.compiledDocPill,
                { backgroundColor: item.bgColor, borderColor: item.borderColor },
              ]}
              onPress={() => handleOpenReports(item.tab)}
              activeOpacity={0.78}
            >
              <Icon name={item.iconName} size={14} color={item.accentColor} />
              <Text style={[styles.compiledDocPillLabel, { color: item.accentColor }]}>
                {item.label}
              </Text>
              <View style={styles.compiledDocPillBadge}>
                <Text style={[styles.compiledDocPillBadgeText, { color: item.accentColor }]} numberOfLines={1}>
                  {item.badge}
                </Text>
              </View>
            </TouchableOpacity>
          ))}
        </View>
        {isUnderAccountantReview && (
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 8,
              backgroundColor: '#EFF6FF',
              borderColor: '#BFDBFE',
              borderWidth: 1,
              borderRadius: 8,
              paddingVertical: 10,
              paddingHorizontal: 14,
              marginTop: 10,
            }}
          >
            <Icon name="clock" size={16} color="#1D4ED8" />
            <Text
              style={{
                fontFamily: TYPOGRAPHY.fonts.primary,
                fontSize: 12,
                color: '#1E40AF',
                flex: 1,
                lineHeight: 17,
              }}
            >
              Under Accountant Review — Your application evaluation is complete. Your Statement of Account (SOA) and Order of Payment (OP) will become available here once approved by the Regional Accountant.
            </Text>
          </View>
        )}
        {renderFeedbackNoticeBanner()}
      </View>
    );
  }

  const dueDateFormatted = app.dueDate
    ? new Date(app.dueDate).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
    : '30 days from issuance';

  return (
    <View
      style={[
        styles.cardContainer,
        isMobile && { padding: 14 },
        isAssessmentOnly && {
          borderColor: '#DDD6FE',
          borderLeftColor: '#7C3AED',
        },
      ]}
    >
      <View style={styles.cardHeader}>
        <View style={styles.headerTitleRow}>
          <View
            style={[
              styles.iconCircle,
              isAssessmentOnly
                ? { backgroundColor: '#F3E8FF' }
                : hasOr
                ? { backgroundColor: '#ECFDF5' }
                : { backgroundColor: '#E0F2FE' },
            ]}
          >
            <Icon
              name={isAssessmentOnly ? 'search' : hasOr ? 'check-circle' : 'credit-card'}
              size={20}
              color={isAssessmentOnly ? '#7C3AED' : hasOr ? '#059669' : '#0284C7'}
            />
          </View>
          <View style={styles.headerTexts}>
            <Text style={styles.headerTitle}>
              {isAssessmentOnly
                ? 'Pre-Assessment & Statement of Account (SOA)'
                : hasOr
                ? 'Billing Assessment & Payment Status'
                : isUnderAccountantReview
                ? 'Official Billing Assessment (Under Accountant Review)'
                : 'Order of Payment & Billing Assessment'}
            </Text>
            <Text style={styles.headerSubtitle}>
              {isAssessmentOnly
                ? 'Pre-assessment completed. Evaluator has approved and released your official Statement of Account.'
                : hasOr
                ? 'Payment has been verified and settled by the Cashier.'
                : isPaymentSubmitted
                ? 'Payment details submitted — pending Cashier verification'
                : isUnderAccountantReview
                ? 'Evaluator has approved the assessment. Statement of Account is currently being reviewed by the Accountant for Order of Payment generation.'
                : 'Statement of Account and Order of Payment have been issued for settlement'}
            </Text>
          </View>
        </View>

        <View
          style={[
            styles.statusPill,
            isAssessmentOnly
              ? { backgroundColor: '#FAF5FF' }
              : hasOr
              ? { backgroundColor: '#ECFDF5' }
              : isPaymentSubmitted
              ? styles.statusPillSubmitted
              : isUnderAccountantReview
              ? { backgroundColor: '#EFF6FF' }
              : styles.statusPillActionRequired,
          ]}
        >
          <View
            style={[
              styles.statusDot,
              {
                backgroundColor: isAssessmentOnly
                  ? '#7C3AED'
                  : hasOr
                  ? '#059669'
                  : isPaymentSubmitted
                  ? '#0284C7'
                  : isUnderAccountantReview
                  ? '#1D4ED8'
                  : '#D97706',
              },
            ]}
          />
          <Text
            style={[
              styles.statusPillText,
              {
                color: isAssessmentOnly
                  ? '#7C3AED'
                  : hasOr
                  ? '#059669'
                  : isPaymentSubmitted
                  ? '#0284C7'
                  : isUnderAccountantReview
                  ? '#1D4ED8'
                  : '#B45309',
              },
            ]}
          >
            {isAssessmentOnly
              ? 'Assessment Complete'
              : hasOr
              ? 'Payment Settled'
              : isPaymentSubmitted
              ? 'Verification in Progress'
              : isUnderAccountantReview
              ? 'Under Accountant Review'
              : 'For Payment'}
          </Text>
        </View>
      </View>

      <View style={styles.divider} />

      {/* Primary Figures Grid */}
      <View style={[styles.bodyGrid, { flexDirection: isDesktop ? 'row' : 'column' }]}>
        <View style={styles.infoCol}>
          <Text style={styles.fieldLabel}>Statement of Account No.</Text>
          <Text style={styles.fieldValuePrimary}>{soaNumber}</Text>
        </View>

        <View style={styles.infoCol}>
          <Text style={styles.fieldLabel}>{hasOr ? 'Total Amount Paid' : 'Total Assessment Due'}</Text>
          <Text style={[styles.totalDueHighlight, hasOr && { color: '#059669' }]}>
            {formatCurrency(totalAmount)}
          </Text>
        </View>

        <View style={styles.infoCol}>
          {hasOr ? (
            <>
              <Text style={styles.fieldLabel}>Official Receipt No.</Text>
              <View style={styles.orBadgeFigure}>
                <Icon name="check-circle" size={13} color="#059669" />
                <Text style={styles.orBadgeFigureText}>
                  {orList.length > 1
                    ? `${orList.length} Receipts Issued`
                    : formatOrDisplayNumber(orList[0] || orNumber)}
                </Text>
              </View>
            </>
          ) : (
            <>
              <Text style={styles.fieldLabel}>Payment Due Date</Text>
              <View style={styles.dueDateBadge}>
                <Icon name="calendar" size={13} color="#B45309" />
                <Text style={styles.dueDateBadgeText}>{dueDateFormatted}</Text>
              </View>
            </>
          )}
        </View>

        <View style={styles.infoCol}>
          <Text style={styles.fieldLabel}>Application Ref</Text>
          <Text style={styles.fieldValueRef}>#{refNum}</Text>
        </View>
      </View>

      {/* Fee Particulars Table Toggle Header */}
      <TouchableOpacity
        style={styles.tableToggleHeader}
        onPress={() => setShowFeeDetails((prev) => !prev)}
        activeOpacity={0.7}
      >
        <View style={styles.toggleHeaderLeft}>
          <Icon name="file-text" size={14} color="#0369A1" />
          <Text style={styles.tableToggleTitle}>
            ASSESSMENT FEE BREAKDOWN ({lineItems.length} ITEM{lineItems.length === 1 ? '' : 'S'})
          </Text>
        </View>
        <Icon
          name={showFeeDetails ? 'chevron-up' : 'chevron-down'}
          size={16}
          color="#0369A1"
        />
      </TouchableOpacity>

      {/* Inline Fee Items Breakdown Table / Stacked Mobile Cards */}
      {showFeeDetails && (
        <View style={styles.tableContainer}>
          {!isMobile && (
            <View style={styles.tableHeader}>
              <Text style={[styles.thCell, { flex: 3 }]}>Particular / Description</Text>
              <Text style={[styles.thCell, { width: 55, textAlign: 'center' }]}>Units</Text>
              <Text style={[styles.thCell, { width: 90, textAlign: 'right' }]}>Rate</Text>
              <Text style={[styles.thCell, { width: 100, textAlign: 'right' }]}>Amount</Text>
            </View>
          )}

          {lineItems.map((item, idx) => {
            const units = typeof item.noOfUnits === 'number' && item.noOfUnits > 0 ? item.noOfUnits : 1;
            const rate = typeof item.feeRate === 'number' && !isNaN(item.feeRate) ? item.feeRate : (item.amount / units);
            const amount = typeof item.amount === 'number' && !isNaN(item.amount) ? item.amount : rate * units;

            if (isMobile) {
              return (
                <View key={item.id || idx} style={[styles.mobileFeeCard, idx % 2 === 1 && styles.tableRowEven]}>
                  <Text style={styles.particularName}>{item.particular}</Text>
                  <Text style={styles.particularSub}>
                    Code: {item.itemCode || 'NTC-FEE'} • Validity: {item.validityYears || 1} yr(s)
                  </Text>
                  <View style={styles.mobileFeeMathRow}>
                    <Text style={styles.mobileFeeMathText}>
                      {units} × {formatCurrency(rate).replace('PHP ', '₱')}
                    </Text>
                    <Text style={styles.mobileFeeAmountText}>
                      {formatCurrency(amount).replace('PHP ', '₱')}
                    </Text>
                  </View>
                </View>
              );
            }

            return (
              <View key={item.id || idx} style={[styles.tableRow, idx % 2 === 1 && styles.tableRowEven]}>
                <View style={{ flex: 3, paddingVertical: 2 }}>
                  <Text style={styles.particularName}>{item.particular}</Text>
                  <Text style={styles.particularSub}>
                    Code: {item.itemCode || 'NTC-FEE'} • Validity: {item.validityYears || 1} yr(s)
                  </Text>
                </View>
                <Text style={[styles.tdCell, { width: 55, textAlign: 'center' }]}>{units}</Text>
                <Text style={[styles.tdCell, { width: 90, textAlign: 'right' }]}>
                  {formatCurrency(rate).replace('PHP ', '')}
                </Text>
                <Text style={[styles.tdCell, { width: 100, textAlign: 'right', fontWeight: '700', color: '#0F172A' }]}>
                  {formatCurrency(amount).replace('PHP ', '')}
                </Text>
              </View>
            );
          })}

          <View style={[styles.tableTotalRow, { flexWrap: 'wrap', gap: 6 }]}>
            <Text style={styles.tableTotalLabel}>Total Amount Payable:</Text>
            <Text style={styles.tableTotalAmount}>{formatCurrency(totalAmount)}</Text>
          </View>
        </View>
      )}

      {renderFeedbackNoticeBanner()}

      {/* Compiled Official Printable Documents & Reports Section */}
      <View style={styles.compiledSectionBox}>
        <View style={styles.compiledSectionHeader}>
          <View style={styles.toggleHeaderLeft}>
            <Icon name="printer" size={13} color="#0F2C59" />
            <Text style={styles.compiledSectionTitle}>
              OFFICIAL PRINTABLE DOCUMENTS &amp; REPORTS ({compiledDocs.length})
            </Text>
          </View>
          <TouchableOpacity
            onPress={() => handleOpenReports(defaultReportTab)}
            activeOpacity={0.75}
            style={styles.openAllLinkBtn}
          >
            <Text style={styles.openAllLinkText}>Open Viewer</Text>
            <Icon name="external-link" size={12} color="#0369A1" />
          </TouchableOpacity>
        </View>

        <View style={styles.compiledPillsRow}>
          {compiledDocs.map((item) => (
            <TouchableOpacity
              key={item.tab}
              style={[
                styles.compiledDocPill,
                { backgroundColor: item.bgColor, borderColor: item.borderColor },
              ]}
              onPress={() => handleOpenReports(item.tab)}
              activeOpacity={0.78}
            >
              <Icon name={item.iconName} size={14} color={item.accentColor} />
              <Text style={[styles.compiledDocPillLabel, { color: item.accentColor }]}>
                {item.label}
              </Text>
              <View style={styles.compiledDocPillBadge}>
                <Text style={[styles.compiledDocPillBadgeText, { color: item.accentColor }]} numberOfLines={1}>
                  {item.badge}
                </Text>
              </View>
            </TouchableOpacity>
          ))}
        </View>
      </View>

      {/* Action Buttons Toolbar */}
      <View
        style={[
          styles.actionRow,
          {
            flexDirection: isDesktop ? 'row' : 'column',
            alignItems: isDesktop ? 'center' : 'stretch',
            gap: 10,
          },
        ]}
      >
        <View style={styles.docButtonsGroup}>
          <TouchableOpacity
            style={styles.viewReportsBtn}
            onPress={() => handleOpenReports(defaultReportTab)}
            activeOpacity={0.8}
          >
            <Icon name="file-text" size={15} color="#0369A1" />
            <Text style={styles.viewReportsBtnText}>
              View Compiled Documents ({compiledDocs.map((d) => d.label).join(' • ')})
            </Text>
          </TouchableOpacity>
        </View>

        {hasOr ? null : isAssessmentOnly ? (
          Boolean(app.convertedToRegularAt || app.hasActiveRenewal) ? (
            <View style={{ flexDirection: isDesktop ? 'row' : 'column', gap: 10, alignItems: 'center' }}>
              {onOpenOfficialApplication && app.activeRenewalApplicationId ? (
                <TouchableOpacity
                  style={[styles.payBtn, { backgroundColor: '#1D4ED8' }]}
                  onPress={() => {
                    if (app.activeRenewalApplicationId) {
                      onOpenOfficialApplication(app.activeRenewalApplicationId);
                    }
                  }}
                  activeOpacity={0.85}
                >
                  <Icon name="external-link" size={15} color="#FFFFFF" />
                  <Text style={styles.payBtnText}>
                    View Official Application{app.activeRenewalReferenceNumber ? ` #${app.activeRenewalReferenceNumber}` : ''}
                  </Text>
                </TouchableOpacity>
              ) : (
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 8,
                    backgroundColor: '#EFF6FF',
                    borderColor: '#BFDBFE',
                    borderWidth: 1,
                    borderRadius: 8,
                    paddingVertical: 10,
                    paddingHorizontal: 14,
                  }}
                >
                  <Icon name="check-circle" size={16} color="#1D4ED8" />
                  <Text
                    style={{
                      fontFamily: TYPOGRAPHY.fonts.primary,
                      fontWeight: TYPOGRAPHY.weights.semibold,
                      fontSize: 13,
                      color: '#1E40AF',
                    }}
                  >
                    Official Application Filed{app.activeRenewalReferenceNumber ? ` (#${app.activeRenewalReferenceNumber})` : ''}
                  </Text>
                </View>
              )}
            </View>
          ) : (
            <View style={{ flexDirection: isDesktop ? 'row' : 'column', gap: 10, alignItems: 'center' }}>
              {onRequestReassessment && (
                <TouchableOpacity
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 6,
                    borderColor: '#7C3AED',
                    borderWidth: 1.5,
                    paddingVertical: 10,
                    paddingHorizontal: 16,
                    borderRadius: 8,
                    backgroundColor: '#FFFFFF',
                  }}
                  onPress={onRequestReassessment}
                  activeOpacity={0.85}
                >
                  <Icon name="rotate-ccw" size={15} color="#7C3AED" />
                  <Text
                    style={{
                      fontFamily: TYPOGRAPHY.fonts.primary,
                      fontWeight: TYPOGRAPHY.weights.semibold,
                      fontSize: 13,
                      color: '#7C3AED',
                    }}
                  >
                    Request Re-assessment
                  </Text>
                </TouchableOpacity>
              )}

              {onConvertToReal && (
                <TouchableOpacity
                  style={[styles.payBtn, { backgroundColor: '#0F2C59' }]}
                  onPress={onConvertToReal}
                  activeOpacity={0.85}
                >
                  <Icon name="check-circle" size={16} color="#FFFFFF" />
                  <Text style={styles.payBtnText}>Submit as Real Application</Text>
                  <Icon name="arrow-right" size={16} color="#FFFFFF" />
                </TouchableOpacity>
              )}
            </View>
          )
        ) : isUnderAccountantReview ? (
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 8,
              backgroundColor: '#EFF6FF',
              borderColor: '#BFDBFE',
              borderWidth: 1,
              borderRadius: 8,
              paddingVertical: 10,
              paddingHorizontal: 14,
              flex: 1,
            }}
          >
            <Icon name="clock" size={16} color="#1D4ED8" />
            <Text
              style={{
                fontFamily: TYPOGRAPHY.fonts.primary,
                fontSize: 12,
                color: '#1E40AF',
                flex: 1,
                lineHeight: 16,
              }}
            >
              Order of Payment is currently being processed by the Accountant. Payment options will become available once financial review is completed.
            </Text>
          </View>
        ) : isPaymentSubmitted ? (
          <View style={styles.submittedBanner}>
            <Icon name="clock" size={16} color="#0369A1" />
            <Text style={styles.submittedBannerText}>
              Payment submitted — awaiting Cashier verification and official receipt generation.
            </Text>
          </View>
        ) : (
          <TouchableOpacity
            style={styles.payBtn}
            onPress={onProceedToPayment}
            activeOpacity={0.85}
          >
            <Icon name="dollar-sign" size={16} color="#FFFFFF" />
            <Text style={styles.payBtnText}>Proceed to Payment</Text>
            <Icon name="arrow-right" size={16} color="#FFFFFF" />
          </TouchableOpacity>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  cardContainer: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#BAE6FD',
    borderLeftWidth: 4,
    borderLeftColor: '#0284C7',
    padding: SPACING[20],
    ...Platform.select({
      web: {
        boxShadow: '0 2px 4px -1px rgba(2, 132, 199, 0.08)',
      },
    }),
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 12,
  },
  headerTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    flex: 1,
    minWidth: 0,
  },
  iconCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#E0F2FE',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTexts: {
    flex: 1,
  },
  headerTitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 16,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: '#0F172A',
  },
  headerSubtitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    color: '#64748B',
    marginTop: 2,
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    gap: 6,
  },
  statusPillActionRequired: {
    backgroundColor: '#FEF3C7',
  },
  statusPillSubmitted: {
    backgroundColor: '#E0F2FE',
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  statusPillText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    fontWeight: TYPOGRAPHY.weights.bold,
  },
  divider: {
    height: 1,
    backgroundColor: '#F1F5F9',
    marginVertical: 14,
  },
  bodyGrid: {
    gap: 14,
    marginBottom: 14,
  },
  infoCol: {
    flex: 1,
  },
  fieldLabel: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    color: '#64748B',
    textTransform: 'uppercase',
    fontWeight: TYPOGRAPHY.weights.semibold,
    marginBottom: 2,
  },
  fieldValueRef: {
    fontFamily: 'monospace',
    fontSize: 13,
    color: '#0F172A',
    fontWeight: TYPOGRAPHY.weights.bold,
  },
  fieldValuePrimary: {
    fontFamily: 'monospace',
    fontSize: 13,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: '#0284C7',
  },
  totalDueHighlight: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 16,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: '#0F172A',
  },
  dueDateBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 4,
    alignSelf: 'flex-start',
  },
  dueDateBadgeText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: '#B45309',
  },
  tableToggleHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#F0F9FF',
    borderWidth: 1,
    borderColor: '#BAE6FD',
    borderRadius: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginBottom: 8,
  },
  toggleHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
    minWidth: 0,
  },
  tableToggleTitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: '#0369A1',
    letterSpacing: 0.5,
    flexShrink: 1,
  },
  tableContainer: {
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 6,
    overflow: 'hidden',
    marginBottom: 14,
  },
  tableHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F8FAFC',
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  thCell: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 10,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: '#64748B',
    textTransform: 'uppercase',
  },
  tableRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  tableRowEven: {
    backgroundColor: '#F8FAFC',
  },
  mobileFeeCard: {
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
    gap: 4,
  },
  mobileFeeMathRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 4,
    paddingTop: 4,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
    gap: 8,
  },
  mobileFeeMathText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    color: '#475569',
  },
  mobileFeeAmountText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: '#0F172A',
  },
  tdCell: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    color: '#1E293B',
  },
  particularName: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: '#0F172A',
  },
  particularSub: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 10,
    color: '#64748B',
    marginTop: 1,
  },
  tableTotalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#F8FAFC',
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderTopWidth: 1,
    borderTopColor: '#CBD5E1',
  },
  tableTotalLabel: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: '#0F172A',
    textTransform: 'uppercase',
  },
  tableTotalAmount: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: '#0284C7',
  },
  actionRow: {
    marginTop: 4,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  docButtonsGroup: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  viewReportsBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#F0F9FF',
    borderWidth: 1,
    borderColor: '#BAE6FD',
    paddingVertical: 9,
    paddingHorizontal: 14,
    borderRadius: 8,
    flexShrink: 1,
    maxWidth: '100%',
  },
  viewReportsBtnText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12.5,
    fontWeight: TYPOGRAPHY.weights.semibold,
    color: '#0369A1',
    flexShrink: 1,
  },
  orBadgeFigure: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 4,
    alignSelf: 'flex-start',
  },
  orBadgeFigureText: {
    fontFamily: Platform.select({ ios: 'Courier', default: 'monospace' }),
    fontSize: 12,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: '#059669',
  },
  payBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#0284C7',
    paddingVertical: 10,
    paddingHorizontal: 18,
    borderRadius: 8,
  },
  payBtnText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: '#FFFFFF',
  },
  submittedBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#F0F9FF',
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#BAE6FD',
    flex: 1,
  },
  submittedBannerText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    color: '#0369A1',
    flex: 1,
  },
  compactDocsCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#BFDBFE',
    borderLeftWidth: 4,
    borderLeftColor: '#1D4ED8',
    padding: SPACING[16],
    gap: 12,
    ...Platform.select({
      web: {
        boxShadow: '0 2px 4px -1px rgba(29, 78, 216, 0.08)',
      },
    }),
  },
  compactDocsHeader: {
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 12,
  },
  compactOpenViewerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#1D4ED8',
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 8,
    alignSelf: 'flex-start',
  },
  compactOpenViewerBtnText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: '#FFFFFF',
  },
  compiledSectionBox: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 8,
    padding: 12,
    marginBottom: 12,
    gap: 10,
  },
  compiledSectionHeader: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  compiledSectionTitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: '#0F2C59',
    letterSpacing: 0.5,
    flexShrink: 1,
  },
  openAllLinkBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  openAllLinkText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11.5,
    fontWeight: TYPOGRAPHY.weights.semibold,
    color: '#0369A1',
  },
  compiledPillsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  compiledDocPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderRadius: 8,
    paddingVertical: 7,
    paddingHorizontal: 10,
  },
  compiledDocPillLabel: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    fontWeight: TYPOGRAPHY.weights.bold,
  },
  compiledDocPillBadge: {
    backgroundColor: 'rgba(255, 255, 255, 0.85)',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    maxWidth: 150,
  },
  compiledDocPillBadgeText: {
    fontFamily: Platform.select({ ios: 'Courier', default: 'monospace' }),
    fontSize: 10,
    fontWeight: TYPOGRAPHY.weights.semibold,
  },
});
