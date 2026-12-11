import React, { useState } from 'react';
import { View, Text, TouchableOpacity, useWindowDimensions } from 'react-native';
import { Icon, TYPOGRAPHY } from '@edge/ui';
import { NTCService } from '../../../data/servicesData';
import { GeneralApplicantData } from '../../hooks/useGeneralServiceWizard';
import { SectionCard, SummaryRow } from '../../../../../shared/formPreview';
import {
  formatCombinationLabel,
  resolveArtaProcessingTier,
} from '../../helpers/combinationApplicationHelper';

interface JurisdictionParametersCardProps {
  service: NTCService;
  isExamService: boolean;
  regionName: string;
  officeName: string;
  activeApplicant: GeneralApplicantData;
  appModeLabel: string;
  variantLabel: string;
  scheduleSummaryText: string | null;
  applicationTypeLabel?: string | null;
  elementsLabel?: string | null;
}

export function isRedundantApplicationType(
  variantLabel: string | undefined | null,
  appTypeLabel: string | undefined | null
): boolean {
  if (!appTypeLabel || !appTypeLabel.trim()) return true;
  if (!variantLabel || !variantLabel.trim()) return false;
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
  const vNorm = norm(variantLabel);
  const aNorm = norm(appTypeLabel);
  if (!aNorm) return true;
  if (!vNorm) return false;
  return vNorm === aNorm || vNorm.includes(aNorm);
}

