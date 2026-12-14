import { useMemo } from 'react';
import { isUuidString } from '@edge/api';
import { useServiceForm } from '../../hooks/useServiceForm';
import { GeneralReviewSubmitStepProps } from './generalReviewTypes';
import { resolveServiceCategoryFlags, resolveApplicantParticulars } from './generalReviewResolvers';

export function useGeneralReviewData(props: GeneralReviewSubmitStepProps) {
  const {
    service,
    tenants,
    offices,
    selectedRegionId,
    selectedOfficeId,
    activeApplicant,
    appMode,
    variants = [],
    schedules = [],
    selectedScheduleId = null,
  } = props;

  const { form } = useServiceForm(service.id, activeApplicant.selectedVariantId);
  const categoryFlags = useMemo(() => resolveServiceCategoryFlags(service), [service]);
  const particulars = useMemo(() => resolveApplicantParticulars(activeApplicant, form), [activeApplicant, form]);

  const regionName =
    tenants.find((t) => t.id === selectedRegionId)?.name ||
    (selectedRegionId && !isUuidString(selectedRegionId) ? selectedRegionId : '') ||
    'NTC Central / Regional Jurisdiction';

  const officeName =
    offices.find((o) => o.id === selectedOfficeId)?.name ||
    (selectedOfficeId && !isUuidString(selectedOfficeId) ? selectedOfficeId : '') ||
    'Main Processing Office';

  const matchedSchedule = schedules.find((s) => s.id === selectedScheduleId);
  const scheduleSummaryText = matchedSchedule
    ? [
        matchedSchedule.scheduledDate,
        [matchedSchedule.startTime, matchedSchedule.endTime].filter(Boolean).join(' - '),
        matchedSchedule.venue,
      ]
        .filter(Boolean)
        .join(' • ')
    : null;

  const selectedVariant = variants.find(
    (v) => String(v.id).toLowerCase() === String(activeApplicant.selectedVariantId || '').toLowerCase()
  );
  const variantDesc = selectedVariant?.description?.trim() || selectedVariant?.name?.trim() || '';
  const variantType =
    selectedVariant?.type &&
    typeof selectedVariant.type === 'string' &&
    selectedVariant.type.toUpperCase() !== 'NA' &&
    selectedVariant.type.toUpperCase() !== 'N/A'
      ? selectedVariant.type.toUpperCase()
      : '';

  const isUuid = (val?: string | null) =>
    Boolean(val && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val.trim()));

  const fallbackVariantName =
    activeApplicant.selectedVariantName && !isUuid(activeApplicant.selectedVariantName)
      ? activeApplicant.selectedVariantName.trim()
      : activeApplicant.selectedElementTitle && !isUuid(activeApplicant.selectedElementTitle)
      ? activeApplicant.selectedElementTitle.trim()
      : activeApplicant.selectedVariantId && !isUuid(activeApplicant.selectedVariantId)
      ? activeApplicant.selectedVariantId.trim()
      : 'Standard';

  const variantLabel =
    variantDesc.length > 0 && variantType.length > 0
      ? variantDesc.toUpperCase().includes(`(${variantType})`)
        ? variantDesc
        : `${variantDesc} (${variantType})`
      : variantDesc || fallbackVariantName;

  const appModeLabel =
    appMode === 'SINGLE' ? 'Single Applicant' : appMode === 'BULK' ? 'Bulk / Group Filing' : '—';

  return {
    ...categoryFlags,
    ...particulars,
    regionName,
    officeName,
    scheduleSummaryText,
    variantLabel,
    appModeLabel,
  };
}
