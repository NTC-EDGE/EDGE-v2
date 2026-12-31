import React, { useState } from 'react';
import { EditedImageResult } from '@edge/ui';
import { DocumentPreviewModal } from '../../../../shared/components/DocumentPreviewModal';
import { GeneralReviewSubmitStepProps, PreviewFileTarget } from './generalReview/generalReviewTypes';
import { useGeneralReviewData } from './generalReview/useGeneralReviewData';
import { useServiceForm } from '../hooks/useServiceForm';
import {
  BaseApplicationPreview,
  resolvePreviewApplicationType,
  resolvePreviewElements,
} from '../../../../shared/formPreview';
import { HeroReviewHeader } from './generalReview/HeroReviewHeader';
import { JurisdictionParametersCard } from './generalReview/JurisdictionParametersCard';
import { BulkCohortReviewCard } from './generalReview/BulkCohortReviewCard';
import { UploadedDocumentsReviewCard } from './generalReview/UploadedDocumentsReviewCard';
import { FilingIntentReviewCard } from './generalReview/FilingIntentReviewCard';
import { isServiceVariantIndividual } from '../helpers/applicantDisplayHelper';
import { normalizeUploadSlot, replaceUploadFileAt } from '../../../../shared/utils/uploadSlotHelpers';

export function GeneralReviewSubmitStep(props: GeneralReviewSubmitStepProps) {
  const {
    service,
    activeApplicant,
    applicants = [],
    currentApplicantIndex = 0,
    appMode,
    variants = [],
    variantRequirements = [],
    filingIntent = 'Regular',
    onFilingIntentChange,
    allowAssessmentApplications = false,
    onUpdateUpload,
  } = props;

  const isIndividualApp = isServiceVariantIndividual(
    service,
    variants,
    activeApplicant.selectedVariantId,
    activeApplicant.selectedVariantName
  );

  const [previewFile, setPreviewFile] = useState<PreviewFileTarget>(null);
  const [previewLabel, setPreviewLabel] = useState<string>('');
  const [previewUploadKey, setPreviewUploadKey] = useState<string | null>(null);
  const [previewFileIndex, setPreviewFileIndex] = useState<number>(0);
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);

  const isComplaintsOrRequest = Boolean(
    (service?.category && (service.category.toLowerCase().includes("complaint") || service.category.toLowerCase().includes("request"))) ||
    (service?.title && (service.title.toLowerCase().includes("complaint") || service.title.toLowerCase().includes("blocking")))
  );

  const reviewData = useGeneralReviewData(props);
  const { form } = useServiceForm(service.id, activeApplicant.selectedVariantId);

  const effectiveAppType = resolvePreviewApplicationType({
    examineeType: activeApplicant.examineeType,
    examType: activeApplicant.examType,
    formFieldValues: reviewData.formFieldValues,
  });

  const effectiveElements = resolvePreviewElements({
    selectedElementTitle: activeApplicant.selectedElementTitle,
    selectedOption: activeApplicant.selectedOption,
    formFieldValues: reviewData.formFieldValues,
  });

  const handlePreviewFile = (
    file: PreviewFileTarget,
    label: string,
    uploadKey?: string,
    fileIndex: number = 0
  ) => {
    setPreviewFile(file);
    setPreviewLabel(label);
    setPreviewUploadKey(uploadKey ?? null);
    setPreviewFileIndex(fileIndex);
    setIsPreviewOpen(true);
  };

  const handleSaveEditedReviewImage = (result: EditedImageResult) => {
    if (previewUploadKey !== null && onUpdateUpload !== undefined) {
      const existingFiles = normalizeUploadSlot(activeApplicant.uploads?.[previewUploadKey]);
      const editedItem = {
        name: result.name,
        uri: result.uri,
        type: result.type,
        file: result.file ?? result.blob,
      };
      if (existingFiles.length > 1) {
        const nextFiles = replaceUploadFileAt(existingFiles, previewFileIndex, editedItem);
        onUpdateUpload(previewUploadKey, nextFiles);
      } else {
        onUpdateUpload(previewUploadKey, editedItem);
      }
      setPreviewFile({ name: result.name, uri: result.uri });
    }
  };

  return (
    <>
      <BaseApplicationPreview
        service={service}
        form={form}
        formFieldValues={reviewData.formFieldValues}
        activeApplicant={activeApplicant}
        resolvedFullName={reviewData.resolvedFullName}
        resolvedEmail={reviewData.resolvedEmail}
        resolvedContactNo={reviewData.resolvedContactNo}
        resolvedAddress={reviewData.resolvedAddress}
        resolvedBirthDate={reviewData.resolvedBirthDate}
        resolvedSex={reviewData.resolvedSex}
        resolvedCivilStatus={reviewData.resolvedCivilStatus}
        resolvedNationality={reviewData.resolvedNationality}
        schoolAttended={reviewData.resolvedSchool}
        courseTaken={reviewData.resolvedCourse}
        yearGraduated={reviewData.resolvedYearGraduated}
        specialOrderNo={reviewData.resolvedSpecialOrderNo}
        selectedVariantName={reviewData.variantLabel || activeApplicant.selectedVariantName}
        selectedVariantId={activeApplicant.selectedVariantId}
        secondaryVariantId={activeApplicant.secondaryServiceVariantId}
        secondaryVariantName={activeApplicant.secondaryServiceVariantName}
        includeModification={Boolean(activeApplicant.includeModification)}
        includeDuplicate={Boolean(activeApplicant.includeDuplicate)}
        applicationType={effectiveAppType}
        elements={effectiveElements}
        isExamService={reviewData.isExamService}
        isAmateurCertService={reviewData.isAmateurCertService}
        onPreviewFile={(uri, lbl) => handlePreviewFile(uri, lbl)}
        headerSlot={
          <>
            <HeroReviewHeader />
            {!isComplaintsOrRequest && allowAssessmentApplications && (
              <FilingIntentReviewCard
                filingIntent={filingIntent}
                onFilingIntentChange={onFilingIntentChange}
                allowAssessmentApplications={allowAssessmentApplications}
              />
            )}
            <JurisdictionParametersCard
              service={service}
              isExamService={reviewData.isExamService}
              regionName={reviewData.regionName}
              officeName={reviewData.officeName}
              activeApplicant={activeApplicant}
              appModeLabel={reviewData.appModeLabel}
              variantLabel={reviewData.variantLabel}
              scheduleSummaryText={reviewData.scheduleSummaryText}
              applicationTypeLabel={effectiveAppType}
              elementsLabel={effectiveElements}
            />
            <BulkCohortReviewCard
              appMode={appMode}
              applicants={applicants}
              currentApplicantIndex={currentApplicantIndex}
              onSelectApplicant={props.onSelectApplicant}
              isIndividualApplication={isIndividualApp}
            />
          </>
        }
        footerSlot={
          <UploadedDocumentsReviewCard
            activeApplicant={activeApplicant}
            variantRequirements={variantRequirements}
            service={service}
            onPreviewFile={handlePreviewFile}
          />
        }
        signatureEntry={reviewData.signatureEntry}
      />

      <DocumentPreviewModal
        visible={isPreviewOpen}
        onClose={() => setIsPreviewOpen(false)}
        file={previewFile}
        label={previewLabel}
        allowEditImage={previewUploadKey !== null && onUpdateUpload !== undefined}
        onSaveEditedImage={handleSaveEditedReviewImage}
      />
    </>
  );
}
