import { useState, useEffect, useCallback } from 'react';
import { Platform } from 'react-native';
import { applicationService, parseApiError, usePublicSystemConfig } from '@edge/api';
import { Application } from '../../../data/applicationsData';
import { ClientReportTab, PreviewViewFormat, OrTemplateOrientation } from './clientSoaOpPreviewTypes';
import {
  getPreviewApplicationMetadata,
  handlePrintDocument,
  handleDownloadSpecificDocument,
  isBillingReportTab,
} from './clientSoaOpPreviewHelpers';

export function useClientSoaOpPreview(
  app: Application,
  visible: boolean,
  initialTab: ClientReportTab = 'form',
  initialApplicantId?: string,
  isIssuedLockedByFeedback = false,
  onRequestFeedback?: () => void
) {
  const meta = getPreviewApplicationMetadata(app);
  const { config: publicSystemConfig } = usePublicSystemConfig();

  const resolveValidTab = (requestedTab: ClientReportTab): ClientReportTab => {
    if (meta.availableTabs.includes(requestedTab)) {
      return requestedTab;
    }
    return meta.defaultReportTab;
  };

  const [activeTab, setActiveTabState] = useState<ClientReportTab>(() => resolveValidTab(initialTab));
  const [viewFormat, setViewFormat] = useState<PreviewViewFormat>('pdf');
  const [pdfBlobUrl, setPdfBlobUrl] = useState<string | null>(null);
  const [isLoadingPdf, setIsLoadingPdf] = useState<boolean>(false);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState<number>(0);
  const [showActionMenu, setShowActionMenu] = useState<boolean>(false);
  const [orTemplate, setOrTemplate] = useState<OrTemplateOrientation>('landscape');
  const [selectedOrNumber, setSelectedOrNumber] = useState<string | null>(null);
  const [selectedApplicantId, setSelectedApplicantId] = useState<string | null>(null);

  const effectiveSelectedOr =
    selectedOrNumber !== null && meta.orList.includes(selectedOrNumber)
      ? selectedOrNumber
      : meta.orList.length > 0
        ? meta.orList[0]
        : null;

  const effectiveSelectedApplicantId =
    meta.bulkApplicants.length > 0
      ? selectedApplicantId !== null && meta.bulkApplicants.some((a) => a.id === selectedApplicantId)
        ? selectedApplicantId
        : meta.bulkApplicants[0].id
      : meta.primaryApplicantId;

  const supportsGridView = isBillingReportTab(activeTab);

  const setActiveTab = useCallback((nextTab: ClientReportTab) => {
    setActiveTabState(nextTab);
    if (!isBillingReportTab(nextTab)) {
      setViewFormat('pdf');
    }
  }, []);

  useEffect(() => {
    if (visible) {
      const nextTab = meta.availableTabs.includes(initialTab) ? initialTab : meta.defaultReportTab;
      setActiveTabState(nextTab);
      setViewFormat('pdf');
      setOrTemplate('landscape');
      setShowActionMenu(false);
      setSelectedOrNumber(meta.orList.length > 0 ? meta.orList[0] : null);
      if (
        typeof initialApplicantId === 'string' &&
        initialApplicantId.trim().length > 0 &&
        meta.bulkApplicants.some((a) => a.id === initialApplicantId.trim())
      ) {
        setSelectedApplicantId(initialApplicantId.trim());
      } else {
        setSelectedApplicantId(meta.bulkApplicants.length > 0 ? meta.bulkApplicants[0].id : meta.primaryApplicantId);
      }
    }
  }, [visible, initialTab, initialApplicantId, app.id]);

  useEffect(() => {
    if (!showActionMenu) return;
    const handleOutsideClick = () => setShowActionMenu(false);
    if (typeof window !== 'undefined') {
      const timer = setTimeout(() => {
        window.addEventListener('click', handleOutsideClick);
        window.addEventListener('blur', handleOutsideClick);
      }, 50);
      return () => {
        clearTimeout(timer);
        window.removeEventListener('click', handleOutsideClick);
        window.removeEventListener('blur', handleOutsideClick);
      };
    }
  }, [showActionMenu]);

  useEffect(() => {
    let active = true;
    let createdUrl: string | null = null;

    if (
      visible &&
      Platform.OS === 'web' &&
      (viewFormat === 'pdf' || !isBillingReportTab(activeTab)) &&
      !(activeTab === 'issued' && isIssuedLockedByFeedback) &&
      typeof app.id === 'string' &&
      app.id.trim().length > 0
    ) {
      setIsLoadingPdf(true);
      setPdfError(null);
      setPdfBlobUrl(null);

      const loadBlob = async () => {
        try {
          const cleanAppId = app.id.trim();
          const selectedOr = effectiveSelectedOr !== null ? effectiveSelectedOr : undefined;
          const applicantParam =
            effectiveSelectedApplicantId !== null && effectiveSelectedApplicantId.trim().length > 0
              ? effectiveSelectedApplicantId.trim()
              : undefined;

          const [blob, err] =
            activeTab === 'form'
              ? await applicationService.previewApplicationFormPdf(cleanAppId, applicantParam)
              : activeTab === 'issued'
                ? await applicationService.previewIssuedDocumentPdf(
                    cleanAppId,
                    applicantParam ? { applicantId: applicantParam } : undefined
                  )
                : activeTab === 'soa'
                  ? await applicationService.previewSoaPdf(cleanAppId, selectedOr)
                  : activeTab === 'op'
                    ? await applicationService.previewOpPdf(cleanAppId, selectedOr)
                    : await applicationService.previewOrPdf(cleanAppId, selectedOr, orTemplate);

          if (!active) return;
          if (err !== null || blob === null) {
            const errLower = typeof err === 'string' ? err.toLowerCase() : '';
            if (
              activeTab === 'issued' &&
              onRequestFeedback !== undefined &&
              (errLower.includes('feedback_required') ||
                errLower.includes('428') ||
                errLower.includes('client satisfaction'))
            ) {
              setIsLoadingPdf(false);
              onRequestFeedback();
              return;
            }
            const fallbackLabel =
              activeTab === 'form'
                ? 'Application Form'
                : activeTab === 'issued'
                  ? meta.issuedDocLabel
                  : activeTab.toUpperCase();
            const errDetail =
              typeof err === 'string' && err.trim().length > 0
                ? err
                : `Unable to load official ${fallbackLabel} PDF template.`;
            setPdfError(errDetail);
            setIsLoadingPdf(false);
            return;
          }

          if (typeof window !== 'undefined') {
            const typedBlob = new Blob([blob], { type: 'application/pdf' });
            createdUrl = window.URL.createObjectURL(typedBlob);
            setPdfBlobUrl(createdUrl);
            setIsLoadingPdf(false);
          }
        } catch (fetchErr: unknown) {
          if (!active) return;
          console.error('[useClientSoaOpPreview] Official PDF load failed:', fetchErr);
          setPdfError(parseApiError(fetchErr, 'Unable to load the official PDF. Please try again.'));
          setIsLoadingPdf(false);
        }
      };

      void loadBlob();
    } else {
      setIsLoadingPdf(false);
      setPdfError(null);
    }

    return () => {
      active = false;
      if (createdUrl !== null && typeof window !== 'undefined') {
        window.URL.revokeObjectURL(createdUrl);
      }
    };
  }, [
    visible,
    app.id,
    activeTab,
    viewFormat,
    reloadKey,
    effectiveSelectedOr,
    orTemplate,
    effectiveSelectedApplicantId,
    isIssuedLockedByFeedback,
  ]);

  const handlePrint = () => {
    if (activeTab === 'issued' && isIssuedLockedByFeedback) {
      if (onRequestFeedback !== undefined) {
        onRequestFeedback();
      }
      return;
    }
    void handlePrintDocument(
      app,
      activeTab,
      effectiveSelectedOr,
      orTemplate,
      effectiveSelectedApplicantId,
      publicSystemConfig.reportLogos
    );
  };

  const handleDownloadDoc = (targetDoc: ClientReportTab, targetOrNumber?: string) => {
    if (targetDoc === 'issued' && isIssuedLockedByFeedback) {
      if (onRequestFeedback !== undefined) {
        onRequestFeedback();
      }
      return;
    }
    void handleDownloadSpecificDocument(
      app,
      targetDoc,
      targetOrNumber,
      effectiveSelectedOr,
      orTemplate,
      effectiveSelectedApplicantId
    );
  };

  const handleReload = () => setReloadKey((k) => k + 1);

  return {
    ...meta,
    activeTab,
    setActiveTab,
    supportsGridView,
    viewFormat,
    setViewFormat,
    orTemplate,
    setOrTemplate,
    pdfBlobUrl,
    isLoadingPdf,
    pdfError,
    showActionMenu,
    setShowActionMenu,
    effectiveSelectedOr,
    selectedOrNumber,
    setSelectedOrNumber,
    effectiveSelectedApplicantId,
    setSelectedApplicantId,
    handlePrint,
    handleDownloadDoc,
    handleReload,
  };
}
