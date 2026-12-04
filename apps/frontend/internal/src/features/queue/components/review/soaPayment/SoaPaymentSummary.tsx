import React, { useState, useEffect } from "react";
import { View, Text, TextInput, Pressable, useWindowDimensions } from "react-native";
import { useTheme, COLORS, SPACING, RADIUS, TYPOGRAPHY, Icon as Lucide, toast } from "@edge/ui";
import { ApplicationData } from "../../../../../types/application";
import { parsePaymentBreakdown, extractOrNumbers, useTenantConfig, applicationService, mutateApplications } from "@edge/api";
import { formatDisplayDateTime } from "../reviewFormatters";
import { reviewStyles as styles } from "../reviewStyles";

interface SoaPaymentSummaryProps {
  app: ApplicationData;
  isEditable: boolean;
  hasPayment: boolean;
  isPaymentSubmitted: boolean;
  isForAccountant?: boolean;
  onPreviewReport?: (reportType: 'soa' | 'op' | 'or') => void;
  updateApplication: (id: string, patch: Partial<ApplicationData>) => void;
}

export function SoaPaymentSummary({
  app,
  isEditable,
  hasPayment,
  isPaymentSubmitted,
  isForAccountant,
  onPreviewReport,
  updateApplication,
}: SoaPaymentSummaryProps) {
  const { colors, isDark } = useTheme();
  const { width } = useWindowDimensions();
  const isStackedPayment = width < 520;
  const [editingOrNumber, setEditingOrNumber] = useState(false);
  const [orDraft, setOrDraft] = useState(app.payment.orNumber);
  const { config: tenantConfig } = useTenantConfig(app.tenantId);
  const allowManualOpNumber = tenantConfig.allowManualOpNumber === true;
  const isOpApproved =
    app.status === 'PendingPayment' ||
    app.status === 'ForIssuance' ||
    app.status === 'Completed' ||
    app.status === 'Approved' ||
    app.soaStatus === 'Approved' ||
    hasPayment;

  const fallbackManualOpNumber = (() => {
    const rc = (tenantConfig.rcCodeOp || '61').replace(/^RC-/i, '').trim() || '61';
    const now = new Date();
    const yyyy = now.getFullYear();
    const mm = String(now.getMonth() + 1).padStart(2, '0');
    return `${rc}-${yyyy}-${mm}-0001`;
  })();

  const rawStoredOpNumber = app.payment.opNumber || app.opsList?.[0]?.opNumber || '';
  const effectiveOpNumber = allowManualOpNumber
    ? (rawStoredOpNumber || fallbackManualOpNumber)
    : (isOpApproved ? rawStoredOpNumber : '');

  const [editingOpNumber, setEditingOpNumber] = useState(false);
  const [opNumberDraft, setOpNumberDraft] = useState(effectiveOpNumber);
  const [isSavingOpNumber, setIsSavingOpNumber] = useState(false);

  useEffect(() => {
    if (!editingOrNumber) {
      setOrDraft(app.payment.orNumber);
    }
  }, [app.payment.orNumber, editingOrNumber]);

  useEffect(() => {
    if (!editingOpNumber) {
      setOpNumberDraft(effectiveOpNumber);
    }
  }, [effectiveOpNumber, editingOpNumber]);

  const excess = app.payment.amountReceived - app.totalAmountDue;
  const preferredBreakdown = parsePaymentBreakdown(app.payment.remarks || app.note || app.payment.checkName || '');
  const isIndividualMode = app.soaBillingMode === 'INDIVIDUAL';
  const opsCount = app.opsList?.length ?? 0;

  return (
    <View
      style={[
        styles.paymentSection,
        {
          borderColor: isDark ? colors.neutral[700] : colors.neutral[200],
          backgroundColor: isDark ? colors.neutral[800] : COLORS.neutral.white,
        },
      ]}
    >
      <View style={styles.paymentSectionHeader}>
        <View style={[styles.paymentSectionIcon, { backgroundColor: isDark ? colors.neutral[800] : colors.neutral[100] }]}>
          <Lucide name="credit-card" size={20} color={isDark ? colors.neutral[500] : colors.neutral[400]} />
        </View>
        <Text style={[styles.paymentSectionTitle, { color: isDark ? colors.neutral[100] : colors.neutral[900] }]}>
          Payment Summary
        </Text>
      </View>

      {hasPayment ? (
        <View style={[styles.paymentRow, isStackedPayment && styles.paymentRowStacked]}>
          <View
            style={[
              styles.amountReceivedCard,
              isStackedPayment && styles.stackedFullWidthCard,
              { backgroundColor: isDark ? colors.brand[500] : colors.brand[800] },
            ]}
          >
            <Text style={styles.amountReceivedLabel}>AMOUNT RECEIVED</Text>
            <Text style={[styles.amountReceivedValue, { color: isDark ? colors.neutral[800] : COLORS.neutral.white }]}>
              PHP {app.payment.amountReceived.toLocaleString('en-US', { minimumFractionDigits: 2 })}
            </Text>
            {excess > 0 && (
              <View style={styles.excessBadge}>
                <Text style={[styles.excessBadgeText, { color: isDark ? colors.neutral[800] : COLORS.neutral.white }]}>
                  Excess: PHP {excess.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                </Text>
              </View>
            )}
            <View style={styles.paymentMethodBlock}>
              <Text style={styles.paymentMethodLabel}>PAYMENT METHOD</Text>
              <Text style={[styles.paymentMethodValue, { color: isDark ? colors.neutral[800] : COLORS.neutral.white }]}>
                {preferredBreakdown?.isCombination ? 'COMBINATION / SPLIT' : (app.payment.paymentMethod || app.payment.method).toUpperCase()}
              </Text>
            </View>
          </View>

          <View style={[styles.orColumn, isStackedPayment && styles.stackedFullWidthCard]}>
            <Text style={[styles.orLabel, { color: isDark ? colors.neutral[400] : colors.neutral[500] }]}>
              OFFICIAL RECEIPT (OR) NUMBER
            </Text>
            {editingOrNumber ? (
              <View style={styles.inlineEditRow}>
                <TextInput
                  style={[styles.inlineEditInput, { flex: 1, color: isDark ? colors.neutral[100] : colors.neutral[900] }]}
                  value={orDraft}
                  onChangeText={setOrDraft}
                  autoFocus
                  placeholder="Enter OR Number"
                  placeholderTextColor={isDark ? colors.neutral[500] : colors.neutral[400]}
                />
                <Pressable
                  onPress={() => {
                    setEditingOrNumber(false);
                    updateApplication(app.id, {
                      payment: { ...app.payment, orNumber: orDraft },
                    });
                  }}
                >
                  <Text style={[styles.inlineEditSave, { color: isDark ? colors.brand[500] : colors.brand[700] }]}>Save</Text>
                </Pressable>
              </View>
            ) : (
              <View style={styles.orValueRow}>
                {(() => {
                  const list = extractOrNumbers(app.payment.orNumbers, app.orNumbers, app.payment.orNumber);
                  const display = list.join(', ');
                  const single = list[0] ?? '';
                  const formatted = list.length > 1
                    ? display
                    : (single.toUpperCase().startsWith('OR') ? single : `OR #${single}`);

                  return (
                    <>
                      <Text style={[styles.orValue, { color: isDark ? colors.neutral[200] : colors.neutral[700] }]}>
                        {display.length > 0 ? display : "—"}
                      </Text>
                      {list.length > 0 && (
                        <View
                          style={[
                            styles.orEditBtn,
                            {
                              backgroundColor: isDark ? 'rgba(16, 185, 129, 0.2)' : '#ECFDF5',
                              borderColor: isDark ? '#10B981' : '#6EE7B7',
                            },
                          ]}
                        >
                          <Lucide name="check-circle" size={12} color={isDark ? '#34D399' : '#047857'} />
                          <Text style={[styles.orEditText, { color: isDark ? '#34D399' : '#047857', fontWeight: '700' }]}>
                            SETTLED • {formatted}
                          </Text>
                        </View>
                      )}
                    </>
                  );
                })()}
                {isEditable && (
                  <Pressable
                    style={[styles.orEditBtn, { backgroundColor: isDark ? colors.neutral[800] : '#EFF6FF', borderColor: isDark ? colors.brand[500] : colors.brand[600] }]}
                    onPress={() => {
                      setOrDraft(app.payment.orNumber);
                      setEditingOrNumber(true);
                    }}
                  >
                    <Lucide name="edit-2" size={12} color={isDark ? colors.brand[500] : COLORS.brand[700]} />
                    <Text style={[styles.orEditText, { color: isDark ? colors.brand[500] : colors.brand[700] }]}>EDIT</Text>
                  </Pressable>
                )}
              </View>
            )}

            {Boolean(app.cashierOfficer || app.payment.paidAt) && (
              <View style={{ marginTop: SPACING[12] }}>
                {app.cashierOfficer ? (
                  <Text style={[styles.checkInfoText, { color: isDark ? colors.neutral[400] : colors.neutral[600] }]}>
                    Collecting Officer: <Text style={{ fontWeight: '600', color: isDark ? colors.neutral[200] : colors.neutral[800] }}>{app.cashierOfficer}</Text>
                  </Text>
                ) : null}
                {app.payment.paidAt ? (
                  <Text style={[styles.checkInfoText, { color: isDark ? colors.neutral[400] : colors.neutral[600], marginTop: 2 }]}>
                    Payment Date: <Text style={{ fontWeight: '600', color: isDark ? colors.neutral[200] : colors.neutral[800] }}>{formatDisplayDateTime(app.payment.paidAt)}</Text>
                  </Text>
                ) : null}
              </View>
            )}

            {(app.payment.method === "check" || app.payment.paymentMethod === "Check") && (
              <View style={{ marginTop: SPACING[16] }}>
                <Text style={[styles.orLabel, { color: isDark ? colors.neutral[400] : colors.neutral[500] }]}>CHECK DETAILS</Text>
                <Text style={[styles.checkInfoText, { color: isDark ? colors.neutral[300] : colors.neutral[600] }]}>
                  No: {app.payment.checkNumber || "—"}
                </Text>
                <Text style={[styles.checkInfoText, { color: isDark ? colors.neutral[300] : colors.neutral[600] }]}>
                  Bank: {app.payment.checkBank || "—"}
                </Text>
              </View>
            )}

            {Boolean(app.payment.payorName || app.payment.checkName || preferredBreakdown?.payorName) && (
              <View style={{ marginTop: SPACING[12] }}>
                <Text style={[styles.orLabel, { color: isDark ? colors.neutral[400] : colors.neutral[500] }]}>PAYEE / PAYOR</Text>
                <Text style={[styles.checkInfoText, { color: isDark ? colors.neutral[200] : colors.neutral[800], fontWeight: '600' }]}>
                  {app.payment.payorName || app.payment.checkName || preferredBreakdown?.payorName}
                </Text>
              </View>
            )}
          </View>
        </View>
      ) : isForAccountant ? (
        <View
          style={{
            padding: SPACING[16],
            borderRadius: RADIUS.card,
            backgroundColor: isDark ? '#1e1b4b' : '#eef2ff',
            borderWidth: 1,
            borderColor: isDark ? '#4338ca' : '#c7d2fe',
            gap: 12,
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1, minWidth: 180 }}>
              <View
                style={{
                  width: 36,
                  height: 36,
                  borderRadius: 18,
                  backgroundColor: isDark ? '#312e81' : '#e0e7ff',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}
              >
                <Lucide name="file-text" size={18} color={isDark ? '#a5b4fc' : '#4f46e5'} />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 13, fontWeight: '700', color: isDark ? '#e0e7ff' : '#3730a3' }}>
                  {isIndividualMode
                    ? `Individual Order(s) of Payment (${Math.max(opsCount, app.soasList?.length ?? 1)} OP) — Ready for Review`
                    : app.applicationType === 'BULK'
                    ? 'Bulk Order of Payment (OP) — Ready for Review'
                    : 'Order of Payment (OP) — Ready for Review'}
                </Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginTop: 2 }}>
                  {editingOpNumber ? (
                    <View style={styles.inlineEditRow}>
                      <TextInput
                        style={[styles.inlineEditInput, { minWidth: 160, color: isDark ? colors.neutral[100] : colors.neutral[900] }]}
                        value={opNumberDraft}
                        onChangeText={setOpNumberDraft}
                        autoFocus
                        placeholder="Enter OP Number"
                        placeholderTextColor={isDark ? colors.neutral[500] : colors.neutral[400]}
                      />
                      <Pressable
                        disabled={isSavingOpNumber}
                        onPress={async () => {
                          const targetOpId =
                            app.payment.orderOfPaymentId ||
                            (app.opsList && app.opsList.length > 0 ? app.opsList[0]?.id : undefined) ||
                            app.soaId ||
                            app.statementOfAccountId ||
                            app.id;
                          const cleanNumber = opNumberDraft.trim();
                          if (!cleanNumber) {
                            toast.error("OP number cannot be empty.");
                            return;
                          }
                          setIsSavingOpNumber(true);
                          const [res, err] = await applicationService.updateOpNumber(
                            targetOpId,
                            cleanNumber,
                            undefined,
                            {
                              applicationId: app.id,
                              statementOfAccountId: app.soaId || app.statementOfAccountId || app.soasList?.[0]?.id,
                            }
                          );
                          setIsSavingOpNumber(false);
                          if (err !== null || !res?.succeeded) {
                            toast.error(err || res?.message || "Failed to update OP number.");
                            return;
                          }
                          setEditingOpNumber(false);
                          updateApplication(app.id, {
                            payment: { ...app.payment, opNumber: cleanNumber },
                          });
                          toast.success("Order of Payment number updated.");
                          void mutateApplications(app.id);
                        }}
                      >
                        <Text style={[styles.inlineEditSave, { color: isDark ? '#a5b4fc' : '#4338ca' }]}>
                          {isSavingOpNumber ? "Saving..." : "Save"}
                        </Text>
                      </Pressable>
                      <Pressable onPress={() => setEditingOpNumber(false)}>
                        <Text style={[styles.inlineEditSave, { color: colors.textMuted, marginLeft: 4 }]}>Cancel</Text>
                      </Pressable>
                    </View>
                  ) : (
                    <>
                      <Text style={{ fontFamily: TYPOGRAPHY.fonts.mono, fontSize: 12, color: isDark ? '#a5b4fc' : '#4338ca' }}>
                        {isIndividualMode && opsCount > 1
                          ? `${opsCount} Individual OPs`
                          : (effectiveOpNumber ? `OP #: ${effectiveOpNumber}` : 'OP Series # generated upon Accountant approval')}{' '}
                        • ₱{(app.totalAmountDue || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </Text>
                      {allowManualOpNumber && (
                        <Pressable
                          onPress={() => {
                            setOpNumberDraft(effectiveOpNumber);
                            setEditingOpNumber(true);
                          }}
                          style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            gap: 4,
                            paddingHorizontal: 6,
                            paddingVertical: 2,
                            borderRadius: RADIUS.xs,
                            borderWidth: 1,
                            borderColor: isDark ? '#818cf8' : '#4f46e5',
                            backgroundColor: isDark ? '#312e81' : '#e0e7ff',
                          }}
                        >
                          <Lucide name="edit-2" size={10} color={isDark ? '#c7d2fe' : '#3730a3'} />
                          <Text style={{ fontSize: 10, fontWeight: '700', color: isDark ? '#c7d2fe' : '#3730a3' }}>
                            EDIT OP #
                          </Text>
                        </Pressable>
                      )}
                    </>
                  )}
                </View>
              </View>
            </View>

            {onPreviewReport !== undefined && (
              <Pressable
                onPress={() => onPreviewReport('op')}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 6,
                  paddingHorizontal: 12,
                  paddingVertical: 7,
                  borderRadius: RADIUS.sm,
                  backgroundColor: isDark ? '#4338ca' : '#4f46e5',
                }}
              >
                <Lucide name="eye" size={14} color="#ffffff" />
                <Text style={{ fontSize: 12, fontWeight: '600', color: '#ffffff', fontFamily: TYPOGRAPHY.fonts.primary }}>
                  Review Order of Payment (OP)
                </Text>
              </Pressable>
            )}
          </View>
          <Text style={{ fontSize: 12, color: isDark ? '#c7d2fe' : '#4338ca', fontFamily: TYPOGRAPHY.fonts.primary, lineHeight: 16 }}>
            {isIndividualMode
              ? 'Individual SOA mode active: approving this assessment issues a dedicated Individual Order of Payment (OP) per applicant.'
              : 'Evaluator approved the assessment. Review the Order of Payment details and verify charges before approving and issuing the OP for payment.'}
          </Text>
        </View>
      ) : (app.status === 'Evaluating' || app.status === 'Returned') ? (
        <View
          style={{
            padding: SPACING[16],
            borderRadius: RADIUS.card,
            backgroundColor: isDark ? '#1e293b' : '#eff6ff',
            borderWidth: 1,
            borderColor: isDark ? '#334155' : '#bfdbfe',
            flexDirection: 'row',
            alignItems: 'center',
            gap: 12,
          }}
        >
          <Lucide
            name="clock"
            size={22}
            color={isDark ? '#60a5fa' : '#2563eb'}
          />
          <View style={{ flex: 1 }}>
            <Text
              style={{
                fontFamily: TYPOGRAPHY.fonts.primary,
                fontSize: 13,
                fontWeight: TYPOGRAPHY.weights.bold,
                color: isDark ? '#dbeafe' : '#1e3a8a',
              }}
            >
              {app.isAssessmentOnly || app.intent === 'AssessmentOnly'
                ? 'Ready for Assessment Approval & SOA Release'
                : 'Ready for Evaluator Approval & Forwarding to Accountant'}
            </Text>
            <Text
              style={{
                fontFamily: TYPOGRAPHY.fonts.primary,
                fontSize: 12,
                color: isDark ? '#93c5fd' : '#1d4ed8',
                marginTop: 2,
                lineHeight: 16,
              }}
            >
              {app.isAssessmentOnly || app.intent === 'AssessmentOnly'
                ? 'Generating the SOA does not automatically complete the assessment. Click "Approve & Release SOA" in the bottom bar to release it to the client.'
                : 'Generating the SOA does not forward the application yet. Click "Approve & Forward" in the bottom bar to send the application and SOA to the Accountant for Order of Payment (OP) issuance.'}
            </Text>
            {!app.isAssessmentOnly && app.intent !== 'AssessmentOnly' && allowManualOpNumber && (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
                {editingOpNumber ? (
                  <View style={styles.inlineEditRow}>
                    <TextInput
                      style={[styles.inlineEditInput, { minWidth: 160, color: isDark ? colors.neutral[100] : colors.neutral[900] }]}
                      value={opNumberDraft}
                      onChangeText={setOpNumberDraft}
                      autoFocus
                      placeholder="Enter OP Number"
                      placeholderTextColor={isDark ? colors.neutral[500] : colors.neutral[400]}
                    />
                    <Pressable
                      disabled={isSavingOpNumber}
                      onPress={async () => {
                        const targetOpId =
                          app.payment.orderOfPaymentId ||
                          (app.opsList && app.opsList.length > 0 ? app.opsList[0]?.id : undefined) ||
                          app.soaId ||
                          app.statementOfAccountId ||
                          app.id;
                        const cleanNumber = opNumberDraft.trim();
                        if (!cleanNumber) {
                          toast.error("OP number cannot be empty.");
                          return;
                        }
                        setIsSavingOpNumber(true);
                        const [res, err] = await applicationService.updateOpNumber(
                          targetOpId,
                          cleanNumber,
                          undefined,
                          {
                            applicationId: app.id,
                            statementOfAccountId: app.soaId || app.statementOfAccountId || app.soasList?.[0]?.id,
                          }
                        );
                        setIsSavingOpNumber(false);
                        if (err !== null || !res?.succeeded) {
                          toast.error(err || res?.message || "Failed to update OP number.");
                          return;
                        }
                        setEditingOpNumber(false);
                        updateApplication(app.id, {
                          payment: { ...app.payment, opNumber: cleanNumber },
                        });
                        toast.success("Order of Payment number updated.");
                        void mutateApplications(app.id);
                      }}
                    >
                      <Text style={[styles.inlineEditSave, { color: isDark ? '#93c5fd' : '#1d4ed8' }]}>
                        {isSavingOpNumber ? "Saving..." : "Save"}
                      </Text>
                    </Pressable>
                    <Pressable onPress={() => setEditingOpNumber(false)}>
                      <Text style={[styles.inlineEditSave, { color: colors.textMuted, marginLeft: 4 }]}>Cancel</Text>
                    </Pressable>
                  </View>
                ) : (
                  <>
                    <Text style={{ fontFamily: TYPOGRAPHY.fonts.mono, fontSize: 12, fontWeight: '700', color: isDark ? '#93c5fd' : '#1e40af' }}>
                      OP #: {effectiveOpNumber}
                    </Text>
                    <Pressable
                      onPress={() => {
                        setOpNumberDraft(effectiveOpNumber);
                        setEditingOpNumber(true);
                      }}
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 4,
                        paddingHorizontal: 6,
                        paddingVertical: 2,
                        borderRadius: RADIUS.xs,
                        borderWidth: 1,
                        borderColor: isDark ? '#60a5fa' : '#2563eb',
                        backgroundColor: isDark ? '#1e3a8a' : '#dbeafe',
                      }}
                    >
                      <Lucide name="edit-2" size={10} color={isDark ? '#bfdbfe' : '#1e40af'} />
                      <Text style={{ fontSize: 10, fontWeight: '700', color: isDark ? '#bfdbfe' : '#1e40af' }}>
                        EDIT OP #
                      </Text>
                    </Pressable>
                  </>
                )}
              </View>
            )}
          </View>
        </View>
      ) : (
        <View
          style={{
            padding: SPACING[16],
            borderRadius: RADIUS.card,
            backgroundColor: isPaymentSubmitted
              ? (isDark ? '#064e3b' : '#ecfdf5')
              : (isDark ? '#451a03' : '#fffbeb'),
            borderWidth: 1,
            borderColor: isPaymentSubmitted
              ? (isDark ? '#059669' : '#10b981')
              : (isDark ? '#b45309' : '#f59e0b'),
            flexDirection: 'row',
            alignItems: 'center',
            gap: 12,
          }}
        >
          <Lucide
            name={isPaymentSubmitted ? 'check-circle' : 'clock'}
            size={22}
            color={isPaymentSubmitted ? (isDark ? '#34d399' : '#059669') : (isDark ? '#fbbf24' : '#d97706')}
          />
          <View style={{ flex: 1 }}>
            <Text
              style={{
                fontFamily: TYPOGRAPHY.fonts.primary,
                fontSize: 13,
                fontWeight: TYPOGRAPHY.weights.bold,
                color: isPaymentSubmitted
                  ? (isDark ? '#d1fae5' : '#065f46')
                  : (isDark ? '#fde68a' : '#92400e'),
              }}
            >
              {isPaymentSubmitted ? 'Payment Submitted' : 'Awaiting Client Payment'}
            </Text>
            <Text
              style={{
                fontFamily: TYPOGRAPHY.fonts.primary,
                fontSize: 12,
                color: isPaymentSubmitted
                  ? (isDark ? '#a7f3d0' : '#047857')
                  : (isDark ? '#fde68a' : '#b45309'),
                marginTop: 2,
                lineHeight: 16,
              }}
            >
              {isPaymentSubmitted
                ? 'Payment reference submitted. Ready for Cashier OR issuance.'
                : 'No online payment submitted yet. Walk-in cash/check payments can still be collected via "Issue Official Receipt".'}
            </Text>

            {Boolean(effectiveOpNumber) && (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginTop: 6 }}>
                {editingOpNumber ? (
                  <View style={styles.inlineEditRow}>
                    <TextInput
                      style={[styles.inlineEditInput, { minWidth: 160, color: isDark ? colors.neutral[100] : colors.neutral[900] }]}
                      value={opNumberDraft}
                      onChangeText={setOpNumberDraft}
                      autoFocus
                      placeholder="Enter OP Number"
                      placeholderTextColor={isDark ? colors.neutral[500] : colors.neutral[400]}
                    />
                    <Pressable
                      disabled={isSavingOpNumber}
                      onPress={async () => {
                        const targetOpId =
                          app.payment.orderOfPaymentId ||
                          (app.opsList && app.opsList.length > 0 ? app.opsList[0]?.id : undefined) ||
                          app.soaId ||
                          app.statementOfAccountId ||
                          app.id;
                        const cleanNumber = opNumberDraft.trim();
                        if (!cleanNumber) {
                          toast.error("OP number cannot be empty.");
                          return;
                        }
                        setIsSavingOpNumber(true);
                        const [res, err] = await applicationService.updateOpNumber(
                          targetOpId,
                          cleanNumber,
                          undefined,
                          {
                            applicationId: app.id,
                            statementOfAccountId: app.soaId || app.statementOfAccountId || app.soasList?.[0]?.id,
                          }
                        );
                        setIsSavingOpNumber(false);
                        if (err !== null || !res?.succeeded) {
                          toast.error(err || res?.message || "Failed to update OP number.");
                          return;
                        }
                        setEditingOpNumber(false);
                        updateApplication(app.id, {
                          payment: { ...app.payment, opNumber: cleanNumber },
                        });
                        toast.success("Order of Payment number updated.");
                        void mutateApplications(app.id);
                      }}
                    >
                      <Text style={[styles.inlineEditSave, { color: isDark ? colors.brand[400] : colors.brand[700] }]}>
                        {isSavingOpNumber ? "Saving..." : "Save"}
                      </Text>
                    </Pressable>
                    <Pressable onPress={() => setEditingOpNumber(false)}>
                      <Text style={[styles.inlineEditSave, { color: colors.textMuted, marginLeft: 4 }]}>Cancel</Text>
                    </Pressable>
                  </View>
                ) : (
                  <>
                    <Text
                      style={{
                        fontFamily: TYPOGRAPHY.fonts.mono,
                        fontSize: 12,
                        fontWeight: '700',
                        color: isPaymentSubmitted
                          ? (isDark ? '#d1fae5' : '#065f46')
                          : (isDark ? '#fde68a' : '#92400e'),
                      }}
                    >
                      OP #: {effectiveOpNumber}
                    </Text>
                    {allowManualOpNumber && (
                      <Pressable
                        onPress={() => {
                          setOpNumberDraft(effectiveOpNumber);
                          setEditingOpNumber(true);
                        }}
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: 4,
                          paddingHorizontal: 6,
                          paddingVertical: 2,
                          borderRadius: RADIUS.xs,
                          borderWidth: 1,
                          borderColor: isDark ? '#fbbf24' : '#d97706',
                          backgroundColor: isDark ? colors.neutral[800] : COLORS.neutral.white,
                        }}
                      >
                        <Lucide name="edit-2" size={10} color={isDark ? '#fbbf24' : '#b45309'} />
                        <Text style={{ fontSize: 10, fontWeight: '700', color: isDark ? '#fbbf24' : '#b45309' }}>
                          EDIT OP #
                        </Text>
                      </Pressable>
                    )}
                  </>
                )}
              </View>
            )}
          </View>
        </View>
      )}
      {isIndividualMode && app.opsList && app.opsList.length > 0 && (
        <View
          style={{
            marginTop: SPACING[12],
            padding: SPACING[12],
            borderRadius: RADIUS.card,
            backgroundColor: isDark ? colors.neutral[900] : colors.neutral[50],
            borderWidth: 1,
            borderColor: isDark ? colors.neutral[700] : colors.neutral[200],
            gap: 8,
          }}
        >
          <Text style={{ fontSize: 12, fontWeight: '700', color: isDark ? colors.neutral[200] : colors.neutral[800] }}>
            Individual Orders of Payment ({app.opsList.length})
          </Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {app.opsList.map((opRec, idx) => {
              const matchedApp = app.applicantsList?.find((a) => a.id === opRec.applicantId);
              const matchedSoa = app.soasList?.find((s) => s.id === opRec.statementOfAccountId);
              const displayName = matchedApp?.name || matchedSoa?.issuedToName || `Applicant #${idx + 1}`;
              return (
                <View
                  key={opRec.id}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 6,
                    paddingHorizontal: 10,
                    paddingVertical: 6,
                    borderRadius: RADIUS.sm,
                    borderWidth: 1,
                    borderColor: isDark ? colors.neutral[700] : colors.neutral[300],
                    backgroundColor: isDark ? colors.neutral[800] : COLORS.neutral.white,
                  }}
                >
                  <Lucide name="file-text" size={12} color={isDark ? colors.brand[400] : colors.brand[600]} />
                  <Text style={{ fontSize: 12, fontWeight: '600', color: isDark ? colors.neutral[200] : colors.neutral[800] }}>
                    {displayName} • {opRec.opNumber} (₱{(opRec.amountDue || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })})
                  </Text>
                </View>
              );
            })}
          </View>
        </View>
      )}
    </View>
  );
}
