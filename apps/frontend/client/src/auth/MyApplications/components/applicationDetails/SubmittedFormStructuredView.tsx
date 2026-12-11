import React, { useMemo } from 'react';
import { useApi } from '../../../../shared/hooks/useApi';
import { useServiceForm } from '../../../Services/shared/hooks/useServiceForm';
import { Application } from '../../data/applicationsData';
import { isGuid } from './applicationDetailsTypes';
import {
  BaseApplicationPreview,
  formatCompositeAddress,
  resolvePreviewVariant,
  resolvePreviewApplicationType,
  resolvePreviewElements,
} from '../../../../shared/formPreview';

export interface SubmittedApplicantData {
  id?: string;
  serviceId?: string;
  applicantName?: string;
  name?: string;
  applicantType?: string | null;
  sex?: string;
  nationality?: string;
  streetAddress?: string;
  barangay?: string;
  cityMunicipality?: string;
  province?: string;
  region?: string;
  zipCode?: string;
  mobileNumber?: string;
  email?: string;
  examineeType?: string;
  applicationType?: string;
  serviceVariantName?: string;
  serviceVariantId?: string;
  secondaryServiceVariantId?: string | null;
  secondaryServiceVariantName?: string | null;
  includeModification?: boolean;
  includeDuplicate?: boolean;
  combinationLabel?: string | null;
  birthDate?: string | null;
  civilStatus?: string | null;
  companyName?: string | null;
  representativeName?: string | null;
  notes?: string | null;
  schoolAttended?: string | null;
  schoolName?: string | null;
  courseTaken?: string | null;
  courseDegree?: string | null;
  yearGraduated?: string | null;
  specialOrderNo?: string | null;
  signatureUrl?: string | null;
  eSignature?: string | null;
}

export interface SubmittedFormStructuredViewProps {
  app: Application;
  primaryName: string;
  formFieldValues: Array<{ fieldId: string; fieldLabel: string; value: string }>;
  onPreviewFile?: (uri: string, name: string) => void;
  sectionNumber?: string;
  serviceId?: string;
  serviceVariantId?: string | null;
  variantLabel?: string;
  applicationType?: string | null;
  elements?: string | null;
  singleApplicant?: SubmittedApplicantData | null;
  showApplicantCard?: boolean;
  isExamService?: boolean;
  onPreviewFormPdf?: () => void;
  onDownloadFormPdf?: () => void;
  isDownloadingFormPdf?: boolean;
}

