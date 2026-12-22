import React from 'react';
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import {
  COLORS,
  EdgeCircleSpinner,
  Icon as Lucide,
  RADIUS,
  SHADOWS,
  SPACING,
  TYPOGRAPHY,
  useTheme,
} from '@edge/ui';
import type { InternalLicenseVerificationItemDto } from '@edge/api';
import { useLicenseVerification } from '../hooks/useLicenseVerification';
import { LicenseVerificationSearchForm } from '../forms/LicenseVerificationSearchForm';
import {
  LicenseVerificationCompareContext,
  VERIFICATION_PAGE_SIZES,
} from '../schemas/licenseVerificationSchema';

export interface LicenseVerificationContentProps {
  initialQuery?: string;
  autoSearchInitial?: boolean;
  isActive?: boolean;
  compareContext?: LicenseVerificationCompareContext | null;
  compactMode?: boolean;
}

function formatDate(iso?: string | null): string {
  if (typeof iso !== 'string' || iso.trim().length === 0) return '—';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleDateString('en-US', {
    month: 'short',
    day: '2-digit',
    year: 'numeric',
  });
}

function formatExpiryDelta(daysUntilExpiry?: number | null): string | null {
  if (typeof daysUntilExpiry !== 'number' || !Number.isFinite(daysUntilExpiry)) return null;
  if (daysUntilExpiry < 0) {
    const overdueDays = Math.abs(daysUntilExpiry);
    if (overdueDays >= 365) {
      const years = Math.floor(overdueDays / 365);
      const months = Math.floor((overdueDays % 365) / 30);
      return months > 0 ? `Expired ${years}y ${months}m ago` : `Expired ${years}y ago`;
    }
    if (overdueDays >= 30) {
      const months = Math.floor(overdueDays / 30);
      return `Expired ${months}m ago`;
    }
    return `Expired ${overdueDays}d ago`;
  }
  if (daysUntilExpiry === 0) return 'Expires today';
  if (daysUntilExpiry <= 60) return `Expires in ${daysUntilExpiry}d`;
  return null;
}

function normalizeCompare(value?: string | null): string {
  if (typeof value !== 'string') return '';
  return value.replace(/[^a-z0-9]/gi, '').toLowerCase();
}

interface StatusPalette {
  label: string;
  shortLabel: string;
  icon: 'check-circle' | 'clock' | 'x-circle';
  bg: string;
  border: string;
  text: string;
}

function getStatusPalette(status: string, isDark: boolean): StatusPalette {
  const lower = status.toLowerCase();
  if (lower === 'valid') {
    return {
      label: 'Authentic • Valid',
      shortLabel: 'Valid',
      icon: 'check-circle',
      bg: isDark ? 'rgba(16, 185, 129, 0.16)' : '#ECFDF5',
      border: isDark ? 'rgba(16, 185, 129, 0.4)' : '#A7F3D0',
      text: isDark ? '#6EE7B7' : '#047857',
    };
  }
  if (lower === 'expired') {
    return {
      label: 'Authentic • Expired',
      shortLabel: 'Expired',
      icon: 'clock',
      bg: isDark ? 'rgba(245, 158, 11, 0.16)' : '#FFFBEB',
      border: isDark ? 'rgba(245, 158, 11, 0.4)' : '#FDE68A',
      text: isDark ? '#FCD34D' : '#B45309',
    };
  }
  return {
    label: 'Cancelled / Void',
    shortLabel: 'Cancelled',
    icon: 'x-circle',
    bg: isDark ? 'rgba(239, 68, 68, 0.16)' : '#FEF2F2',
    border: isDark ? 'rgba(239, 68, 68, 0.4)' : '#FECACA',
    text: isDark ? '#FCA5A5' : '#B91C1C',
  };
}

interface CompareRow {
  label: string;
  submitted: string;
  official: string;
  matches: boolean;
}

function resolvePrimaryNumberLabel(item: InternalLicenseVerificationItemDto): string {
  if (typeof item.primaryNumberLabel === 'string' && item.primaryNumberLabel.trim().length > 0) {
    return item.primaryNumberLabel.trim();
  }
  const lower = item.documentType.trim().toLowerCase();
  if (lower.includes('admission')) return 'Admission Slip No.';
  if (lower.includes('accreditation')) return 'Accreditation No.';
  if (lower.includes('permit')) return 'Permit No.';
  if (lower.includes('certificate')) return 'Certificate No.';
  if (lower.includes('license')) return 'License No.';
  return 'Control No.';
}

