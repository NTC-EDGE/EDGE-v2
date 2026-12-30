import React, { useState, useMemo, useEffect } from 'react';
import { View, TouchableOpacity, ScrollView, Text, useWindowDimensions } from 'react-native';
import { Icon, SPACING, TYPOGRAPHY, ImageCropRotateModal, EditedImageResult, isIdPhotoRequirement } from '@edge/ui';
import * as DocumentPicker from 'expo-document-picker';
import { useAuth } from '@clerk/expo';
import { apiClient, parseApiError, usePublicSystemConfig } from '@edge/api';
import {
  ApiApplicationDto,
  ApplicationDocument,
  BulkApplicant,
  RawRequirement,
  getStatusLabel,
  getStatusColor,
  getStatusBgColor,
  mapApiApplicationToApplication,
} from '../data/applicationsData';
import {
  ApplicationDetailsPageProps,
  safeGetStatusColor,
  safeGetStatusBgColor,
} from './applicationDetails/applicationDetailsTypes';
import { styles } from './applicationDetails/applicationDetailsStyles';
import { useApplicationDetailsData } from './applicationDetails/useApplicationDetailsData';
import { useSelectedBulkApplicant } from './applicationDetails/useSelectedBulkApplicant';
import { ApplicationHeaderCard } from './applicationDetails/ApplicationHeaderCard';
import { ApplicationProgressStepper } from './applicationDetails/ApplicationProgressStepper';
import { BulkApplicantsSection } from './applicationDetails/BulkApplicantsSection';
import { SingleApplicantSection } from './applicationDetails/SingleApplicantSection';
import { DocumentPreviewSection } from './applicationDetails/DocumentPreviewSection';
import { CustomDocPreviewModal } from './applicationDetails/CustomDocPreviewModal';
import { ClientBillingNoticeCard } from './applicationDetails/ClientBillingNoticeCard';
import { ClientPaymentSubmissionModal } from './applicationDetails/ClientPaymentSubmissionModal';
import { ClientSoaOpPreviewModal, ClientReportTab } from './applicationDetails/ClientSoaOpPreviewModal';
import { getPreviewApplicationMetadata } from './applicationDetails/clientSoaOpPreview/clientSoaOpPreviewHelpers';
import { DocumentPreviewFile } from '../../../shared/components/DocumentPreviewModal';
import { useApi } from '../../../shared/hooks/useApi';
import { useToast, extractApiErrorMessage } from '../../../shared/components/Toast';
import { ConvertToRealModal } from './applicationDetails/ConvertToRealModal';
import { isEligibleForRenewal, getRenewalDaysRemaining } from '../data/applicationsData';
import { ReassessmentModal } from './applicationDetails/ReassessmentModal';
import { EditReturnedApplicationModal } from './applicationDetails/EditReturnedApplicationModal';
import { resolveApplicationTenantId, isGuid } from '../../../shared/helpers/tenantHelper';
import { openApplicationDetail } from '../../../shared/helpers/applicationNavigationHelper';
import { openDraftInServices } from '../../../shared/helpers/pendingDraftNavigationHelper';
import { useAppNavigation } from '../../../navigation';
import { ConfirmationDialog } from '../../../shared/components/ConfirmationDialog';
import { resolveFileFromUpload } from '../../Services/shared/helpers/requirementUploadHelper';
import { PreReleaseFeedbackModal } from '../features/preReleaseFeedback/components/PreReleaseFeedbackModal';
import { useApplicationFeedbackGate } from '../features/preReleaseFeedback/hooks/useApplicationFeedbackGate';

interface SingleApplicationResponse {
  succeeded?: boolean;
  data?: ApiApplicationDto;
  message?: string;
}

function isRecord(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null;
}

const TABLE_PAGE_SIZE = 6;

export { ApplicationDetailsPageProps };