export function SubmittedFormStructuredView({
  app,
  primaryName,
  formFieldValues,
  onPreviewFile,
  serviceId,
  serviceVariantId,
  variantLabel,
  applicationType: applicationTypeProp,
  elements: elementsProp,
  singleApplicant,
  showApplicantCard = false,
  isExamService,
  onPreviewFormPdf,
  onDownloadFormPdf,
  isDownloadingFormPdf = false,
}: SubmittedFormStructuredViewProps) {
  const api = useApi();
  const { data: allServicesRes } = api.useQuery<{ succeeded?: boolean; data?: Array<{ id: string; name?: string; title?: string }> }>('/api/v2/services?pageSize=9999');

  const resolvedServiceId = useMemo(() => {
    if (isGuid(serviceId)) return serviceId;
    if (isGuid(app.serviceId)) return app.serviceId;

    const serviceList = allServicesRes?.data || [];
    const targetName = (app.serviceName || '').toLowerCase().trim();
    if (!targetName) return undefined;

    const matched = serviceList.find(
      (s) => (s.name || s.title || '').toLowerCase().trim() === targetName
    );
    return matched?.id;
  }, [serviceId, app.serviceId, app.serviceName, allServicesRes]);

  const effectiveServiceId = resolvedServiceId || serviceId || singleApplicant?.serviceId || app.serviceId || app.applicants?.[0]?.serviceId;
  const effectiveVariantId = serviceVariantId || singleApplicant?.serviceVariantId || app.serviceVariantId || app.applicants?.[0]?.serviceVariantId;
  const effectiveSecondaryVariantId =
    singleApplicant?.secondaryServiceVariantId ??
    app.secondaryServiceVariantId ??
    app.applicants?.[0]?.secondaryServiceVariantId ??
    null;
  const effectiveSecondaryVariantName =
    singleApplicant?.secondaryServiceVariantName ??
    app.secondaryServiceVariantName ??
    app.applicants?.[0]?.secondaryServiceVariantName ??
    null;
  const effectiveIncludeModification = Boolean(
    singleApplicant?.includeModification ||
    app.includeModification ||
    app.applicants?.[0]?.includeModification ||
    (typeof effectiveSecondaryVariantId === 'string' && effectiveSecondaryVariantId.trim().length > 0)
  );
  const effectiveIncludeDuplicate = Boolean(
    singleApplicant?.includeDuplicate ||
    app.includeDuplicate ||
    app.applicants?.[0]?.includeDuplicate
  );
  const effectiveVariantName = resolvePreviewVariant({
    variantName: variantLabel,
    serviceVariantName: singleApplicant?.serviceVariantName || app.serviceVariantName,
    variant: app.variant,
    formFieldValues,
  });

  const effectiveAppType = resolvePreviewApplicationType({
    applicationType: applicationTypeProp || singleApplicant?.examineeType || singleApplicant?.applicationType,
    examineeType: singleApplicant?.examineeType,
    element: app.element,
    formFieldValues,
  });

  const effectiveElements = resolvePreviewElements({
    elements: elementsProp,
    element: app.element,
    formFieldValues,
  });

  const { form } = useServiceForm(effectiveServiceId, effectiveVariantId);

  const isExam =
    isExamService ??
    Boolean(
      (app.serviceCategory || '').toLowerCase().includes('exam') ||
      (app.serviceName || '').toLowerCase().includes('exam') ||
      (app.serviceName || '').toLowerCase().includes('operator examination') ||
      (app.serviceName || '').toLowerCase().includes('admission')
    );

  const applicantName = singleApplicant?.applicantName || singleApplicant?.name || primaryName;
  const fullAddress = formatCompositeAddress(
    singleApplicant
      ? {
          streetAddress: singleApplicant.streetAddress,
          barangay: singleApplicant.barangay,
          cityMunicipality: singleApplicant.cityMunicipality,
          province: singleApplicant.province,
          region: singleApplicant.region,
          zipCode: singleApplicant.zipCode,
        }
      : null
  );

  return (
    <BaseApplicationPreview
      service={{
        id: effectiveServiceId || app.serviceId || '',
        title: app.serviceName || '',
        category: app.serviceCategory || '',
      }}
      isExamService={isExam}
      form={form}
      formFieldValues={formFieldValues}
      selectedVariantName={effectiveVariantName}
      selectedVariantId={effectiveVariantId}
      secondaryVariantId={effectiveSecondaryVariantId}
      secondaryVariantName={effectiveSecondaryVariantName}
      includeModification={effectiveIncludeModification}
      includeDuplicate={effectiveIncludeDuplicate}
      applicationType={effectiveAppType}
      elements={effectiveElements}
      resolvedFullName={applicantName}
      resolvedEmail={singleApplicant?.email && singleApplicant.email !== 'N/A' ? singleApplicant.email : undefined}
      resolvedContactNo={singleApplicant?.mobileNumber && singleApplicant.mobileNumber !== 'N/A' ? singleApplicant.mobileNumber : undefined}
      resolvedAddress={fullAddress}
      resolvedBirthDate={singleApplicant?.birthDate && singleApplicant.birthDate !== 'N/A' ? singleApplicant.birthDate : null}
      resolvedSex={singleApplicant?.sex && singleApplicant.sex !== 'N/A' ? singleApplicant.sex : null}
      resolvedCivilStatus={singleApplicant?.civilStatus && singleApplicant.civilStatus !== 'N/A' ? singleApplicant.civilStatus : null}
      resolvedNationality={singleApplicant?.nationality && singleApplicant.nationality !== 'N/A' ? singleApplicant.nationality : null}
      schoolAttended={singleApplicant?.schoolAttended || singleApplicant?.schoolName || null}
      courseTaken={singleApplicant?.courseTaken || singleApplicant?.courseDegree || null}
      yearGraduated={singleApplicant?.yearGraduated || null}
      specialOrderNo={singleApplicant?.specialOrderNo || null}
      applicantType={singleApplicant?.applicantType || undefined}
      companyName={singleApplicant?.companyName}
      representativeName={singleApplicant?.representativeName}
      notes={singleApplicant?.notes}
      activeApplicant={
        singleApplicant
          ? {
              applicantType: singleApplicant.applicantType || undefined,
              companyName: singleApplicant.companyName || undefined,
              representativeName: singleApplicant.representativeName || undefined,
              notes: singleApplicant.notes || undefined,
              schoolAttended: singleApplicant.schoolAttended || singleApplicant.schoolName || undefined,
              courseTaken: singleApplicant.courseTaken || singleApplicant.courseDegree || undefined,
              yearGraduated: singleApplicant.yearGraduated || undefined,
              specialOrderNo: singleApplicant.specialOrderNo || undefined,
              signatureUrl: singleApplicant.signatureUrl || singleApplicant.eSignature || undefined,
            }
          : undefined
      }
      showEquivalentFormHeader={false}
      onPreviewFormPdf={onPreviewFormPdf}
      onDownloadFormPdf={onDownloadFormPdf}
      isDownloadingFormPdf={isDownloadingFormPdf}
      showApplicantCard={showApplicantCard}
      showSignatureCard={true}
      onPreviewFile={onPreviewFile}
    />
  );
}