function isRadioAuthorization(item: InternalLicenseVerificationItemDto): boolean {
  const combined = `${item.documentType} ${item.serviceName ?? ''} ${item.serviceCategory ?? ''}`.toLowerCase();
  if (combined.includes('admission') || combined.includes('accreditation')) return false;
  return (
    combined.includes('radio') ||
    combined.includes('amateur') ||
    combined.includes('station') ||
    combined.includes('broadcast') ||
    combined.includes('license') ||
    (typeof item.callSign === 'string' && item.callSign.trim().length > 0) ||
    (typeof item.frequencyBand === 'string' && item.frequencyBand.trim().length > 0)
  );
}

function buildCompareRows(
  item: InternalLicenseVerificationItemDto,
  compare?: LicenseVerificationCompareContext | null
): CompareRow[] {
  if (compare === null || compare === undefined) return [];
  const rows: CompareRow[] = [];

  if (typeof compare.applicantName === 'string' && compare.applicantName.trim().length > 0) {
    const subNorm = normalizeCompare(compare.applicantName);
    const offNorm = normalizeCompare(item.granteeName);
    rows.push({
      label: 'Grantee / Applicant',
      submitted: compare.applicantName.trim(),
      official: item.granteeName,
      matches:
        subNorm.length > 0 &&
        offNorm.length > 0 &&
        (subNorm === offNorm || offNorm.includes(subNorm) || subNorm.includes(offNorm)),
    });
  }

  const submittedNumber = compare.licenseNumber?.trim() || compare.permitNumber?.trim() || '';
  if (submittedNumber.length > 0) {
    const officialNumber = item.licenseNumber?.trim() || item.formNumber;
    const subNorm = normalizeCompare(submittedNumber);
    const matchesLicense = subNorm === normalizeCompare(item.licenseNumber);
    const matchesForm = subNorm === normalizeCompare(item.formNumber);
    rows.push({
      label: resolvePrimaryNumberLabel(item),
      submitted: submittedNumber,
      official: officialNumber,
      matches: matchesLicense || matchesForm,
    });
  }

  if (typeof compare.callSign === 'string' && compare.callSign.trim().length > 0) {
    const officialCallSign = item.callSign?.trim() || '—';
    rows.push({
      label: 'Call Sign',
      submitted: compare.callSign.trim().toUpperCase(),
      official: officialCallSign,
      matches: normalizeCompare(compare.callSign) === normalizeCompare(item.callSign),
    });
  }

  return rows;
}

