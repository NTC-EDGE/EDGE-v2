import React, { useState } from "react";
import {
  Image,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from "react-native";
import { useAuth } from "@clerk/expo";
import { Icon, TYPOGRAPHY } from "@edge/ui";
import { DocumentVerificationDto, usePublicSystemConfig } from "@edge/api";
import { useVerifyDocument } from "./hooks/useVerifyDocument";
import { VerifyDocumentForm } from "./forms/VerifyDocumentForm";

interface VerifyDocumentScreenProps {
  route?: {
    params?: {
      code?: string;
    };
  };
}

function formatDisplayDate(iso?: string | null): string {
  if (iso === undefined || iso === null || iso.trim().length === 0) {
    return "N/A";
  }
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) {
    return iso;
  }
  return d.toLocaleDateString("en-PH", {
    month: "long",
    day: "numeric",
    year: "numeric",
  });
}

function formatAmount(amount?: number | null): string | null {
  if (typeof amount !== "number" || !Number.isFinite(amount)) {
    return null;
  }
  return `PHP ${amount.toLocaleString("en-PH", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function getStatusPalette(result: DocumentVerificationDto): {
  bg: string;
  border: string;
  text: string;
  badgeBg: string;
  label: string;
  iconName: "check-circle" | "alert-triangle" | "x-circle" | "clock";
} {
  const status = result.status.toLowerCase();
  if (status === "valid" && result.isValid) {
    return {
      bg: "#ECFDF5",
      border: "#A7F3D0",
      text: "#065F46",
      badgeBg: "#059669",
      label: "AUTHENTIC & VALID",
      iconName: "check-circle",
    };
  }
  if (status === "pending") {
    return {
      bg: "#EFF6FF",
      border: "#BFDBFE",
      text: "#1E40AF",
      badgeBg: "#2563EB",
      label: "AUTHENTIC — PENDING PAYMENT",
      iconName: "clock",
    };
  }
  if (status === "expired") {
    return {
      bg: "#FFFBEB",
      border: "#FDE68A",
      text: "#92400E",
      badgeBg: "#D97706",
      label: "DOCUMENT EXPIRED",
      iconName: "alert-triangle",
    };
  }
  if (status === "cancelled" || status === "void") {
    return {
      bg: "#FEF2F2",
      border: "#FECACA",
      text: "#991B1B",
      badgeBg: "#DC2626",
      label: "CANCELLED / VOID",
      iconName: "x-circle",
    };
  }
  return {
    bg: "#FEF2F2",
    border: "#FECACA",
    text: "#991B1B",
    badgeBg: "#B91C1C",
    label: "RECORD NOT FOUND",
    iconName: "x-circle",
  };
}

export function VerifyDocumentScreen({ route }: VerifyDocumentScreenProps) {
  const { width } = useWindowDimensions();
  const isCompact = width < 520;
  const { isSignedIn } = useAuth();
  const { config: publicConfig } = usePublicSystemConfig();
  const [leftSealFailed, setLeftSealFailed] = useState(false);
  const [agencySealFailed, setAgencySealFailed] = useState(false);

  const initialParamCode =
    typeof route?.params?.code === "string" ? route.params.code : undefined;

  const {
    codeInput,
    setCodeInput,
    validationError,
    networkError,
    isLoading,
    result,
    handleSubmit,
    handleReset,
  } = useVerifyDocument(initialParamCode);

  const navigateHome = () => {
    if (Platform.OS === "web" && typeof window !== "undefined") {
      window.location.assign(isSignedIn ? "/services" : "/");
    }
  };

  const palette = result !== null ? getStatusPalette(result) : null;
  const formattedAmount = result !== null ? formatAmount(result.amount) : null;

  return (
    <ScrollView
      style={styles.pageScroll}
      contentContainerStyle={styles.pageContent}
      keyboardShouldPersistTaps="handled"
    >
      <View style={styles.mainWrapper}>
        {/* Top Agency Identity Header */}
        <View style={styles.agencyHeader}>
          <View style={styles.sealSlot}>
            {!leftSealFailed && (
              <Image
                source={{ uri: publicConfig.reportLogos.leftSealUrl }}
                style={styles.sealImage}
                resizeMode="contain"
                onError={() => setLeftSealFailed(true)}
              />
            )}
          </View>

          <View style={styles.agencyTitleBlock}>
            <Text style={styles.republicText}>REPUBLIC OF THE PHILIPPINES</Text>
            <Text style={[styles.agencyName, isCompact && styles.agencyNameCompact]}>
              National Telecommunications Commission
            </Text>
            <Text style={styles.portalTag}>OFFICIAL DOCUMENT AUTHENTICITY VERIFIER</Text>
          </View>

          <View style={styles.sealSlot}>
            {!agencySealFailed && (
              <Image
                source={{ uri: publicConfig.reportLogos.agencySealUrl }}
                style={styles.sealImage}
                resizeMode="contain"
                onError={() => setAgencySealFailed(true)}
              />
            )}
          </View>
        </View>

        {/* Main Card */}
        <View style={styles.card}>
          <View style={styles.cardIntro}>
            <View style={styles.shieldBadge}>
              <Icon name="shield" size={16} color="#1D4ED8" />
              <Text style={styles.shieldBadgeText}>NTC EDGE Public Verification</Text>
            </View>
            <Text style={styles.cardTitle}>Verify License, Certificate, Permit, or Receipt</Text>
            <Text style={styles.cardSubtitle}>
              Scan the QR code printed on any official NTC accountable form or enter its verification or control number below to confirm authenticity in real time.
            </Text>
          </View>

          <VerifyDocumentForm
            codeInput={codeInput}
            onChangeCode={setCodeInput}
            validationError={validationError}
            isLoading={isLoading}
            onSubmit={handleSubmit}
            onReset={handleReset}
            hasResult={result !== null}
          />

          {networkError !== null && (
            <View style={styles.errorBanner}>
              <Icon name="alert-circle" size={18} color="#B91C1C" />
              <Text style={styles.errorBannerText}>{networkError}</Text>
            </View>
          )}

          {result !== null && palette !== null && (
            <View
              style={[
                styles.resultCard,
                { backgroundColor: palette.bg, borderColor: palette.border },
              ]}
            >
              <View style={styles.resultHeaderRow}>
                <View style={[styles.statusPill, { backgroundColor: palette.badgeBg }]}>
                  <Icon name={palette.iconName} size={15} color="#FFFFFF" />
                  <Text style={styles.statusPillText}>{palette.label}</Text>
                </View>
                <Text style={styles.verifiedAtText}>
                  Checked {formatDisplayDate(result.verifiedAtUtc)}
                </Text>
              </View>

              <Text style={[styles.statusMessageText, { color: palette.text }]}>
                {result.statusMessage}
              </Text>

              {result.status.toLowerCase() !== "notfound" && (
                <View style={styles.detailsGrid}>
                  <DetailRow label="Document Type" value={result.documentType} />
                  <DetailRow label="Verification Code" value={result.verificationCode} mono />
                  {result.granteeName !== undefined &&
                    result.granteeName !== null &&
                    result.granteeName.trim().length > 0 && (
                      <DetailRow label="Grantee / Payor" value={result.granteeName} />
                    )}
                  {result.licenseNumber !== undefined &&
                    result.licenseNumber !== null &&
                    result.licenseNumber.trim().length > 0 && (
                      <DetailRow label="License / Permit No." value={result.licenseNumber} mono />
                    )}
                  {result.controlNumber !== undefined &&
                    result.controlNumber !== null &&
                    result.controlNumber.trim().length > 0 && (
                      <DetailRow label="Control / Form No." value={result.controlNumber} mono />
                    )}
                  {result.callSign !== undefined &&
                    result.callSign !== null &&
                    result.callSign.trim().length > 0 && (
                      <DetailRow label="Call Sign" value={result.callSign} mono />
                    )}
                  {result.stationClass !== undefined &&
                    result.stationClass !== null &&
                    result.stationClass.trim().length > 0 && (
                      <DetailRow label="Station Class" value={result.stationClass} />
                    )}
                  {result.issuingOffice !== undefined &&
                    result.issuingOffice !== null &&
                    result.issuingOffice.trim().length > 0 && (
                      <DetailRow label="Issuing Office" value={result.issuingOffice} />
                    )}
                  {result.issueDate !== undefined && result.issueDate !== null && (
                    <DetailRow label="Date Issued" value={formatDisplayDate(result.issueDate)} />
                  )}
                  {result.expiryDate !== undefined && result.expiryDate !== null && (
                    <DetailRow
                      label={
                        result.documentCategory === "StatementOfAccount"
                          ? "Payment Due Date"
                          : "Valid Until"
                      }
                      value={formatDisplayDate(result.expiryDate)}
                    />
                  )}
                  {result.officialReceiptNumber !== undefined &&
                    result.officialReceiptNumber !== null &&
                    result.officialReceiptNumber.trim().length > 0 && (
                      <DetailRow
                        label="Official Receipt No."
                        value={result.officialReceiptNumber}
                        mono
                      />
                    )}
                  {formattedAmount !== null && (
                    <DetailRow label="Assessed / Paid Amount" value={formattedAmount} />
                  )}
                </View>
              )}
            </View>
          )}

          {/* Privacy Notice & Navigation Footer */}
          <View style={styles.footerRow}>
            <Text style={styles.privacyNote}>
              In compliance with RA 10173 (Data Privacy Act of 2012), personal contact details and residential addresses are intentionally excluded from public verification results.
            </Text>

            {Platform.OS === "web" && (
              <TouchableOpacity
                onPress={navigateHome}
                style={styles.backLinkBtn}
                activeOpacity={0.75}
              >
                <Icon name="arrow-left" size={14} color="#1D4ED8" />
                <Text style={styles.backLinkText}>
                  {isSignedIn ? "Return to Client Portal" : "Go to NTC EDGE Portal"}
                </Text>
              </TouchableOpacity>
            )}
          </View>
        </View>
      </View>
    </ScrollView>
  );
}

interface DetailRowProps {
  label: string;
  value: string;
  mono?: boolean;
}

function DetailRow({ label, value, mono = false }: DetailRowProps) {
  return (
    <View style={styles.detailRow}>
      <Text style={styles.detailLabel}>{label}</Text>
      <Text style={[styles.detailValue, mono && styles.detailValueMono]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  pageScroll: {
    flex: 1,
    backgroundColor: "#0F2C59",
  },
  pageContent: {
    flexGrow: 1,
    paddingHorizontal: 16,
    paddingVertical: 28,
    alignItems: "center",
  },
  mainWrapper: {
    width: "100%",
    maxWidth: 680,
    alignSelf: "center",
    gap: 18,
  },
  agencyHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: "rgba(255, 255, 255, 0.08)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.16)",
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 14,
    gap: 10,
  },
  sealSlot: {
    width: 52,
    height: 52,
    borderRadius: 10,
    backgroundColor: "rgba(255, 255, 255, 0.94)",
    alignItems: "center",
    justifyContent: "center",
    padding: 4,
  },
  sealImage: {
    width: 44,
    height: 44,
  },
  agencyTitleBlock: {
    flex: 1,
    alignItems: "center",
  },
  republicText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 10,
    fontWeight: "600",
    color: "#CBD5E1",
    letterSpacing: 0.8,
    textAlign: "center",
  },
  agencyName: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 16,
    fontWeight: "800",
    color: "#FFFFFF",
    textAlign: "center",
    marginTop: 2,
  },
  agencyNameCompact: {
    fontSize: 13.5,
  },
  portalTag: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 10,
    fontWeight: "700",
    color: "#93C5FD",
    letterSpacing: 0.6,
    textAlign: "center",
    marginTop: 3,
  },
  card: {
    width: "100%",
    backgroundColor: "#FFFFFF",
    borderRadius: 18,
    padding: 22,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    gap: 18,
  },
  cardIntro: {
    gap: 6,
  },
  shieldBadge: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: "#EFF6FF",
    borderWidth: 1,
    borderColor: "#BFDBFE",
    marginBottom: 4,
  },
  shieldBadgeText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    fontWeight: "700",
    color: "#1D4ED8",
  },
  cardTitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 20,
    fontWeight: "800",
    color: "#0F172A",
  },
  cardSubtitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13.5,
    lineHeight: 20,
    color: "#475569",
  },
  errorBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    padding: 12,
    borderRadius: 12,
    backgroundColor: "#FEF2F2",
    borderWidth: 1,
    borderColor: "#FECACA",
  },
  errorBannerText: {
    flex: 1,
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    color: "#991B1B",
    lineHeight: 18,
  },
  resultCard: {
    borderWidth: 1.5,
    borderRadius: 14,
    padding: 16,
    gap: 12,
  },
  resultHeaderRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  statusPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
  },
  statusPillText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11.5,
    fontWeight: "800",
    color: "#FFFFFF",
    letterSpacing: 0.5,
  },
  verifiedAtText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11.5,
    color: "#475569",
  },
  statusMessageText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13.5,
    fontWeight: "600",
    lineHeight: 20,
  },
  detailsGrid: {
    backgroundColor: "#FFFFFF",
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    paddingHorizontal: 14,
    paddingVertical: 6,
  },
  detailRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: "#F1F5F9",
    gap: 6,
  },
  detailLabel: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    fontWeight: "600",
    color: "#64748B",
  },
  detailValue: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    fontWeight: "700",
    color: "#0F172A",
    textAlign: "right",
  },
  detailValueMono: {
    fontFamily: Platform.OS === "ios" ? "Menlo" : "monospace",
  },
  footerRow: {
    borderTopWidth: 1,
    borderTopColor: "#F1F5F9",
    paddingTop: 14,
    gap: 12,
  },
  privacyNote: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11.5,
    lineHeight: 17,
    color: "#64748B",
  },
  backLinkBtn: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 6,
    paddingVertical: 4,
  },
  backLinkText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    fontWeight: "700",
    color: "#1D4ED8",
  },
});