export function JurisdictionParametersCard({
  service,
  isExamService,
  regionName,
  officeName,
  activeApplicant,
  appModeLabel,
  variantLabel,
  scheduleSummaryText,
  applicationTypeLabel,
  elementsLabel,
}: JurisdictionParametersCardProps) {
  const { width } = useWindowDimensions();
  const isMobile = width < 640;
  const [showCombinationInfo, setShowCombinationInfo] = useState(false);

  const effectiveElements = elementsLabel && elementsLabel.trim().length > 0
    ? elementsLabel.trim()
    : activeApplicant.selectedElementTitle && activeApplicant.selectedElementTitle.trim().length > 0
    ? activeApplicant.selectedElementTitle.trim()
    : null;

  const rawAppType = applicationTypeLabel && applicationTypeLabel.trim().length > 0
    ? applicationTypeLabel.trim()
    : activeApplicant.examineeType && activeApplicant.examineeType.trim().length > 0
    ? activeApplicant.examineeType.trim()
    : null;

  const effectiveAppType = isRedundantApplicationType(variantLabel, rawAppType) ? null : rawAppType;
  const effectiveExamineeType =
    isExamService &&
    activeApplicant.examineeType &&
    !isRedundantApplicationType(variantLabel, activeApplicant.examineeType)
      ? activeApplicant.examineeType
      : null;

  const hasCombination =
    Boolean(activeApplicant.includeModification && activeApplicant.secondaryServiceVariantId) ||
    Boolean(activeApplicant.includeDuplicate);

  const primaryTypeGuess = variantLabel.toLowerCase().includes('modification')
    ? 'Modification'
    : variantLabel.toLowerCase().includes('renewal')
      ? 'Renewal'
      : variantLabel;

  const combinationDisplayLabel = hasCombination
    ? formatCombinationLabel(
        primaryTypeGuess,
        Boolean(activeApplicant.includeModification),
        Boolean(activeApplicant.includeDuplicate),
        variantLabel
      )
    : null;

  const artaTierLabel = hasCombination
    ? resolveArtaProcessingTier(
        service.category,
        service.code,
        service.title,
        primaryTypeGuess,
        Boolean(activeApplicant.includeModification),
        Boolean(activeApplicant.includeDuplicate)
      )
    : null;

  return (
    <SectionCard icon="sliders" title="Application & Service Parameters" accentColor="#0F2C59">
      <View style={{ gap: 4 }}>
        <View style={{ flexDirection: isMobile ? 'column' : 'row', gap: isMobile ? 4 : 8 }}>
          <View style={isMobile ? undefined : { flex: 1 }}>
            <SummaryRow label="Selected Service" value={service.title} />
          </View>
          <View style={isMobile ? undefined : { flex: 1 }}>
            <SummaryRow label="Service Category" value={service.category || 'Standard Licensing'} />
          </View>
        </View>
        <View style={{ flexDirection: isMobile ? 'column' : 'row', gap: isMobile ? 4 : 8 }}>
          <View style={isMobile ? undefined : { flex: 1 }}>
            <SummaryRow label="Regional Office Jurisdiction" value={regionName} />
          </View>
          <View style={isMobile ? undefined : { flex: 1 }}>
            <SummaryRow label="Processing Office / Branch" value={officeName} />
          </View>
        </View>
        <View style={{ flexDirection: isMobile ? 'column' : 'row', gap: isMobile ? 4 : 8 }}>
          <View style={isMobile ? undefined : { flex: 1 }}>
            <SummaryRow label="Variant" value={combinationDisplayLabel || variantLabel} />
          </View>
          <View style={isMobile ? undefined : { flex: 1 }}>
            <SummaryRow label="Filing Mode" value={appModeLabel} />
          </View>
        </View>
        {hasCombination && (
          <View style={{ marginTop: 4 }}>
            <TouchableOpacity
              activeOpacity={0.75}
              onPress={() => setShowCombinationInfo((prev) => !prev)}
              accessibilityRole="button"
              accessibilityLabel="Toggle combined application guidelines"
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                alignSelf: 'flex-start',
                gap: 6,
                paddingHorizontal: 10,
                paddingVertical: 5,
                borderRadius: 999,
                backgroundColor: showCombinationInfo ? '#DBEAFE' : '#F1F5F9',
                borderWidth: 1,
                borderColor: showCombinationInfo ? '#93C5FD' : '#CBD5E1',
              }}
            >
              <Icon name="info" size={12} color={showCombinationInfo ? '#1D4ED8' : '#475569'} />
              <Text
                style={{
                  fontFamily: TYPOGRAPHY.fonts.primary,
                  fontSize: 11.5,
                  fontWeight: '600',
                  color: showCombinationInfo ? '#1D4ED8' : '#475569',
                }}
              >
                {showCombinationInfo ? 'Hide Filing Information' : 'Combined Filing Information'}
              </Text>
            </TouchableOpacity>
            {showCombinationInfo && (
              <View
                style={{
                  marginTop: 8,
                  backgroundColor: '#F8FAFC',
                  borderWidth: 1,
                  borderColor: '#CBD5E1',
                  borderRadius: 8,
                  padding: 10,
                  gap: 4,
                }}
              >
                <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 12, fontWeight: '700', color: '#0F2C59' }}>
                  NTC Citizen&apos;s Charter &amp; RA 11032 (ARTA) Single Filing
                </Text>
                <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 11.5, color: '#475569', lineHeight: 16 }}>
                  Combined requests on the same credential are processed under one Statement of Account with a single ₱30.00 Documentary Stamp Tax (DST).
                  {activeApplicant.includeDuplicate
                    ? ' Duplicate Replacement requires a Notarized Affidavit of Loss in place of surrendering the original credential.'
                    : ''}
                </Text>
                {artaTierLabel ? (
                  <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 11.5, fontWeight: '600', color: '#1D4ED8' }}>
                    ARTA Processing Classification: {artaTierLabel}
                  </Text>
                ) : null}
              </View>
            )}
          </View>
        )}
        {effectiveExamineeType ? (
          <SummaryRow label="Examinee Classification" value={effectiveExamineeType} />
        ) : null}
        {effectiveAppType && !effectiveExamineeType ? (
          <SummaryRow label="Application Type" value={effectiveAppType} />
        ) : null}
        {effectiveElements ? (
          <SummaryRow
            label={isExamService ? 'Selected Examination Element(s)' : 'Selected Element(s)'}
            value={effectiveElements}
          />
        ) : null}
        {scheduleSummaryText ? (
          <SummaryRow
            label={isExamService ? 'Assigned Examination Schedule & Venue' : 'Assigned Schedule'}
            value={scheduleSummaryText}
          />
        ) : null}
      </View>
    </SectionCard>
  );
}
