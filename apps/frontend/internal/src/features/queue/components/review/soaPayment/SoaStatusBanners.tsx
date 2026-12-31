import React from "react";
import { View, Text } from "react-native";
import { useTheme, RADIUS, TYPOGRAPHY, Icon as Lucide } from "@edge/ui";

interface SoaStatusBannersProps {
  isEvaluating?: boolean;
  isForAccountant: boolean;
  isReturnedForOp?: boolean;
  isPendingPayment: boolean;
  isPaymentSubmitted: boolean;
  isSoaReturned: boolean;
  isAssessmentOnly?: boolean;
  note?: string;
}

export function SoaStatusBanners({
  isEvaluating = false,
  isForAccountant,
  isReturnedForOp = false,
  isPendingPayment,
  isPaymentSubmitted,
  isSoaReturned,
  isAssessmentOnly = false,
  note,
}: SoaStatusBannersProps) {
  const { colors, isDark } = useTheme();

  return (
    <>
      {/* Evaluator SOA Generated — Pending Approve & Forward Banner */}
      {isEvaluating && !isSoaReturned && !isAssessmentOnly && (
        <View
          style={{
            padding: 12,
            borderRadius: RADIUS.sm,
            backgroundColor: isDark ? '#064e3b' : '#ecfdf5',
            borderColor: isDark ? '#059669' : '#6ee7b7',
            borderWidth: 1,
            marginBottom: 12,
            flexDirection: 'row',
            gap: 10,
            alignItems: 'center',
          }}
        >
          <Lucide name="check-circle" size={18} color={isDark ? '#34d399' : '#059669'} />
          <Text style={{ flex: 1, fontSize: 12, color: isDark ? '#d1fae5' : '#065f46', fontFamily: TYPOGRAPHY.fonts.primary, lineHeight: 18 }}>
            <Text style={{ fontWeight: '700' }}>Statement of Account Generated (Awaiting Evaluator Approval):</Text> Review the billing particulars below. You can still edit or recalculate the SOA if needed. When ready, click <Text style={{ fontWeight: '700' }}>Approve &amp; Forward</Text> in the bottom action bar to formally approve the evaluation and forward the application to the Accountant.
          </Text>
        </View>
      )}
      {/* Assessment Only Banner */}
      {isAssessmentOnly && (
        <View
          style={{
            padding: 12,
            borderRadius: RADIUS.sm,
            backgroundColor: isDark ? '#2e1065' : '#faf5ff',
            borderColor: isDark ? '#7e22ce' : '#d8b4fe',
            borderWidth: 1,
            marginBottom: 12,
            flexDirection: 'row',
            gap: 10,
            alignItems: 'center',
          }}
        >
          <Lucide name="search" size={18} color={isDark ? '#c084fc' : '#7c3aed'} />
          <Text style={{ flex: 1, fontSize: 12, color: isDark ? '#f3e8ff' : '#581c87', fontFamily: TYPOGRAPHY.fonts.primary, lineHeight: 18 }}>
            <Text style={{ fontWeight: '700' }}>Filing Mode: For Assessment Only.</Text> This applicant requested a fee assessment and SOA estimation. Approving will release the official Statement of Account directly to the applicant and complete the application. No Order of Payment or Accountant review is required.
          </Text>
        </View>
      )}

      {/* Accountant Verification Banner */}
      {isForAccountant && !isReturnedForOp && (
        <View
          style={{
            padding: 12,
            borderRadius: RADIUS.sm,
            backgroundColor: isDark ? '#1e1b4b' : '#eef2ff',
            borderColor: isDark ? '#4338ca' : '#c7d2fe',
            borderWidth: 1,
            marginBottom: 12,
            flexDirection: 'row',
            gap: 10,
            alignItems: 'center',
          }}
        >
          <Lucide name="file-text" size={18} color={isDark ? '#a5b4fc' : '#4f46e5'} />
          <Text style={{ flex: 1, fontSize: 12, color: isDark ? '#e0e7ff' : '#3730a3', fontFamily: TYPOGRAPHY.fonts.primary, lineHeight: 18 }}>
            <Text style={{ fontWeight: '700' }}>SOA Status: FOR Order of Payment.</Text> Evaluator approved the assessment. Order of Payment is ready for review. Click <Text style={{ fontWeight: '700' }}>Approve &amp; Issue OP</Text> to issue Order of Payment, or <Text style={{ fontWeight: '700' }}>Return</Text> if corrections are needed.
          </Text>
        </View>
      )}

      {/* Returned for OP Banner (Cashier -> Accountant) */}
      {isReturnedForOp && (
        <View
          style={{
            padding: 12,
            borderRadius: RADIUS.sm,
            backgroundColor: isDark ? '#2e1065' : '#f5f3ff',
            borderColor: isDark ? '#7c3aed' : '#c4b5fd',
            borderWidth: 1,
            marginBottom: 12,
            flexDirection: 'row',
            gap: 10,
            alignItems: 'center',
          }}
        >
          <Lucide name="rotate-ccw" size={18} color={isDark ? '#c4b5fd' : '#7c3aed'} />
          <Text style={{ flex: 1, fontSize: 12, color: isDark ? '#ede9fe' : '#5b21b6', fontFamily: TYPOGRAPHY.fonts.primary, lineHeight: 18 }}>
            <Text style={{ fontWeight: '700' }}>Returned for OP:</Text> {note || 'Cashier returned this Order of Payment for revision.'} Review and re-issue the OP, or return to Evaluator if SOA changes are needed.
          </Text>
        </View>
      )}

      {/* Cashier Payment Status Banner */}
      {isPendingPayment && isPaymentSubmitted && (
        <View
          style={{
            padding: 12,
            borderRadius: RADIUS.sm,
            backgroundColor: isDark ? '#064e3b' : '#ecfdf5',
            borderColor: isDark ? '#059669' : '#10b981',
            borderWidth: 1,
            marginBottom: 12,
            flexDirection: 'row',
            gap: 10,
            alignItems: 'center',
          }}
        >
          <Lucide name="check-circle" size={18} color={isDark ? '#34d399' : '#059669'} />
          <Text style={{ flex: 1, fontSize: 12, color: isDark ? '#d1fae5' : '#065f46', fontFamily: TYPOGRAPHY.fonts.primary, lineHeight: 18 }}>
            <Text style={{ fontWeight: '700' }}>Payment Submitted:</Text> Client submitted payment reference. Ready for Cashier OR issuance.
          </Text>
        </View>
      )}

      {isPendingPayment && !isPaymentSubmitted && (
        <View
          style={{
            padding: 12,
            borderRadius: RADIUS.sm,
            backgroundColor: isDark ? '#451a03' : '#fffbeb',
            borderColor: isDark ? '#b45309' : '#f59e0b',
            borderWidth: 1,
            marginBottom: 12,
            flexDirection: 'row',
            gap: 10,
            alignItems: 'center',
          }}
        >
          <Lucide name="clock" size={18} color={isDark ? '#fbbf24' : '#d97706'} />
          <Text style={{ flex: 1, fontSize: 12, color: isDark ? '#fde68a' : '#92400e', fontFamily: TYPOGRAPHY.fonts.primary, lineHeight: 18 }}>
            <Text style={{ fontWeight: '700' }}>Awaiting Client Payment:</Text> No online payment reference has been submitted yet. For walk-in cash or check payments, the Cashier may click <Text style={{ fontWeight: '700' }}>Issue Official Receipt</Text> in the bottom bar to collect payment.
          </Text>
        </View>
      )}

      {/* Returned from Accountant Alert */}
      {isSoaReturned && (
        <View
          style={{
            padding: 12,
            borderRadius: RADIUS.sm,
            backgroundColor: isDark ? '#451a03' : '#fef3c7',
            borderColor: isDark ? '#b45309' : '#f59e0b',
            borderWidth: 1,
            marginBottom: 12,
            flexDirection: 'row',
            gap: 10,
            alignItems: 'center',
          }}
        >
          <Lucide name="alert-triangle" size={18} color={isDark ? '#fbbf24' : '#d97706'} />
          <Text style={{ flex: 1, fontSize: 12, color: isDark ? '#fde68a' : '#92400e', fontFamily: TYPOGRAPHY.fonts.primary, lineHeight: 18 }}>
            <Text style={{ fontWeight: '700' }}>Returned for Evaluation:</Text> {note || 'Review findings and adjust calculations.'} Click <Text style={{ fontWeight: '700' }}>Edit SOA</Text> to revise and re-forward.
          </Text>
        </View>
      )}
    </>
  );
}