export function ApplicationDetailsPage({
  app: initialApp,
  onBack,
  onRenew,
  onDownloadDoc,
}: ApplicationDetailsPageProps) {
  const { width } = useWindowDimensions();
  const isDesktop = width >= 992;
  const api = useApi();
  const navigation = useAppNavigation();
  const { getToken } = useAuth();
  const toast = useToast();

  const [appState, setAppState] = useState(initialApp);
  const [tableSearch, setTableSearch] = useState('');
  const [tablePage, setTablePage] = useState(1);
  const [isPaymentModalOpen, setIsPaymentModalOpen] = useState(false);
  const [soaOpModalVisible, setSoaOpModalVisible] = useState(false);
  const [soaOpInitialTab, setSoaOpInitialTab] = useState<ClientReportTab>('form');
  const [soaOpInitialApplicantId, setSoaOpInitialApplicantId] = useState<string | undefined>(undefined);
  const [isConvertToRealModalOpen, setIsConvertToRealModalOpen] = useState(false);
  const [isReassessmentModalOpen, setIsReassessmentModalOpen] = useState(false);
  const [isConverting, setIsConverting] = useState(false);
  const [isReprocessing, setIsReprocessing] = useState(false);
  const [uploadingDocId, setUploadingDocId] = useState<string | null>(null);
  const [deletingAttachmentId, setDeletingAttachmentId] = useState<string | null>(null);
  const [isEditReturnedModalOpen, setIsEditReturnedModalOpen] = useState(false);
  const [isFeedbackModalOpen, setIsFeedbackModalOpen] = useState(false);
  const [selectedModificationIds, setSelectedModificationIds] = useState<string[]>([]);
  const [isModificationConfirmOpen, setIsModificationConfirmOpen] = useState(false);
  const [isCreatingModification, setIsCreatingModification] = useState(false);
  const [modificationError, setModificationError] = useState<string | null>(null);
  const [pendingIssuedUnlock, setPendingIssuedUnlock] = useState<{
    applicantId?: string;
    downloadDoc?: ApplicationDocument;
  } | null>(null);

  useEffect(() => {
    setAppState(initialApp);
    setSelectedApplicant(null);
    setSelectedModificationIds([]);
    setIsModificationConfirmOpen(false);
    setModificationError(null);
    setTablePage(1);
  }, [initialApp.id]);

  const {
    app,
    isBulk,
    isExamService,
    appApplicants,
    totalSubmitted,
    approvedCount,
    declinedCount,
    pendingCount,
    docs,
    primaryName,
    singleApplicant,
    resolvedServiceVariant,
    applicationTypeLabel,
    elementsLabel,
    formFieldValues,
    currentStepIndex,
    isAssessmentOnly,
    variantLabel,
    scheduleSummaryText,
    refetch,
  } = useApplicationDetailsData(appState);

  const filteredApplicants = useMemo(() => {
    if (!tableSearch.trim()) return appApplicants;
    const q = tableSearch.toLowerCase().trim();
    return appApplicants.filter(
      (a) =>
        a.name.toLowerCase().includes(q) ||
        a.applicationType.toLowerCase().includes(q) ||
        a.status.toLowerCase().includes(q)
    );
  }, [appApplicants, tableSearch]);

  const totalPages = Math.ceil(filteredApplicants.length / TABLE_PAGE_SIZE) || 1;
  const pagedApplicants = useMemo(() => {
    const start = (tablePage - 1) * TABLE_PAGE_SIZE;
    return filteredApplicants.slice(start, start + TABLE_PAGE_SIZE);
  }, [filteredApplicants, tablePage]);

  const [selectedApplicant, setSelectedApplicant] = useState<BulkApplicant | null>(null);
  const effectiveSelectedApplicant = selectedApplicant || (appApplicants.length > 0 ? appApplicants[0] : null);

  const [previewDoc, setPreviewDoc] = useState<ApplicationDocument | null>(null);
  const [previewCustomDoc, setPreviewCustomDoc] = useState<DocumentPreviewFile | null>(null);
  const [previewLoadingId, setPreviewLoadingId] = useState<string | null>(null);

  const isFeedbackEligibleStage = useMemo(() => {
    const raw = (app.rawStatus || app.status || '').toLowerCase();
    const hasOr = Boolean(
      (typeof app.officialReceiptNumber === 'string' && app.officialReceiptNumber.trim().length > 0) ||
      (typeof app.op?.officialReceiptNumber === 'string' && app.op.officialReceiptNumber.trim().length > 0)
    );
    const hasIssued =
      (Array.isArray(app.issuedDocumentDetails) && app.issuedDocumentDetails.length > 0) ||
      raw === 'completed' ||
      raw === 'approved' ||
      raw === 'issued';
    const isForIssuance = raw === 'forissuance' || raw === 'for_issuance' || raw === 'paid';
    return hasOr || hasIssued || isForIssuance;
  }, [app.rawStatus, app.status, app.officialReceiptNumber, app.op?.officialReceiptNumber, app.issuedDocumentDetails]);

  const {
    feedbackStatus,
    requireFeedbackBeforeRelease,
    hasSubmittedFeedback,
    isFeedbackPending,
    isFeedbackOptionalAvailable,
    hasSkippedOptionalFeedback,
    markOptionalFeedbackSkipped,
    markCompletedOptimistically,
    refreshFeedbackStatus,
  } = useApplicationFeedbackGate({
    applicationId: app.id,
    isEligibleStage: isFeedbackEligibleStage,
  });

  const shouldPromptOptionalFeedback = isFeedbackOptionalAvailable && !hasSkippedOptionalFeedback;

  const previewMeta = useMemo(() => getPreviewApplicationMetadata(app), [app]);

  const openReportsModal = (tab: ClientReportTab, applicantId?: string) => {
    if ((tab === 'soa' && !previewMeta.hasSoa) || (tab === 'op' && !previewMeta.hasOp)) {
      toast.info(
        'Pending Accountant Approval',
        'Statement of Account (SOA) and Order of Payment (OP) will be available once approved by the Regional Accountant.'
      );
      return;
    }
    if (tab === 'issued' && (isFeedbackPending || shouldPromptOptionalFeedback)) {
      setPendingIssuedUnlock({ applicantId });
      setIsFeedbackModalOpen(true);
      return;
    }
    setSoaOpInitialTab(tab);
    setSoaOpInitialApplicantId(applicantId);
    setSoaOpModalVisible(true);
  };

  const isIssuedDocumentRecord = (doc: ApplicationDocument): boolean => {
    const lowerId = doc.id.toLowerCase();
    return (
      doc.category === 'ISSUED_PERMIT' ||
      doc.category === 'ADMISSION_SLIP' ||
      lowerId.startsWith('official-issued-license-')
    );
  };

  const handleGuardedDownloadDoc = (doc: ApplicationDocument) => {
    if (isIssuedDocumentRecord(doc) && (isFeedbackPending || shouldPromptOptionalFeedback)) {
      setPendingIssuedUnlock({ applicantId: doc.applicantId, downloadDoc: doc });
      setIsFeedbackModalOpen(true);
      return;
    }
    if (onDownloadDoc !== undefined) {
      onDownloadDoc(doc);
    }
  };

  const handlePreviewDoc = (doc: ApplicationDocument | null) => {
    if (doc) {
      const lowerId = doc.id.toLowerCase();
      const lowerName = doc.name.toLowerCase();
      const isAppForm =
        lowerId.startsWith('official-application-form-') ||
        lowerName.startsWith('official_application_form_');
      const isIssued =
        doc.category === 'ISSUED_PERMIT' ||
        doc.category === 'ADMISSION_SLIP' ||
        lowerId.startsWith('official-issued-license-');
      const isSoa = doc.category === 'SOA' || lowerName.includes('soa') || lowerName.includes('statement');
      const isOr = lowerName.includes('official receipt') || lowerName.includes('or_') || (doc.category === 'RECEIPT' && !lowerName.includes('order of payment') && !lowerName.includes('op'));
      const isOp = lowerName.includes('order of payment') || lowerName.includes('op') || doc.category === 'RECEIPT';
      if (isAppForm) {
        openReportsModal('form', doc.applicantId);
        return;
      }
      if (isIssued) {
        openReportsModal('issued', doc.applicantId);
        return;
      }
      if (isSoa) {
        openReportsModal('soa');
        return;
      }
      if (isOr) {
        openReportsModal('or');
        return;
      }
      if (isOp) {
        openReportsModal('op');
        return;
      }
    }
    setPreviewDoc(doc);
  };

  const { config: publicConfig } = usePublicSystemConfig();
  const renewalWindowDays = publicConfig.renewalMaxDaysBeforeExpiration;

  const { selectedApplicantFormFields, selectedApplicantDocs } = useSelectedBulkApplicant(
    app,
    effectiveSelectedApplicant
  );

  const statusBg = useMemo(
    () => safeGetStatusBgColor(app.status, getStatusBgColor),
    [app.status]
  );
  const statusColor = useMemo(
    () => safeGetStatusColor(app.status, getStatusColor),
    [app.status]
  );

  const handleSetPreviewCustomDoc = (doc: DocumentPreviewFile | null) => {
    setPreviewCustomDoc(doc);
  };

  const handleConvertToReal = async () => {
    if (!app.id) return;
    setIsConverting(true);
    try {
      const convertRes = await api.post<unknown>(`/api/v2/applications/${app.id}/convert-to-real`, {});
      const resObj = isRecord(convertRes) ? convertRes : {};
      if (resObj.succeeded === false) {
        const failMsg =
          typeof resObj.message === 'string' && resObj.message.length > 0
            ? resObj.message
            : 'Failed to create official application.';
        toast.error('Submission Failed', failMsg);
        return;
      }

      const newAppId =
        typeof resObj.data === 'string' && resObj.data.trim() !== ''
          ? resObj.data.trim()
          : null;

      toast.success(
        'Official Application Submitted',
        'Your official application has been submitted.'
      );
      setIsConvertToRealModalOpen(false);

      if (newAppId !== null && newAppId !== app.id) {
        try {
          const detailRes = await api.get<SingleApplicationResponse>(`/api/v2/applications/${newAppId}`);
          if (detailRes !== null && detailRes.succeeded === true && detailRes.data !== undefined) {
            const mappedNewApp = mapApiApplicationToApplication(detailRes.data);
            setAppState(mappedNewApp);
          }
        } catch {
          // openApplicationDetail below will navigate to the new application
        }
        openApplicationDetail(newAppId);
      } else {
        setAppState((prev) => ({
          ...prev,
          convertedToRegularAt: new Date().toISOString(),
          hasActiveRenewal: true,
        }));
        refetch();
      }
    } catch (err: unknown) {
      console.error('[ApplicationDetailsPage] Convert application failed:', err);
      toast.error(
        'Submission Failed',
        parseApiError(err, 'Failed to create official application.')
      );
    } finally {
      setIsConverting(false);
    }
  };

  const handleRequestReassessment = async (remarks: string) => {
    if (!app.id) return;
    setIsReprocessing(true);
    try {
      await api.post(`/api/v2/applications/${app.id}/reprocess-assessment`, { remarks });
      toast.success(
        'Re-assessment Requested',
        'Your re-assessment request has been submitted to the evaluator.'
      );
      setIsReassessmentModalOpen(false);
      setAppState((prev) => ({
        ...prev,
        status: 'FOR_EVALUATION',
        remarks: `Re-assessment requested: ${remarks}`,
      }));
      refetch();
    } catch (err: unknown) {
      console.error('[ApplicationDetailsPage] Reassessment request failed:', err);
      toast.error(
        'Request Failed',
        parseApiError(err, 'Failed to submit re-assessment request.')
      );
      throw err;
    } finally {
      setIsReprocessing(false);
    }
  };

  const rawStatusCompact = (typeof app.rawStatus === 'string' ? app.rawStatus : '')
    .toUpperCase()
    .replace(/[\s_-]+/g, '');
  const isInternalReturn =
    rawStatusCompact === 'RETURNEDFOREVALUATION' ||
    rawStatusCompact === 'RETURNEDFOROP';
  const isReturnedForCorrection =
    !isInternalReturn &&
    (app.status === 'DECLINED' ||
      rawStatusCompact === 'RETURNED' ||
      rawStatusCompact === 'RETURNEDTOCLIENT');

  const [pendingIdPhotoCrop, setPendingIdPhotoCrop] = useState<{
    doc: ApplicationDocument;
    matchedReq?: RawRequirement;
    uri: string;
    fileName: string;
    shouldRevokeUri: boolean;
    replaceSubmittedRequirementId?: string;
  } | null>(null);

  const closePendingIdPhotoCrop = () => {
    setPendingIdPhotoCrop((prev) => {
      if (prev !== null && prev.shouldRevokeUri && prev.uri.startsWith('blob:') && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
        URL.revokeObjectURL(prev.uri);
      }
      return null;
    });
  };

  const uploadResolvedRequirementFile = async (
    doc: ApplicationDocument,
    matchedReq: RawRequirement | undefined,
    resolvedFile: Blob,
    fileName: string,
    options?: {
      replaceExisting?: boolean;
      replaceSubmittedRequirementId?: string;
      skipRefetch?: boolean;
      skipSuccessToast?: boolean;
    }
  ): Promise<boolean> => {
    if (!app.id) return false;
    const tenantId = resolveApplicationTenantId(app);
    if (!tenantId) {
      toast.error('Upload Failed', 'Unable to determine regional office context for this application.');
      return false;
    }

    setUploadingDocId(doc.id);
    try {
      let authHeaders: Record<string, string> = {};
      try {
        const token = await getToken();
        if (token && token.trim() !== '') {
          authHeaders = { Authorization: `Bearer ${token}` };
        }
      } catch {
        // ignore
      }

      const formData = new FormData();
      formData.append('file', resolvedFile, fileName);
      formData.append('category', 'requirements');

      const uploadRes = await apiClient.post<unknown>(
        `/api/v2/tenants/${tenantId}/storage/upload`,
        formData,
        {
          headers: {
            ...authHeaders,
            'Content-Type': 'multipart/form-data',
          },
          timeout: 60000,
        }
      );

      const uploadResObj = isRecord(uploadRes.data) ? uploadRes.data : {};
      const uploadPayload =
        uploadResObj.succeeded === true && isRecord(uploadResObj.data)
          ? uploadResObj.data
          : uploadResObj;
      const storedFileId = typeof uploadPayload.id === 'string' && uploadPayload.id.trim() !== ''
        ? uploadPayload.id.trim()
        : null;

      if (!storedFileId) {
        toast.error('Upload Failed', 'Storage service did not return a file identifier.');
        return false;
      }

      const targetApplicantId =
        doc.applicantId ||
        matchedReq?.applicantId ||
        (isBulk ? effectiveSelectedApplicant?.id : undefined) ||
        app.applicants?.[0]?.id ||
        app.Applicants?.[0]?.id ||
        app.id;

      let reqId = isGuid(doc.requirementId)
        ? doc.requirementId
        : isGuid(matchedReq?.requirementId)
          ? matchedReq?.requirementId
          : undefined;
      let svrId = isGuid(doc.serviceVariantRequirementId)
        ? doc.serviceVariantRequirementId
        : isGuid(matchedReq?.serviceVariantRequirementId)
          ? matchedReq?.serviceVariantRequirementId
          : undefined;

      if (!reqId && !svrId && isGuid(doc.id)) {
        reqId = doc.id;
      }

      if (!reqId && !svrId) {
        try {
          const liveReqRes = await api.get<unknown>(`/api/v2/applications/${app.id}/applicants/${targetApplicantId}/requirements`);
          const liveObj = isRecord(liveReqRes) ? liveReqRes : {};
          const liveList = liveObj.succeeded === true && Array.isArray(liveObj.data) ? liveObj.data : [];
          const docLabelLower = (doc.requirementName || doc.name || '').trim().toLowerCase();
          const foundLive = liveList.find((item: unknown) => {
            if (!isRecord(item)) return false;
            const rName = typeof item.requirementName === 'string' ? item.requirementName.trim().toLowerCase() : '';
            const fName = typeof item.fileName === 'string' ? item.fileName.trim().toLowerCase() : '';
            return (docLabelLower !== '' && (rName === docLabelLower || fName === docLabelLower));
          });
          if (isRecord(foundLive)) {
            if (typeof foundLive.requirementId === 'string' && isGuid(foundLive.requirementId)) {
              reqId = foundLive.requirementId;
            }
            if (typeof foundLive.serviceVariantRequirementId === 'string' && isGuid(foundLive.serviceVariantRequirementId)) {
              svrId = foundLive.serviceVariantRequirementId;
            }
          }
        } catch {
          // fallback handled below
        }
      }

      const body: Record<string, unknown> = { storedFileId };
      if (svrId) body.serviceVariantRequirementId = svrId;
      if (reqId) body.requirementId = reqId;
      if (options?.replaceExisting === true) body.replaceExisting = true;
      if (options?.replaceSubmittedRequirementId && isGuid(options.replaceSubmittedRequirementId)) {
        body.replaceSubmittedRequirementId = options.replaceSubmittedRequirementId;
      }

      const linkRes = await api.post<unknown>(
        `/api/v2/applications/${app.id}/applicants/${targetApplicantId}/requirements`,
        body
      );
      const linkObj = isRecord(linkRes) ? linkRes : {};
      if (linkObj.succeeded === false) {
        const msg = typeof linkObj.message === 'string' ? linkObj.message : 'Failed to link uploaded requirement document.';
        toast.error('Attachment Link Failed', msg);
        return false;
      }

      if (options?.skipSuccessToast !== true) {
        toast.success('Document Updated', `"${fileName}" has been uploaded and attached.`);
      }
      if (options?.skipRefetch !== true) {
        refetch();
      }
      return true;
    } catch (err: unknown) {
      toast.error('Upload Failed', extractApiErrorMessage(err) || 'Could not upload the selected document.');
      return false;
    } finally {
      setUploadingDocId(null);
    }
  };

  const handleUploadRequirement = async (
    doc: ApplicationDocument,
    matchedReq?: RawRequirement,
    replaceSubmittedRequirementId?: string
  ) => {
    if (!app.id || uploadingDocId !== null) return;

    const tenantId = resolveApplicationTenantId(app);
    if (!tenantId) {
      toast.error('Upload Failed', 'Unable to determine regional office context for this application.');
      return;
    }

    const isIdPhoto = isIdPhotoRequirement(
      doc.requirementId || matchedReq?.requirementId,
      doc.requirementName || doc.name
    );

    try {
      const pickerRes = await DocumentPicker.getDocumentAsync({
        type: isIdPhoto ? ['image/*'] : ['application/pdf', 'image/*'],
        copyToCacheDirectory: true,
      });
      if (pickerRes.canceled || !pickerRes.assets || pickerRes.assets.length === 0) {
        return;
      }

      const asset = pickerRes.assets[0];
      if (!asset) return;

      const rawWebFile = 'file' in asset && asset.file instanceof Blob ? asset.file : undefined;
      const fileName = asset.name || (doc.name && doc.name.trim() !== '' ? doc.name : `requirement_${Date.now()}.pdf`);
      const mimeType = (typeof asset.mimeType === 'string' && asset.mimeType) || rawWebFile?.type || undefined;

      if (isIdPhoto) {
        const ext = fileName.toLowerCase().split('.').pop() || '';
        const isImg =
          (typeof mimeType === 'string' && mimeType.startsWith('image/')) ||
          ['png', 'jpg', 'jpeg', 'webp'].includes(ext) ||
          (typeof asset.uri === 'string' && asset.uri.startsWith('data:image'));
        if (!isImg) {
          toast.error('Image Required', 'Please choose an image file (JPEG, PNG, or WEBP) for a 1×1 ID photo.');
          return;
        }
        const previewUri =
          rawWebFile !== undefined && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function'
            ? URL.createObjectURL(rawWebFile)
            : asset.uri;
        setPendingIdPhotoCrop({
          doc,
          matchedReq,
          uri: previewUri,
          fileName,
          shouldRevokeUri: rawWebFile !== undefined && previewUri.startsWith('blob:'),
          replaceSubmittedRequirementId,
        });
        return;
      }

      const resolvedFile =
        rawWebFile ??
        (await resolveFileFromUpload({
          name: fileName,
          uri: asset.uri,
          type: mimeType,
        }));

      if (!resolvedFile) {
        toast.error('Upload Failed', `Could not read selected file "${fileName}".`);
        return;
      }

      await uploadResolvedRequirementFile(doc, matchedReq, resolvedFile, fileName, {
        replaceSubmittedRequirementId: replaceSubmittedRequirementId || doc.submittedRequirementId,
      });
    } catch (err: unknown) {
      toast.error('Upload Failed', extractApiErrorMessage(err) || 'Could not upload the selected document.');
    }
  };

  const handleAddRequirementFiles = async (doc: ApplicationDocument, matchedReq?: RawRequirement) => {
    if (!app.id || uploadingDocId !== null) return;
    const isIdPhoto = isIdPhotoRequirement(
      doc.requirementId || matchedReq?.requirementId,
      doc.requirementName || doc.name
    );
    if (isIdPhoto) {
      await handleUploadRequirement(doc, matchedReq);
      return;
    }

    try {
      const pickerRes = await DocumentPicker.getDocumentAsync({
        type: ['application/pdf', 'image/*'],
        multiple: true,
        copyToCacheDirectory: true,
      });
      if (pickerRes.canceled || !pickerRes.assets || pickerRes.assets.length === 0) {
        return;
      }

      let uploadedCount = 0;
      for (const asset of pickerRes.assets) {
        if (!asset) continue;
        const rawWebFile = 'file' in asset && asset.file instanceof Blob ? asset.file : undefined;
        const fileName = asset.name || `attachment_${Date.now()}.pdf`;
        const mimeType = (typeof asset.mimeType === 'string' && asset.mimeType) || rawWebFile?.type || undefined;
        const resolvedFile =
          rawWebFile ??
          (await resolveFileFromUpload({
            name: fileName,
            uri: asset.uri,
            type: mimeType,
          }));
        if (!resolvedFile) continue;

        const ok = await uploadResolvedRequirementFile(doc, matchedReq, resolvedFile, fileName, {
          skipRefetch: true,
          skipSuccessToast: true,
        });
        if (ok) {
          uploadedCount += 1;
        }
      }

      if (uploadedCount > 0) {
        toast.success(
          'Documents Attached',
          `${uploadedCount} file${uploadedCount === 1 ? '' : 's'} added to ${doc.requirementName || doc.name}.`
        );
        refetch();
      }
    } catch (err: unknown) {
      toast.error('Upload Failed', extractApiErrorMessage(err) || 'Could not add the selected document(s).');
    }
  };

  const handleDeleteRequirementAttachment = async (
    doc: ApplicationDocument,
    submittedRequirementId: string
  ) => {
    if (!app.id || !submittedRequirementId || deletingAttachmentId !== null) return;
    const targetApplicantId =
      doc.applicantId ||
      (isBulk ? effectiveSelectedApplicant?.id : undefined) ||
      app.applicants?.[0]?.id ||
      app.Applicants?.[0]?.id ||
      app.id;

    setDeletingAttachmentId(submittedRequirementId);
    try {
      const delRes = await api.del<unknown>(
        `/api/v2/applications/${app.id}/applicants/${targetApplicantId}/requirements/${submittedRequirementId}`
      );
      const delObj = isRecord(delRes) ? delRes : {};
      if (delObj.succeeded === false) {
        const msg = typeof delObj.message === 'string' ? delObj.message : 'Unable to remove attachment.';
        toast.error('Remove Failed', msg);
        return;
      }
      toast.success('Attachment Removed', 'The selected file has been removed.');
      refetch();
    } catch (err: unknown) {
      toast.error('Remove Failed', extractApiErrorMessage(err) || 'Could not remove attachment.');
    } finally {
      setDeletingAttachmentId(null);
    }
  };

  const handleApplyPendingIdPhotoCrop = async (result: EditedImageResult) => {
    if (pendingIdPhotoCrop === null) return;
    const { doc, matchedReq, uri, shouldRevokeUri, replaceSubmittedRequirementId } = pendingIdPhotoCrop;
    setPendingIdPhotoCrop(null);
    if (shouldRevokeUri && uri.startsWith('blob:') && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
      URL.revokeObjectURL(uri);
    }
    const blobToUpload = result.file ?? result.blob;
    if (blobToUpload instanceof Blob) {
      await uploadResolvedRequirementFile(doc, matchedReq, blobToUpload, result.name || 'id_photo_1x1.jpg', {
        replaceExisting: true,
        replaceSubmittedRequirementId,
      });
    }
  };

  const handleOpenEditReturnedModal = () => {
    setIsEditReturnedModalOpen(true);
  };

  const eligibleModificationIds = useMemo(() => {
    if (!app.canApplyForModification || !isBulk) return [];
    return appApplicants
      .filter((a) => {
        if (!a.id) return false;
        const norm = (a.status || '').toString().toUpperCase();
        return norm !== 'DECLINED' && norm !== 'INCOMPLETE' && norm !== 'RETURNED';
      })
      .map((a) => a.id);
  }, [app.canApplyForModification, isBulk, appApplicants]);

  const handleToggleModificationId = (applicantId: string) => {
    setSelectedModificationIds((prev) =>
      prev.includes(applicantId) ? prev.filter((id) => id !== applicantId) : [...prev, applicantId]
    );
  };

  const handleToggleSelectAllModification = () => {
    setSelectedModificationIds((prev) =>
      prev.length === eligibleModificationIds.length ? [] : [...eligibleModificationIds]
    );
  };

  const handleOpenModificationConfirm = () => {
    if (isBulk && selectedModificationIds.length === 0) {
      toast.error('Select Items', 'Select at least one completed item to modify.');
      return;
    }
    setModificationError(null);
    setIsModificationConfirmOpen(true);
  };

  const handleConfirmApplyModification = async () => {
    setIsCreatingModification(true);
    setModificationError(null);
    try {
      const payload = isBulk ? { applicantIds: selectedModificationIds } : {};
      const res = await api.post<SingleApplicationResponse>(
        `/api/v2/applications/${app.id}/modification-draft`,
        payload
      );

      if (!res?.succeeded || !res.data?.id) {
        const msg = res?.message || 'Unable to start modification application.';
        setModificationError(msg);
        return;
      }

      const newDraftId = res.data.id;
      setIsModificationConfirmOpen(false);
      setSelectedModificationIds([]);
      toast.success(
        'New Modification Application Ready',
        'Review and update the fields you wish to modify, then submit.'
      );
      openDraftInServices(newDraftId);
      navigation.navigate('Services');
    } catch (err: unknown) {
      setModificationError(extractApiErrorMessage(err) || 'Failed to create modification application.');
    } finally {
      setIsCreatingModification(false);
    }
  };

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.contentContainer}>
      <View
        style={[
          styles.mainWrapper,
          {
            paddingHorizontal: isDesktop ? SPACING[32] : SPACING[16],
            width: '100%',
          },
        ]}
      >
        <TouchableOpacity onPress={onBack} style={styles.backBtn} activeOpacity={0.7}>
          <Icon name="arrow-left" size={18} color="#1D4ED8" />
          <Text style={styles.backBtnText}>Back to My Applications</Text>
        </TouchableOpacity>

        <ApplicationHeaderCard
          app={app}
          isBulk={isBulk}
          isDesktop={isDesktop}
          appApplicantsCount={appApplicants.length}
          statusBg={statusBg}
          statusColor={statusColor}
          resolvedServiceVariant={resolvedServiceVariant}
          applicationType={applicationTypeLabel}
          elements={elementsLabel}
          primaryName={primaryName}
          docsCount={docs.length}
          onApplyModification={handleOpenModificationConfirm}
          isApplyingModification={isCreatingModification}
        />

        {/* Active Renewal or Proceeded Official Application Banner */}
        {app.hasActiveRenewal && (
          <View
            style={{
              backgroundColor: '#EFF6FF',
              borderColor: '#60A5FA',
              borderWidth: 1,
              borderRadius: 12,
              padding: 16,
              marginBottom: 16,
              flexDirection: isDesktop ? 'row' : 'column',
              alignItems: isDesktop ? 'center' : 'flex-start',
              justifyContent: 'space-between',
              gap: 12,
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1 }}>
              <Icon name={isAssessmentOnly ? 'check-circle' : 'refresh-cw'} size={20} color="#2563EB" />
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 14, fontWeight: '700', color: '#1E40AF' }}>
                  {isAssessmentOnly ? 'Official Application Submitted' : 'Renewal Application in Progress'}
                </Text>
                <Text style={{ fontSize: 13, color: '#1E3A8A', marginTop: 2 }}>
                  {isAssessmentOnly
                    ? `An official application has been created from this pre-assessment (Reference #${app.activeRenewalReferenceNumber ?? 'N/A'}).`
                    : `A renewal application has been filed for this license (Reference #${app.activeRenewalReferenceNumber ?? 'N/A'}).`}
                </Text>
              </View>
            </View>
            {app.activeRenewalApplicationId ? (
              <TouchableOpacity
                onPress={() => {
                  if (app.activeRenewalApplicationId) {
                    openApplicationDetail(app.activeRenewalApplicationId);
                  }
                }}
                activeOpacity={0.8}
                style={{
                  backgroundColor: '#1D4ED8',
                  paddingHorizontal: 14,
                  paddingVertical: 8,
                  borderRadius: 8,
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 6,
                  alignSelf: isDesktop ? 'auto' : 'flex-end',
                }}
              >
                <Icon name="external-link" size={13} color="#FFFFFF" />
                <Text style={{ color: '#FFFFFF', fontWeight: '700', fontSize: 12 }}>
                  {isAssessmentOnly ? 'View Official Application' : 'View Renewal'}
                </Text>
              </TouchableOpacity>
            ) : null}
          </View>
        )}

        {/* Eligible for Renewal Banner */}
        {isEligibleForRenewal(app, renewalWindowDays) && (() => {
          const daysRemaining = getRenewalDaysRemaining(app);
          const isExpired = daysRemaining !== null && daysRemaining <= 0;
          const isOnDay = daysRemaining === 0;
          const latestDoc = Array.isArray(app.issuedDocumentDetails) && app.issuedDocumentDetails.length > 0
            ? app.issuedDocumentDetails.find((d) => d.expiryDate) ?? app.issuedDocumentDetails[0]
            : undefined;
          const formattedExpiry = latestDoc?.expiryDate
            ? new Date(latestDoc.expiryDate).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' })
            : undefined;

          return (
            <View
              style={{
                backgroundColor: isExpired ? '#FEF2F2' : '#FFFBEB',
                borderColor: isExpired ? '#FECACA' : '#FDE68A',
                borderWidth: 1,
                borderRadius: 12,
                padding: 16,
                marginBottom: 16,
                flexDirection: isDesktop ? 'row' : 'column',
                alignItems: isDesktop ? 'center' : 'flex-start',
                justifyContent: 'space-between',
                gap: 12,
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1 }}>
                <Icon
                  name={isExpired ? 'alert-triangle' : 'refresh-cw'}
                  size={22}
                  color={isExpired ? '#DC2626' : '#D97706'}
                />
                <View style={{ flex: 1 }}>
                  <Text
                    style={{
                      fontSize: 14,
                      fontWeight: '700',
                      color: isExpired ? '#991B1B' : '#92400E',
                    }}
                  >
                    {isOnDay
                      ? 'Notice: Permit / License Expires Today'
                      : isExpired
                      ? 'Notice: Permit / License Has Expired'
                      : `Permit / License Expiring Soon (${daysRemaining} Days Remaining)`}
                  </Text>
                  <Text
                    style={{
                      fontSize: 13,
                      color: isExpired ? '#B91C1C' : '#B45309',
                      marginTop: 2,
                    }}
                  >
                    {isExpired && formattedExpiry
                      ? `Your application has been expired on ${formattedExpiry}. Please submit your renewal application immediately.`
                      : 'Statutory renewal is available now. The new validity period will attach directly to the original expiration date.'}
                  </Text>
                </View>
              </View>
              <TouchableOpacity
                onPress={() => onRenew?.(app)}
                activeOpacity={0.8}
                style={{
                  backgroundColor: isExpired ? '#DC2626' : '#D97706',
                  paddingHorizontal: 16,
                  paddingVertical: 10,
                  borderRadius: 8,
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 6,
                  alignSelf: isDesktop ? 'auto' : 'flex-end',
                }}
              >
                <Icon name="refresh-cw" size={14} color="#FFFFFF" />
                <Text style={{ color: '#FFFFFF', fontWeight: '700', fontSize: 13 }}>
                  Renew Application
                </Text>
              </TouchableOpacity>
            </View>
          );
        })()}

        {/* Returned for Correction Alert Banner — strictly for Evaluator -> Client returns */}
        {isReturnedForCorrection && (
          <View
            style={{
              backgroundColor: '#FEF2F2',
              borderColor: '#F87171',
              borderWidth: 1,
              borderRadius: 12,
              padding: 16,
              marginBottom: 16,
              flexDirection: isDesktop ? 'row' : 'column',
              alignItems: isDesktop ? 'center' : 'flex-start',
              justifyContent: 'space-between',
              gap: 12,
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 12, flex: 1 }}>
              <Icon name="alert-triangle" size={20} color="#DC2626" />
              <View style={{ flex: 1 }}>
                <Text
                  style={{
                    fontFamily: TYPOGRAPHY.fonts.primary,
                    fontSize: 15,
                    fontWeight: TYPOGRAPHY.weights.bold,
                    color: '#991B1B',
                    marginBottom: 4,
                  }}
                >
                  Application Returned for Correction
                </Text>
                <Text
                  style={{
                    fontFamily: TYPOGRAPHY.fonts.primary,
                    fontSize: 13,
                    color: '#7F1D1D',
                    lineHeight: 18,
                  }}
                >
                  {app.remarks || 'The evaluating officer has returned this application. Please review the deficiency notice and update any required documents below before resubmitting.'}
                </Text>
              </View>
            </View>

            {isReturnedForCorrection && (
              <TouchableOpacity
                onPress={handleOpenEditReturnedModal}
                activeOpacity={0.8}
                style={{
                  backgroundColor: '#DC2626',
                  paddingHorizontal: 16,
                  paddingVertical: 10,
                  borderRadius: 8,
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 6,
                  alignSelf: isDesktop ? 'center' : 'flex-end',
                }}
              >
                <Icon name="edit-3" size={14} color="#FFFFFF" />
                <Text style={{ color: '#FFFFFF', fontWeight: '700', fontSize: 13 }}>
                  Edit Application
                </Text>
              </TouchableOpacity>
            )}
          </View>
        )}

        <View style={styles.tabContentList}>
          <ApplicationProgressStepper
            currentStepIndex={currentStepIndex}
            serviceCategory={app.serviceCategory}
            serviceName={app.serviceName}
            status={app.rawStatus || app.status}
            remarks={app.remarks}
            isAssessmentOnly={isAssessmentOnly}
            isFeedbackPending={isFeedbackPending}
            hasSubmittedFeedback={hasSubmittedFeedback}
          />

          <ClientBillingNoticeCard
            app={app}
            isDesktop={isDesktop}
            onProceedToPayment={() => setIsPaymentModalOpen(true)}
            onViewReports={(tab) => {
              openReportsModal(tab || previewMeta.defaultReportTab, isBulk ? effectiveSelectedApplicant?.id : undefined);
            }}
            onViewSoa={() => openReportsModal('soa')}
            onViewOp={() => openReportsModal('op')}
            onViewOr={() => openReportsModal('or')}
            onConvertToReal={() => setIsConvertToRealModalOpen(true)}
            onRequestReassessment={() => setIsReassessmentModalOpen(true)}
            onOpenOfficialApplication={(targetId) => openApplicationDetail(targetId)}
            isFeedbackPending={isFeedbackPending}
            isFeedbackOptionalAvailable={isFeedbackOptionalAvailable}
            hasSkippedOptionalFeedback={hasSkippedOptionalFeedback}
            hasSubmittedFeedback={hasSubmittedFeedback}
            feedbackRating={feedbackStatus?.rating ?? null}
            onOpenFeedbackModal={() => {
              setPendingIssuedUnlock(null);
              setIsFeedbackModalOpen(true);
            }}
            onSkipOptionalFeedback={() => {
              markOptionalFeedbackSkipped();
            }}
          />

          {isBulk ? (
            <BulkApplicantsSection
              app={app}
              appApplicants={appApplicants}
              totalSubmitted={totalSubmitted}
              approvedCount={approvedCount}
              declinedCount={declinedCount}
              pendingCount={pendingCount}
              tableSearch={tableSearch}
              setTableSearch={setTableSearch}
              tablePage={tablePage}
              setTablePage={setTablePage}
              totalPages={totalPages}
              pagedApplicants={pagedApplicants}
              selectedApplicant={effectiveSelectedApplicant}
              onSelectApplicant={setSelectedApplicant}
              selectedApplicantFormFields={selectedApplicantFormFields}
              selectedApplicantDocs={selectedApplicantDocs}
              isExamService={isExamService}
              scheduleSummaryText={scheduleSummaryText}
              variantLabel={variantLabel}
              isDesktop={isDesktop}
              onPreviewFile={(uri, name) => handleSetPreviewCustomDoc({ uri, name })}
              onPreviewDoc={handlePreviewDoc}
              onPreviewCustomDoc={handleSetPreviewCustomDoc}
              onDownloadDoc={handleGuardedDownloadDoc}
              previewLoadingId={previewLoadingId}
              setPreviewLoadingId={setPreviewLoadingId}
              canEditRequirements={isReturnedForCorrection}
              uploadingDocId={uploadingDocId}
              deletingAttachmentId={deletingAttachmentId}
              onUploadRequirement={handleUploadRequirement}
              onAddRequirementFiles={handleAddRequirementFiles}
              onDeleteRequirementAttachment={handleDeleteRequirementAttachment}
              canApplyForModification={Boolean(app.canApplyForModification)}
              selectedModificationIds={selectedModificationIds}
              eligibleModificationIds={eligibleModificationIds}
              onToggleModificationId={handleToggleModificationId}
              onToggleSelectAllModification={handleToggleSelectAllModification}
              onApplyBulkModification={handleOpenModificationConfirm}
              isApplyingModification={isCreatingModification}
            />
          ) : (
            <SingleApplicantSection
              app={app}
              singleApplicant={singleApplicant}
              primaryName={primaryName}
              formFieldValues={formFieldValues}
              isExamService={isExamService}
              scheduleSummaryText={scheduleSummaryText}
              variantLabel={variantLabel}
              applicationType={applicationTypeLabel}
              elements={elementsLabel}
              isDesktop={isDesktop}
              docs={docs}
              onPreviewFile={(uri, name) => handleSetPreviewCustomDoc({ uri, name })}
              onPreviewDoc={handlePreviewDoc}
              onPreviewCustomDoc={handleSetPreviewCustomDoc}
              onDownloadDoc={handleGuardedDownloadDoc}
              previewLoadingId={previewLoadingId}
              setPreviewLoadingId={setPreviewLoadingId}
              canEditRequirements={isReturnedForCorrection}
              uploadingDocId={uploadingDocId}
              deletingAttachmentId={deletingAttachmentId}
              onUploadRequirement={handleUploadRequirement}
              onAddRequirementFiles={handleAddRequirementFiles}
              onDeleteRequirementAttachment={handleDeleteRequirementAttachment}
            />
          )}
        </View>
      </View>

      <DocumentPreviewSection
        app={app}
        primaryName={primaryName}
        previewDoc={previewDoc}
        onClose={() => setPreviewDoc(null)}
        onDownloadDoc={handleGuardedDownloadDoc}
      />
      <CustomDocPreviewModal
        previewCustomDoc={previewCustomDoc}
        onClose={() => handleSetPreviewCustomDoc(null)}
        allowEditImage={isReturnedForCorrection}
        onSaveEditedImage={
          isReturnedForCorrection
            ? (result: EditedImageResult) => {
                const blobToUpload = result.file ?? result.blob;
                if (previewCustomDoc === null || !(blobToUpload instanceof Blob)) return;
                const syntheticDoc: ApplicationDocument = {
                  id: previewCustomDoc.requirementId || previewCustomDoc.referenceNumber || 'preview-doc',
                  name: result.name || previewCustomDoc.name,
                  requirementName: previewCustomDoc.category || previewCustomDoc.name,
                  requirementId: previewCustomDoc.requirementId,
                  serviceVariantRequirementId: previewCustomDoc.serviceVariantRequirementId,
                  applicantId: previewCustomDoc.applicantId,
                  category: 'ATTACHMENT',
                  type: 'IMAGE',
                  size: `${Math.max(1, Math.round(blobToUpload.size / 1024))} KB`,
                  uploadedAt: new Date().toISOString(),
                  url: result.uri,
                };
                void uploadResolvedRequirementFile(syntheticDoc, undefined, blobToUpload, result.name || 'document_cropped.jpg', {
                  replaceSubmittedRequirementId: previewCustomDoc.submittedRequirementId,
                });
                handleSetPreviewCustomDoc({
                  ...previewCustomDoc,
                  uri: result.uri,
                  name: result.name,
                });
              }
            : undefined
        }
        onDownload={(file) => {
          if (typeof file === 'object' && file !== null && 'name' in file) {
            const rawCategory = typeof file?.category === 'string' ? file.category : 'ATTACHMENT';
            let catVal: ApplicationDocument['category'] = 'ATTACHMENT';
            if (rawCategory === 'ADMISSION_SLIP' || rawCategory === 'RECEIPT' || rawCategory === 'SOA' || rawCategory === 'ISSUED_PERMIT') {
              catVal = rawCategory;
            }
            const docToDownload: ApplicationDocument = {
              id: previewCustomDoc?.referenceNumber || 'doc-preview',
              name: typeof file?.name === 'string' ? file.name : 'document',
              category: catVal,
              type: file?.type === 'IMAGE' ? 'IMAGE' : file?.type === 'DOCX' ? 'DOCX' : file?.type === 'ZIP' ? 'ZIP' : 'PDF',
              size: (typeof file?.size === 'string' || typeof file?.size === 'number') ? String(file.size) : '350 KB',
              uploadedAt: (typeof file?.uploadedAt === 'string' ? file.uploadedAt : null) || app.submittedAt || new Date().toISOString(),
              url: typeof file?.uri === 'string' ? file.uri : '',
            };
            handleGuardedDownloadDoc(docToDownload);
          }
        }}
      />
      <ClientSoaOpPreviewModal
        visible={soaOpModalVisible}
        app={app}
        initialTab={soaOpInitialTab}
        initialApplicantId={soaOpInitialApplicantId}
        isIssuedLockedByFeedback={isFeedbackPending}
        onRequestFeedback={() => {
          setPendingIssuedUnlock({ applicantId: soaOpInitialApplicantId });
          setSoaOpModalVisible(false);
          setIsFeedbackModalOpen(true);
        }}
        onClose={() => setSoaOpModalVisible(false)}
        onProceedToPayment={() => setIsPaymentModalOpen(true)}
      />
      {typeof app.id === 'string' && app.id.trim().length > 0 && (
        <PreReleaseFeedbackModal
          visible={isFeedbackModalOpen}
          applicationId={app.id}
          tenantId={resolveApplicationTenantId(app) ?? feedbackStatus?.tenantId ?? null}
          officeName={app.office || app.tenantName || ''}
          serviceName={app.serviceName}
          referenceNumber={app.referenceNumber}
          senderName={primaryName}
          senderEmail={singleApplicant?.email || app.email || ''}
          defaultClientType={
            isBulk || (app.mode === 'SINGLE' && app.applicantType === 'COMPANY')
              ? 'Business'
              : 'Citizen'
          }
          defaultRegionOfResidence={app.region || ''}
          isRequired={requireFeedbackBeforeRelease}
          unlockActionLabel={
            pendingIssuedUnlock !== null
              ? requireFeedbackBeforeRelease
                ? 'Submit Feedback & Unlock Document'
                : 'Submit Feedback & View Document'
              : 'Submit Feedback'
          }
          skipActionLabel={pendingIssuedUnlock !== null ? 'Skip & View Document' : 'Skip'}
          onClose={() => {
            setIsFeedbackModalOpen(false);
            setPendingIssuedUnlock(null);
          }}
          onSkip={() => {
            markOptionalFeedbackSkipped();
            setIsFeedbackModalOpen(false);
            const pendingTarget = pendingIssuedUnlock;
            setPendingIssuedUnlock(null);
            if (pendingTarget?.downloadDoc !== undefined && onDownloadDoc !== undefined) {
              onDownloadDoc(pendingTarget.downloadDoc);
            } else if (pendingTarget !== null) {
              setSoaOpInitialTab('issued');
              setSoaOpInitialApplicantId(pendingTarget.applicantId);
              setSoaOpModalVisible(true);
            }
          }}
          onSubmitted={(submitted) => {
            markCompletedOptimistically(submitted.id, submitted.rating);
            setIsFeedbackModalOpen(false);
            toast.success(
              'NTC CSM Feedback Submitted',
              pendingIssuedUnlock !== null
                ? 'Thank you! Your official document is now ready.'
                : 'Thank you for your feedback!'
            );
            void refreshFeedbackStatus();
            if (pendingIssuedUnlock?.downloadDoc !== undefined && onDownloadDoc !== undefined) {
              const docToDownload = pendingIssuedUnlock.downloadDoc;
              setPendingIssuedUnlock(null);
              onDownloadDoc(docToDownload);
            } else if (pendingIssuedUnlock !== null) {
              const targetApplicantId = pendingIssuedUnlock.applicantId;
              setPendingIssuedUnlock(null);
              setSoaOpInitialTab('issued');
              setSoaOpInitialApplicantId(targetApplicantId);
              setSoaOpModalVisible(true);
            }
          }}
        />
      )}
      <ClientPaymentSubmissionModal
        visible={isPaymentModalOpen}
        app={app}
        onClose={() => setIsPaymentModalOpen(false)}
        onSuccess={() => {
          setAppState((prev) => ({
            ...prev,
            status: 'PAYMENT_SUBMITTED',
            remarks: 'Payment submitted via client. Waiting for Cashier verification.',
            op: prev.op ? { ...prev.op, status: 'Processing' } : {
              id: 'op-submitted',
              opNumber: prev.opNumber || '',
              status: 'Processing',
              amountDue: prev.totalAmountDue || 0,
              amountReceived: 0,
            },
          }));
          refetch();
        }}
      />
      <ConvertToRealModal
        visible={isConvertToRealModalOpen}
        app={app}
        onClose={() => setIsConvertToRealModalOpen(false)}
        onConfirm={handleConvertToReal}
        isLoading={isConverting}
      />
      <ReassessmentModal
        visible={isReassessmentModalOpen}
        onClose={() => setIsReassessmentModalOpen(false)}
        onSubmit={handleRequestReassessment}
        isLoading={isReprocessing}
      />
      <EditReturnedApplicationModal
        visible={isEditReturnedModalOpen}
        app={app}
        onClose={() => setIsEditReturnedModalOpen(false)}
        onSuccess={() => {
          setIsEditReturnedModalOpen(false);
          setAppState((prev) => ({
            ...prev,
            status: 'FOR_EVALUATION',
            rawStatus: 'Evaluating',
          }));
          toast.success(
            'Application Updated & Resubmitted',
            'Your updated application has been returned directly to the evaluating officer for continued review.'
          );
          refetch();
        }}
      />
      {pendingIdPhotoCrop !== null && (
        <ImageCropRotateModal
          visible={true}
          imageUri={pendingIdPhotoCrop.uri}
          fileName={pendingIdPhotoCrop.fileName}
          title={`Crop 1×1 Photo · ${pendingIdPhotoCrop.doc.requirementName || pendingIdPhotoCrop.doc.name}`}
          mode="id-photo-1x1"
          onClose={closePendingIdPhotoCrop}
          onApply={(res) => {
            void handleApplyPendingIdPhotoCrop(res);
          }}
          allowDownload={false}
        />
      )}
      <ConfirmationDialog
        visible={isModificationConfirmOpen}
        title="Apply for Modification"
        message={
          isBulk
            ? `Creates a new ${selectedModificationIds.length > 1 ? 'Bulk' : 'Single'} Modification application for ${selectedModificationIds.length} selected item${selectedModificationIds.length === 1 ? '' : 's'} under ${app.serviceName}.`
            : `Creates a new Modification application for ${app.serviceName} pre-filled with your current details.`
        }
        iconName="edit-3"
        errorMessage={modificationError}
        onClose={() => {
          if (!isCreatingModification) {
            setIsModificationConfirmOpen(false);
            setModificationError(null);
          }
        }}
        actions={[
          {
            text: 'Cancel',
            style: 'cancel',
            disabled: isCreatingModification,
            onPress: () => {
              setIsModificationConfirmOpen(false);
              setModificationError(null);
            },
          },
          {
            text: 'Continue',
            style: 'default',
            iconName: 'edit-3',
            loading: isCreatingModification,
            disabled: isCreatingModification,
            onPress: () => void handleConfirmApplyModification(),
          },
        ]}
      />
    </ScrollView>
  );
}
