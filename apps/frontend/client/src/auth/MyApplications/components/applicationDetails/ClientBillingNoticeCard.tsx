import React, { useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Platform } from 'react-native';
import { Icon, SPACING, TYPOGRAPHY } from '@edge/ui';
import { extractOrNumbers } from '@edge/api';
import { Application, isApplicationPaymentSubmitted } from '../../data/applicationsData';
import {
  formatCurrency,
  formatOrDisplayNumber,
  getEffectiveLineItems,
  getEffectiveTotalAmount,
} from '../../utils/clientSoaReportGenerator';

interface ClientBillingNoticeCardProps {
  app: Application;
  isDesktop: boolean;
  onProceedToPayment: () => void;
  onViewReports?: (initialTab?: 'soa' | 'op' | 'or') => void;
  onViewSoa?: () => void;
  onViewOp?: () => void;
  onViewOr?: () => void;
  onConvertToReal?: () => void;
  onRequestReassessment?: () => void;
  onOpenOfficialApplication?: (appId: string) => void;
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
}: ClientBillingNoticeCardProps) {
  const [showFeeDetails, setShowFeeDetails] = useState(true);

  const orNumber = app.officialReceiptNumber || app.op?.officialReceiptNumber || null;
  const hasOr = Boolean(orNumber && orNumber.trim().length > 0);
  const orList = extractOrNumbers(orNumber);

  const isAssessmentOnly = Boolean(app.isAssessmentOnly || app.intent === 'AssessmentOnly');
  const rawStatusUpper = (typeof app.rawStatus === 'string' ? app.rawStatus : '').toUpperCase();
  const statusUpper = (typeof app.status === 'string' ? app.status : '').toUpperCase();
  const soaStatusUpper = (app.soa && typeof app.soa.status === 'string' ? app.soa.status : '').toUpperCase();

  const isAssessmentApproved =
    isAssessmentOnly && (
      rawStatusUpper === 'COMPLETED' ||
      rawStatusUpper === 'APPROVED' ||
      statusUpper === 'APPROVED' ||
      soaStatusUpper === 'APPROVED' ||
      Boolean(app.assessedAt)
    );

  const isPaymentSubmitted = isApplicationPaymentSubmitted(app);

  const hasOp = Boolean(
    (typeof app.opNumber === 'string' && app.opNumber.trim().length > 0) ||
    (app.op && typeof app.op.opNumber === 'string' && app.op.opNumber.trim().length > 0)
  );

  const isUnderAccountantReview =
    !isAssessmentOnly &&
    !hasOr &&
    !isPaymentSubmitted &&
    (rawStatusUpper === 'FORACCOUNTANT' ||
      rawStatusUpper === 'FOR_ACCOUNTANT' ||
      (soaStatusUpper === 'FORORDEROFPAYMENT' && !hasOp));

  const isOfficialEvaluatorApproved =
    !isAssessmentOnly && (
      isUnderAccountantReview ||
      rawStatusUpper === 'PENDINGPAYMENT' ||
      rawStatusUpper === 'PENDING_PAYMENT' ||
      statusUpper === 'READY_FOR_PAYMENT' ||
      rawStatusUpper === 'PAYMENTSUBMITTED' ||
      rawStatusUpper === 'PAYMENT_SUBMITTED' ||
      statusUpper === 'PAYMENT_SUBMITTED' ||
      isPaymentSubmitted ||
      rawStatusUpper === 'FORISSUANCE' ||
      rawStatusUpper === 'FOR_ISSUANCE' ||
      statusUpper === 'FOR_APPROVAL' ||
      rawStatusUpper === 'COMPLETED' ||
      rawStatusUpper === 'APPROVED' ||
      statusUpper === 'APPROVED' ||
      hasOr ||
      soaStatusUpper === 'FORORDEROFPAYMENT' ||
      soaStatusUpper === 'APPROVED'
    );

  // Hide billing notice / SOA card if not approved by evaluator yet
  if (isAssessmentOnly ? !isAssessmentApproved : !isOfficialEvaluatorApproved) {
    return null;
  }

  const handleOpenReports = (tab?: 'soa' | 'op' | 'or') => {
    const defaultTab: 'soa' | 'op' | 'or' = hasOr
      ? 'or'
      : (!isAssessmentOnly && !isUnderAccountantReview && hasOp ? 'op' : 'soa');
    const selectedTab = tab || defaultTab;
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

  const lineItems = getEffectiveLineItems(app);
  const totalAmount = getEffectiveTotalAmount(app);

  // Also hide if no backend SOA/OP/OR record or assessed amount exists (e.g. zero-fee services or unassessed records)
  const hasBackendSoaRecord = Boolean(
    (typeof app.soaNumber === 'string' && app.soaNumber.trim().length > 0) ||
    (app.soa && typeof app.soa.soaNumber === 'string' && app.soa.soaNumber.trim().length > 0) ||
    hasOp ||
    hasOr ||
    lineItems.length > 0 ||
    totalAmount > 0
  );
  if (!hasBackendSoaRecord) {
    return null;
  }
  const refNum = app.referenceNumber || (app.id ? app.id.slice(0, 8).toUpperCase() : 'NTC-REF');
  const soaNumber = app.soaNumber || `SOA-${refNum}`;
  const dueDateFormatted = app.dueDate
    ? new Date(app.dueDate).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
    : '30 days from issuance';

  return (
    <View
      style={[
        styles.cardContainer,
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

      {/* Inline Fee Items Breakdown Table */}
      {showFeeDetails && (
        <View style={styles.tableContainer}>
          <View style={styles.tableHeader}>
            <Text style={[styles.thCell, { flex: 3 }]}>Particular / Description</Text>
            <Text style={[styles.thCell, { width: 55, textAlign: 'center' }]}>Units</Text>
            <Text style={[styles.thCell, { width: 90, textAlign: 'right' }]}>Rate</Text>
            <Text style={[styles.thCell, { width: 100, textAlign: 'right' }]}>Amount</Text>
          </View>

          {lineItems.map((item, idx) => {
            const units = typeof item.noOfUnits === 'number' && item.noOfUnits > 0 ? item.noOfUnits : 1;
            const rate = typeof item.feeRate === 'number' && !isNaN(item.feeRate) ? item.feeRate : (item.amount / units);
            const amount = typeof item.amount === 'number' && !isNaN(item.amount) ? item.amount : rate * units;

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

          <View style={styles.tableTotalRow}>
            <Text style={styles.tableTotalLabel}>Total Amount Payable:</Text>
            <Text style={styles.tableTotalAmount}>{formatCurrency(totalAmount)}</Text>
          </View>
        </View>
      )}

      {/* Action Buttons Toolbar */}
      <View style={[styles.actionRow, { flexDirection: isDesktop ? 'row' : 'column', gap: 10 }]}>
        <View style={styles.docButtonsGroup}>
          <TouchableOpacity
            style={styles.viewReportsBtn}
            onPress={() => handleOpenReports(hasOr ? 'or' : isUnderAccountantReview || isAssessmentOnly ? 'soa' : undefined)}
            activeOpacity={0.8}
          >
            <Icon name="file-text" size={15} color="#0369A1" />
            <Text style={styles.viewReportsBtnText}>
              {hasOr
                ? 'View Billing & Receipt Documents (SOA • OP • OR)'
                : isUnderAccountantReview || isAssessmentOnly
                ? 'View Statement of Account (SOA)'
                : 'View Application Reports (SOA • OP)'}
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
    minWidth: 260,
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
  },
  tableToggleTitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: '#0369A1',
    letterSpacing: 0.5,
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
    gap: 8,
    backgroundColor: '#F0F9FF',
    borderWidth: 1,
    borderColor: '#BAE6FD',
    paddingVertical: 9,
    paddingHorizontal: 14,
    borderRadius: 8,
  },
  viewReportsBtnText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12.5,
    fontWeight: TYPOGRAPHY.weights.semibold,
    color: '#0369A1',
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
});