export function LicenseVerificationContent({
  initialQuery = '',
  autoSearchInitial = false,
  isActive = true,
  compareContext = null,
  compactMode = false,
}: LicenseVerificationContentProps) {
  const { colors, isDark } = useTheme();
  const { width } = useWindowDimensions();
  const isWide = width >= 980 && !compactMode;

  const state = useLicenseVerification({
    initialQuery,
    autoSearchInitial,
    isActive,
  });

  const surfaceBg = isDark ? colors.neutral[900] : COLORS.neutral.white;
  const subtleBg = isDark ? colors.neutral[800] : '#F8FAFC';

  const handleToggleCamera = () => {
    if (state.camera.isCameraActive) {
      state.camera.stopCamera();
    } else {
      void state.camera.startCamera();
    }
  };

  const renderDetailPanel = (item: InternalLicenseVerificationItemDto) => {
    const palette = getStatusPalette(item.authenticityStatus, isDark);
    const expiryDelta = formatExpiryDelta(item.daysUntilExpiry);
    const compareRows = buildCompareRows(item, compareContext);
    const hasMismatch = compareRows.some((r) => !r.matches);

    const primaryLabel = resolvePrimaryNumberLabel(item);
    const primaryNumber = item.licenseNumber?.trim() || item.formNumber || '—';
    const hasDistinctFormNo =
      typeof item.licenseNumber === 'string' &&
      item.licenseNumber.trim().length > 0 &&
      item.formNumber.trim().length > 0 &&
      item.licenseNumber.trim().toLowerCase() !== item.formNumber.trim().toLowerCase();
    const showRadioFields = isRadioAuthorization(item);

    const detailPairs: Array<{ label: string; value: string; mono?: boolean }> = [
      { label: 'Grantee / Holder', value: item.granteeName },
      { label: 'Authorization Type', value: item.documentType },
      { label: 'Service', value: item.serviceName || '—' },
      ...(typeof item.serviceVariantName === 'string' && item.serviceVariantName.trim().length > 0
        ? [{ label: 'Application Type', value: item.serviceVariantName.trim() }]
        : []),
      { label: primaryLabel, value: primaryNumber, mono: true },
      ...(hasDistinctFormNo
        ? [{ label: 'Form / Control No.', value: item.formNumber, mono: true }]
        : []),
      ...(showRadioFields && typeof item.callSign === 'string' && item.callSign.trim().length > 0
        ? [{ label: 'Call Sign', value: item.callSign.trim(), mono: true }]
        : []),
      ...(showRadioFields && typeof item.stationClass === 'string' && item.stationClass.trim().length > 0
        ? [{ label: 'Station Class', value: item.stationClass.trim() }]
        : []),
      ...(showRadioFields && typeof item.frequencyBand === 'string' && item.frequencyBand.trim().length > 0
        ? [{ label: 'Frequency / Band', value: item.frequencyBand.trim() }]
        : []),
      { label: 'Issue Date', value: formatDate(item.issueDate) },
      {
        label: 'Expiry Date',
        value: item.expiryDate ? formatDate(item.expiryDate) : 'No Expiry / Lifetime',
      },
      { label: 'Official Receipt No.', value: item.officialReceiptNumber || '—', mono: true },
      { label: 'Verification Code', value: item.qrVerificationCode || '—', mono: true },
      { label: 'Issued By', value: item.issuedByStaffName || '—' },
      { label: 'Application Ref.', value: item.applicationReferenceNumber || '—', mono: true },
    ];

    return (
      <View
        style={[
          styles.detailCard,
          { backgroundColor: surfaceBg, borderColor: colors.border },
        ]}
      >
        {/* Authenticity Header */}
        <View
          style={[
            styles.authenticityBanner,
            { backgroundColor: palette.bg, borderColor: palette.border },
          ]}
        >
          <Lucide name={palette.icon} size={18} color={palette.text} />
          <View style={styles.authenticityTextCol}>
            <Text style={[styles.authenticityTitle, { color: palette.text }]}>
              {palette.label}
            </Text>
            <Text style={[styles.authenticitySub, { color: colors.textMuted }]}>
              {item.statusMessage}
            </Text>
          </View>
        </View>

        {/* Issuing Region / Origin Callout */}
        <View
          style={[
            styles.originCard,
            {
              backgroundColor: item.isCrossRegion
                ? isDark
                  ? 'rgba(79, 70, 229, 0.16)'
                  : '#EEF2FF'
                : subtleBg,
              borderColor: item.isCrossRegion
                ? isDark
                  ? 'rgba(129, 140, 248, 0.4)'
                  : '#C7D2FE'
                : colors.border,
            },
          ]}
        >
          <View style={styles.originRow}>
            <Lucide
              name="map-pin"
              size={15}
              color={item.isCrossRegion ? (isDark ? '#A5B4FC' : '#4338CA') : colors.brand.primary}
            />
            <View style={{ flex: 1 }}>
              <Text style={[styles.originLabel, { color: colors.textMuted }]}>
                ISSUING REGIONAL OFFICE
              </Text>
              <Text style={[styles.originValue, { color: colors.text }]}>
                {item.issuingOffice}
                {item.issuingRegionName &&
                !item.issuingOffice.toLowerCase().includes(item.issuingRegionName.toLowerCase())
                  ? ` (${item.issuingRegionName})`
                  : ''}
              </Text>
            </View>
            {item.isCrossRegion && (
              <View
                style={[
                  styles.crossRegionBadge,
                  {
                    backgroundColor: isDark ? '#312E81' : '#E0E7FF',
                    borderColor: isDark ? '#6366F1' : '#A5B4FC',
                  },
                ]}
              >
                <Text
                  style={[
                    styles.crossRegionBadgeText,
                    { color: isDark ? '#C7D2FE' : '#3730A3' },
                  ]}
                >
                  Cross-Region
                </Text>
              </View>
            )}
          </View>
          {expiryDelta !== null && (
            <Text
              style={[
                styles.expiryDeltaText,
                {
                  color:
                    typeof item.daysUntilExpiry === 'number' && item.daysUntilExpiry < 0
                      ? isDark
                        ? '#FCD34D'
                        : '#B45309'
                      : colors.textMuted,
                },
              ]}
            >
              {expiryDelta}
            </Text>
          )}
        </View>

        {/* Submitted vs Official Comparison (only when opened from an application review) */}
        {compareRows.length > 0 && (
          <View
            style={[
              styles.compareBox,
              {
                backgroundColor: hasMismatch
                  ? isDark
                    ? 'rgba(239, 68, 68, 0.12)'
                    : '#FEF2F2'
                  : isDark
                    ? 'rgba(16, 185, 129, 0.10)'
                    : '#ECFDF5',
                borderColor: hasMismatch
                  ? isDark
                    ? 'rgba(239, 68, 68, 0.35)'
                    : '#FECACA'
                  : isDark
                    ? 'rgba(16, 185, 129, 0.35)'
                    : '#A7F3D0',
              },
            ]}
          >
            <View style={styles.compareHeader}>
              <Lucide
                name={hasMismatch ? 'alert-triangle' : 'check-circle'}
                size={14}
                color={hasMismatch ? '#DC2626' : '#059669'}
              />
              <Text
                style={[
                  styles.compareTitle,
                  { color: hasMismatch ? (isDark ? '#FCA5A5' : '#991B1B') : (isDark ? '#6EE7B7' : '#065F46') },
                ]}
              >
                {hasMismatch
                  ? 'Mismatch detected against submitted application'
                  : 'Matches submitted application details'}
              </Text>
            </View>
            {compareRows.map((row) => (
              <View key={row.label} style={styles.compareRow}>
                <Text style={[styles.compareLabel, { color: colors.textMuted }]}>{row.label}</Text>
                <View style={styles.compareValues}>
                  <Text style={[styles.compareValText, { color: colors.text }]} numberOfLines={1}>
                    Submitted: {row.submitted}
                  </Text>
                  <Text
                    style={[
                      styles.compareValText,
                      {
                        color: row.matches
                          ? isDark
                            ? '#6EE7B7'
                            : '#047857'
                          : isDark
                            ? '#FCA5A5'
                            : '#B91C1C',
                        fontWeight: '700',
                      },
                    ]}
                    numberOfLines={1}
                  >
                    Official: {row.official}
                  </Text>
                </View>
              </View>
            ))}
          </View>
        )}

        {/* Official Record Details Grid */}
        <View style={styles.detailsGrid}>
          {detailPairs.map((pair) => (
            <View
              key={pair.label}
              style={[
                styles.detailCell,
                { borderColor: colors.border, backgroundColor: subtleBg },
              ]}
            >
              <Text style={[styles.detailLabel, { color: colors.textMuted }]}>{pair.label}</Text>
              <Text
                style={[
                  styles.detailValue,
                  pair.mono === true && styles.monoText,
                  { color: colors.text },
                ]}
                selectable
              >
                {pair.value}
              </Text>
            </View>
          ))}
        </View>

        {/* Renewal / Issuance Lineage Chain */}
        {item.renewalChain.length > 0 && (
          <View style={[styles.lineageSection, { borderTopColor: colors.border }]}>
            <Text style={[styles.sectionHeading, { color: colors.textMuted }]}>
              RENEWAL &amp; ISSUANCE HISTORY
            </Text>
            {item.renewalChain.map((link) => {
              const isRenewedBy = link.relationship === 'RenewedBy';
              return (
                <View
                  key={link.issuedDocumentId}
                  style={[
                    styles.lineageRow,
                    { backgroundColor: subtleBg, borderColor: colors.border },
                  ]}
                >
                  <Lucide
                    name={isRenewedBy ? 'arrow-right-circle' : 'rotate-ccw'}
                    size={14}
                    color={isRenewedBy ? '#D97706' : colors.brand.primary}
                  />
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.lineageTitle, { color: colors.text }]}>
                      {isRenewedBy ? 'Renewed / Superseded by' : 'Renewed from'}{' '}
                      {link.licenseNumber || link.formNumber}
                    </Text>
                    <Text style={[styles.lineageMeta, { color: colors.textMuted }]}>
                      {link.issuingOffice} • Issued {formatDate(link.issueDate)}
                      {link.expiryDate ? ` • Exp ${formatDate(link.expiryDate)}` : ''}
                    </Text>
                  </View>
                </View>
              );
            })}
          </View>
        )}
      </View>
    );
  };

  return (
    <View style={styles.root}>
      {/* Search & Filter Controls */}
      <View
        style={[
          styles.searchCard,
          { backgroundColor: surfaceBg, borderColor: colors.border },
        ]}
      >
        <LicenseVerificationSearchForm
          form={state.form}
          isSearching={state.isSearching}
          isCameraActive={state.camera.isCameraActive}
          isStartingCamera={state.camera.isStartingCamera}
          isScanningImage={state.isScanningImage}
          hasSearched={state.hasSearched}
          regionOptions={state.regionOptions}
          onSubmit={state.onSubmit}
          onToggleCamera={handleToggleCamera}
          onUploadQrImage={() => void state.handleUploadQrImage()}
          onSelectDocumentType={state.handleSetDocumentType}
          onSelectStatus={state.handleSetStatus}
          onSelectRegionId={state.handleSetRegionId}
          onClear={state.handleClear}
        />

        {/* Inline Scanner Status / Feedback */}
        {state.scannerFeedback !== null && (
          <View
            style={[
              styles.feedbackRow,
              {
                backgroundColor: isDark ? 'rgba(16, 185, 129, 0.14)' : '#ECFDF5',
                borderColor: isDark ? 'rgba(16, 185, 129, 0.35)' : '#A7F3D0',
              },
            ]}
          >
            <Lucide name="check-circle" size={14} color="#059669" />
            <Text style={[styles.feedbackText, { color: isDark ? '#6EE7B7' : '#065F46' }]}>
              {state.scannerFeedback}
            </Text>
          </View>
        )}

        {state.camera.cameraStatusMessage !== null && (
          <View
            style={[
              styles.feedbackRow,
              {
                backgroundColor: isDark ? 'rgba(245, 158, 11, 0.14)' : '#FFFBEB',
                borderColor: isDark ? 'rgba(245, 158, 11, 0.35)' : '#FDE68A',
              },
            ]}
          >
            <Lucide name="alert-circle" size={14} color="#D97706" />
            <Text style={[styles.feedbackText, { color: isDark ? '#FCD34D' : '#92400E' }]}>
              {state.camera.cameraStatusMessage}
            </Text>
          </View>
        )}

        {/* Live Web Camera QR Viewport */}
        {Platform.OS === 'web' && state.camera.isCameraActive && (
          <View
            style={[
              styles.cameraBox,
              {
                backgroundColor: '#0F172A',
                borderColor: state.camera.isQrDetectedFlash ? '#22C55E' : colors.border,
              },
            ]}
          >
            <View style={styles.cameraTopBar}>
              <Text style={styles.cameraLabel}>Point camera at document QR code</Text>
              <View style={styles.cameraControls}>
                {state.camera.availableCameras.length > 1 && (
                  <Pressable
                    onPress={() => {
                      void state.camera.switchCamera();
                    }}
                    style={styles.cameraSwitchBtn}
                  >
                    <Lucide name="refresh-cw" size={12} color="#FFFFFF" />
                    <Text style={styles.cameraSwitchText}>Switch</Text>
                  </Pressable>
                )}
                <Pressable onPress={state.camera.stopCamera} style={styles.cameraCloseBtn}>
                  <Lucide name="x" size={14} color="#FFFFFF" />
                </Pressable>
              </View>
            </View>
            <View nativeID={state.cameraHostId} style={styles.cameraViewport} />
          </View>
        )}
      </View>

      {/* Error State */}
      {state.searchError !== null && (
        <View
          style={[
            styles.errorBanner,
            {
              backgroundColor: isDark ? 'rgba(239, 68, 68, 0.14)' : '#FEF2F2',
              borderColor: isDark ? 'rgba(239, 68, 68, 0.35)' : '#FECACA',
            },
          ]}
        >
          <Lucide name="alert-triangle" size={16} color="#DC2626" />
          <Text style={[styles.errorBannerText, { color: isDark ? '#FCA5A5' : '#991B1B' }]}>
            {state.searchError}
          </Text>
        </View>
      )}

      {/* Loading State */}
      {state.isSearching && (
        <View
          style={[
            styles.loadingCard,
            { backgroundColor: surfaceBg, borderColor: colors.border },
          ]}
        >
          <EdgeCircleSpinner />
          <Text style={[styles.loadingTitle, { color: colors.text }]}>
            Searching official NTC records...
          </Text>
        </View>
      )}

      {/* Empty / Not Found State */}
      {!state.isSearching && state.hasSearched && state.result !== null && state.result.items.length === 0 && (
        <View
          style={[
            styles.notFoundCard,
            {
              backgroundColor: isDark ? 'rgba(239, 68, 68, 0.08)' : '#FFF7ED',
              borderColor: isDark ? 'rgba(245, 158, 11, 0.35)' : '#FED7AA',
            },
          ]}
        >
          <Lucide name="alert-triangle" size={28} color="#D97706" />
          <Text style={[styles.notFoundTitle, { color: colors.text }]}>
            No official digital record found for &quot;{state.result.query}&quot;
          </Text>
          <Text style={[styles.notFoundSubtitle, { color: colors.textMuted }]}>
            This document may have altered details or may be a pre-EDGE paper issuance requiring manual regional verification.
          </Text>
        </View>
      )}

      {/* Results Split View (Desktop) / Stacked (Mobile) */}
      {!state.isSearching && state.result !== null && state.result.items.length > 0 && (
        <View style={styles.resultsSection}>
          <View style={styles.resultsHeader}>
            <Text style={[styles.resultsCount, { color: colors.text }]}>
              Showing {state.rangeStart}–{state.rangeEnd} of {state.result.totalCount} official{' '}
              {state.result.totalCount === 1 ? 'record' : 'records'}
            </Text>

            <View style={styles.paginationControls}>
              <View style={styles.pageSizeRow}>
                {VERIFICATION_PAGE_SIZES.map((sizeOpt) => {
                  const active = state.pageSize === sizeOpt;
                  return (
                    <Pressable
                      key={sizeOpt}
                      onPress={() => state.handlePageSizeChange(sizeOpt)}
                      style={[
                        styles.pageSizeBtn,
                        {
                          borderColor: active ? colors.brand.primary : colors.border,
                          backgroundColor: active
                            ? isDark
                              ? colors.neutral[800]
                              : colors.brand.light
                            : 'transparent',
                        },
                        Platform.select({ web: { cursor: 'pointer' } }),
                      ]}
                    >
                      <Text
                        style={[
                          styles.pageSizeText,
                          {
                            color: active
                              ? isDark
                                ? colors.brand[400]
                                : colors.brand.primary
                              : colors.textMuted,
                          },
                        ]}
                      >
                        {sizeOpt}
                      </Text>
                    </Pressable>
                  );
                })}
                <Text style={[styles.perPageLabel, { color: colors.textMuted }]}>/ page</Text>
              </View>

              {state.totalPages > 1 && (
                <View style={styles.paginationRow}>
                  <Pressable
                    disabled={!state.hasPreviousPage}
                    onPress={() => state.handlePageChange(state.page - 1)}
                    style={[
                      styles.pageBtn,
                      { borderColor: colors.border, opacity: state.hasPreviousPage ? 1 : 0.45 },
                      Platform.select({ web: { cursor: state.hasPreviousPage ? 'pointer' : 'auto' } }),
                    ]}
                  >
                    <Lucide name="chevron-left" size={14} color={colors.text} />
                  </Pressable>
                  <Text style={[styles.pageText, { color: colors.textMuted }]}>
                    Page {state.page} of {state.totalPages}
                  </Text>
                  <Pressable
                    disabled={!state.hasNextPage}
                    onPress={() => state.handlePageChange(state.page + 1)}
                    style={[
                      styles.pageBtn,
                      { borderColor: colors.border, opacity: state.hasNextPage ? 1 : 0.45 },
                      Platform.select({ web: { cursor: state.hasNextPage ? 'pointer' : 'auto' } }),
                    ]}
                  >
                    <Lucide name="chevron-right" size={14} color={colors.text} />
                  </Pressable>
                </View>
              )}
            </View>
          </View>

          <View style={[styles.splitLayout, isWide && styles.splitLayoutWide]}>
            {/* Results List */}
            <ScrollView
              style={[styles.listPane, isWide && styles.listPaneWide]}
              contentContainerStyle={styles.listContent}
              nestedScrollEnabled
            >
              {state.result.items.map((item) => {
                const palette = getStatusPalette(item.authenticityStatus, isDark);
                const isSelected = state.selectedItem?.issuedDocumentId === item.issuedDocumentId;
                const primaryNumber = item.licenseNumber || item.formNumber;
                const primaryLabel = resolvePrimaryNumberLabel(item);

                return (
                  <Pressable
                    key={item.issuedDocumentId}
                    onPress={() => state.setSelectedItem(item)}
                    style={[
                      styles.resultCard,
                      {
                        backgroundColor: surfaceBg,
                        borderColor: isSelected
                          ? isDark
                            ? colors.brand[500]
                            : colors.brand.primary
                          : colors.border,
                        borderWidth: isSelected ? 1.5 : 1,
                      },
                      Platform.select({ web: { cursor: 'pointer' } }),
                    ]}
                  >
                    <View style={styles.resultTopRow}>
                      <View
                        style={[
                          styles.statusPill,
                          { backgroundColor: palette.bg, borderColor: palette.border },
                        ]}
                      >
                        <Lucide name={palette.icon} size={11} color={palette.text} />
                        <Text style={[styles.statusPillText, { color: palette.text }]}>
                          {palette.shortLabel}
                        </Text>
                      </View>
                      <Text style={[styles.docTypeTag, { color: colors.textMuted }]} numberOfLines={1}>
                        {item.documentType}
                      </Text>
                      {item.isCrossRegion && (
                        <View
                          style={[
                            styles.miniCrossBadge,
                            { backgroundColor: isDark ? '#312E81' : '#EEF2FF' },
                          ]}
                        >
                          <Text
                            style={[
                              styles.miniCrossBadgeText,
                              { color: isDark ? '#C7D2FE' : '#4338CA' },
                            ]}
                          >
                            Cross-Region
                          </Text>
                        </View>
                      )}
                    </View>

                    <Text style={[styles.resultGrantee, { color: colors.text }]} numberOfLines={1}>
                      {item.granteeName}
                    </Text>

                    {typeof item.serviceName === 'string' && item.serviceName.trim().length > 0 && (
                      <Text style={[styles.resultService, { color: colors.textMuted }]} numberOfLines={1}>
                        {item.serviceName}
                      </Text>
                    )}

                    <View style={styles.resultIdRow}>
                      <Text style={[styles.resultNumberLabel, { color: colors.textMuted }]}>
                        {primaryLabel}
                      </Text>
                      <Text style={[styles.resultNumber, { color: colors.brand.primary }]} numberOfLines={1}>
                        {primaryNumber}
                      </Text>
                      {typeof item.callSign === 'string' && item.callSign.trim().length > 0 && (
                        <Text style={[styles.resultCallSign, { color: colors.textMuted }]}>
                          • {item.callSign}
                        </Text>
                      )}
                    </View>

                    <View style={styles.resultOriginRow}>
                      <Lucide name="map-pin" size={12} color={colors.textMuted} />
                      <Text style={[styles.resultOriginText, { color: colors.textMuted }]} numberOfLines={1}>
                        {item.issuingOffice}
                      </Text>
                    </View>

                    <Text style={[styles.resultDates, { color: colors.textMuted }]}>
                      Issued {formatDate(item.issueDate)}
                      {item.expiryDate ? ` • Exp ${formatDate(item.expiryDate)}` : ''}
                    </Text>
                  </Pressable>
                );
              })}

              {state.totalPages > 1 && (
                <View style={[styles.bottomPaginationBar, { borderTopColor: colors.border }]}>
                  <Pressable
                    disabled={!state.hasPreviousPage}
                    onPress={() => state.handlePageChange(state.page - 1)}
                    style={[
                      styles.pageNavBtn,
                      { borderColor: colors.border, opacity: state.hasPreviousPage ? 1 : 0.45 },
                      Platform.select({ web: { cursor: state.hasPreviousPage ? 'pointer' : 'auto' } }),
                    ]}
                  >
                    <Lucide name="chevron-left" size={13} color={colors.text} />
                    <Text style={[styles.pageNavText, { color: colors.text }]}>Previous</Text>
                  </Pressable>
                  <Text style={[styles.pageText, { color: colors.textMuted }]}>
                    Page {state.page} of {state.totalPages}
                  </Text>
                  <Pressable
                    disabled={!state.hasNextPage}
                    onPress={() => state.handlePageChange(state.page + 1)}
                    style={[
                      styles.pageNavBtn,
                      { borderColor: colors.border, opacity: state.hasNextPage ? 1 : 0.45 },
                      Platform.select({ web: { cursor: state.hasNextPage ? 'pointer' : 'auto' } }),
                    ]}
                  >
                    <Text style={[styles.pageNavText, { color: colors.text }]}>Next</Text>
                    <Lucide name="chevron-right" size={13} color={colors.text} />
                  </Pressable>
                </View>
              )}
            </ScrollView>

            {/* Detail Panel */}
            {state.selectedItem !== null && (
              <View style={[styles.detailPane, isWide && styles.detailPaneWide]}>
                {renderDetailPanel(state.selectedItem)}
              </View>
            )}
          </View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    width: '100%',
    gap: SPACING[16],
  },
  searchCard: {
    borderRadius: RADIUS.card,
    borderWidth: 1,
    padding: SPACING[16],
    gap: SPACING[12],
    zIndex: 20,
    ...SHADOWS.card,
  },
  feedbackRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: SPACING[12],
    paddingVertical: SPACING[8],
    borderRadius: RADIUS.sm,
    borderWidth: 1,
  },
  feedbackText: {
    flex: 1,
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12.5,
    fontWeight: '600',
  },
  cameraBox: {
    borderRadius: RADIUS.card,
    borderWidth: 2,
    overflow: 'hidden',
  },
  cameraTopBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING[12],
    paddingVertical: SPACING[8],
    backgroundColor: 'rgba(15, 23, 42, 0.92)',
  },
  cameraLabel: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    fontWeight: '600',
    color: '#F8FAFC',
  },
  cameraControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  cameraSwitchBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: RADIUS.sm,
    backgroundColor: 'rgba(255,255,255,0.16)',
  },
  cameraSwitchText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11.5,
    fontWeight: '600',
    color: '#FFFFFF',
  },
  cameraCloseBtn: {
    padding: 4,
    borderRadius: RADIUS.circle,
    backgroundColor: 'rgba(255,255,255,0.16)',
  },
  cameraViewport: {
    width: '100%',
    height: 260,
    position: 'relative',
    overflow: 'hidden',
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[10],
    padding: SPACING[12],
    borderRadius: RADIUS.card,
    borderWidth: 1,
  },
  errorBannerText: {
    flex: 1,
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    fontWeight: '600',
  },
  loadingCard: {
    minHeight: 220,
    borderRadius: RADIUS.card,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING[12],
    padding: SPACING[24],
  },
  loadingTitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 14.5,
    fontWeight: '700',
  },
  notFoundCard: {
    borderRadius: RADIUS.card,
    borderWidth: 1,
    padding: SPACING[24],
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING[8],
  },
  notFoundTitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 15,
    fontWeight: '700',
    textAlign: 'center',
  },
  notFoundSubtitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    textAlign: 'center',
    maxWidth: 520,
    lineHeight: 19,
  },
  resultsSection: {
    gap: SPACING[10],
  },
  resultsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: SPACING[8],
  },
  resultsCount: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    fontWeight: '700',
  },
  paginationControls: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: SPACING[12],
  },
  pageSizeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  pageSizeBtn: {
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
  },
  pageSizeText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11.5,
    fontWeight: '600',
  },
  perPageLabel: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11.5,
    marginLeft: 2,
  },
  paginationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[8],
  },
  bottomPaginationBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: SPACING[10],
    marginTop: SPACING[4],
    borderTopWidth: 1,
  },
  pageNavBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
  },
  pageNavText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    fontWeight: '600',
  },
  pageBtn: {
    padding: 6,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
  },
  pageText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    fontWeight: '600',
  },
  splitLayout: {
    flexDirection: 'column',
    gap: SPACING[16],
  },
  splitLayoutWide: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  listPane: {
    maxHeight: 360,
  },
  listPaneWide: {
    flex: 0.9,
    minWidth: 0,
    maxHeight: 680,
  },
  listContent: {
    gap: SPACING[8],
  },
  detailPane: {
    width: '100%',
  },
  detailPaneWide: {
    flex: 1.35,
    minWidth: 0,
  },
  resultCard: {
    borderRadius: RADIUS.card,
    padding: SPACING[12],
    gap: 5,
  },
  resultTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: RADIUS.circle,
    borderWidth: 1,
  },
  statusPillText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    fontWeight: '700',
  },
  docTypeTag: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11.5,
    fontWeight: '600',
  },
  miniCrossBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: RADIUS.sm,
    marginLeft: 'auto',
  },
  miniCrossBadgeText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 10.5,
    fontWeight: '700',
  },
  resultGrantee: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 14,
    fontWeight: '700',
  },
  resultService: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    fontWeight: '500',
  },
  resultIdRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  resultNumberLabel: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    fontWeight: '600',
  },
  resultNumber: {
    fontFamily: Platform.select({ ios: 'Menlo', default: 'monospace' }),
    fontSize: 12.5,
    fontWeight: '700',
  },
  resultCallSign: {
    fontFamily: Platform.select({ ios: 'Menlo', default: 'monospace' }),
    fontSize: 12,
    fontWeight: '600',
  },
  resultOriginRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  resultOriginText: {
    flex: 1,
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    fontWeight: '600',
  },
  resultDates: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11.5,
  },
  detailCard: {
    borderRadius: RADIUS.card,
    borderWidth: 1,
    padding: SPACING[16],
    gap: SPACING[12],
    ...SHADOWS.card,
  },
  authenticityBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: SPACING[10],
    padding: SPACING[12],
    borderRadius: RADIUS.input,
    borderWidth: 1,
  },
  authenticityTextCol: {
    flex: 1,
    gap: 2,
  },
  authenticityTitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 14,
    fontWeight: '700',
  },
  authenticitySub: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12.5,
    lineHeight: 18,
  },
  originCard: {
    borderRadius: RADIUS.input,
    borderWidth: 1,
    padding: SPACING[12],
    gap: 6,
  },
  originRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[8],
  },
  originLabel: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  originValue: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13.5,
    fontWeight: '700',
  },
  crossRegionBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: RADIUS.circle,
    borderWidth: 1,
  },
  crossRegionBadgeText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    fontWeight: '700',
  },
  expiryDeltaText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    fontWeight: '600',
  },
  compareBox: {
    borderRadius: RADIUS.input,
    borderWidth: 1,
    padding: SPACING[12],
    gap: 8,
  },
  compareHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  compareTitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12.5,
    fontWeight: '700',
  },
  compareRow: {
    gap: 2,
  },
  compareLabel: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    fontWeight: '600',
  },
  compareValues: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING[12],
  },
  compareValText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
  },
  detailsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING[8],
  },
  detailCell: {
    flexBasis: '48%',
    flexGrow: 1,
    minWidth: 180,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
    paddingHorizontal: SPACING[10],
    paddingVertical: SPACING[8],
    gap: 2,
  },
  detailLabel: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 10.5,
    fontWeight: '600',
  },
  detailValue: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    fontWeight: '600',
  },
  monoText: {
    fontFamily: Platform.select({ ios: 'Menlo', default: 'monospace' }),
  },
  lineageSection: {
    borderTopWidth: 1,
    paddingTop: SPACING[12],
    gap: SPACING[8],
  },
  sectionHeading: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 10.5,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  lineageRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[8],
    padding: SPACING[10],
    borderRadius: RADIUS.sm,
    borderWidth: 1,
  },
  lineageTitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12.5,
    fontWeight: '700',
  },
  lineageMeta: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11.5,
  },
});
