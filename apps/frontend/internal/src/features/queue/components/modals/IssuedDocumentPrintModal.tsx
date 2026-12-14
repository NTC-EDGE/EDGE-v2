import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  StyleSheet,
  View,
  Text,
  Modal,
  ScrollView,
  TouchableOpacity,
  TextInput,
  useWindowDimensions,
  Platform,
  ActivityIndicator,
  Animated,
  Linking,
} from 'react-native';
import {
  COLORS,
  useTheme,
  Icon as Lucide,
  SPACING,
  RADIUS,
  SHADOWS,
  TYPOGRAPHY,
  toast,
} from '@edge/ui';
import {
  applicationService,
  parseApiError,
  storageService,
  ApplicantRequirementItemDto,
  ApplicationFeedbackStatusDto,
  resolveEffectiveTenantId,
  resolveIssuanceProfile,
} from '@edge/api';
import { useAuthContext } from '../../../auth/context/AuthContext';
import { ApplicationData } from '../../../../types/application';
import {
  PaperSize,
  PrintOutputMode,
  PageOrientation,
  DocumentPrintOptions,
  ACCOUNTABLE_FORM_TEMPLATES,
} from '../../types/documentPrintTypes';
import {
  findMatchingTemplate,
  getEligibleTemplatesForApplication,
  buildAccountableFieldValuesMap,
  generateAccountableFormOverlayHtml,
  generateAlignmentTestSheetHtml,
  openDocumentPrintWindow,
} from '../../utils/documentPrintGenerator';
import { usePrinterCalibration } from '../../hooks/usePrinterCalibration';
import { AccountableFormCalibrationCanvas } from '../calibration/AccountableFormCalibrationCanvas';
import { CalibrationInspectorPanel } from '../calibration/CalibrationInspectorPanel';
import { countModifiedFields } from '../../utils/calibrationGeometry';
import { ClientFeedbackStatusBanner } from '../../features/walkInFeedback/components/ClientFeedbackStatusBanner';

const AVAILABLE_PAPER_SIZES: readonly PaperSize[] = ['letter', 'a4', 'folio', 'legal'];

interface PdfLoadBarProps {
  height?: number;
}

function PdfLoadBar({ height = 5 }: PdfLoadBarProps) {
  const { colors, isDark } = useTheme();
  const anim = useRef(new Animated.Value(0)).current;
  const [containerWidth, setContainerWidth] = useState(300);

  useEffect(() => {
    const loop = Animated.loop(
      Animated.timing(anim, {
        toValue: 1,
        duration: 1200,
        useNativeDriver: false,
      })
    );
    loop.start();
    return () => loop.stop();
  }, [anim]);

  const translateX = anim.interpolate({
    inputRange: [0, 1],
    outputRange: [-containerWidth * 0.4, containerWidth],
  });

  return (
    <View
      onLayout={(e) => {
        const w = e.nativeEvent.layout.width;
        if (w > 0) {
          setContainerWidth(w);
        }
      }}
      style={{
        width: '100%',
        height,
        backgroundColor: isDark ? colors.neutral[800] : colors.neutral[200],
        borderRadius: height / 2,
        overflow: 'hidden',
        position: 'relative',
      }}
    >
      <Animated.View
        style={{
          position: 'absolute',
          top: 0,
          bottom: 0,
          width: '35%',
          backgroundColor: isDark ? colors.brand[400] : colors.brand[600],
          borderRadius: height / 2,
          transform: [{ translateX }],
        }}
      />
    </View>
  );
}

interface IssuedDocumentPrintModalProps {
  visible: boolean;
  app: ApplicationData;
  initialOptions?: Partial<DocumentPrintOptions>;
  onClose: () => void;
}

export type IssuedPrintTargetMode = 'pdf' | 'accountable' | 'calibration';

export function IssuedDocumentPrintModal({
  visible,
  app,
  initialOptions,
  onClose,
}: IssuedDocumentPrintModalProps) {
  const { colors, isDark } = useTheme();
  const { width } = useWindowDimensions();
  const isDesktop = width >= 992;
  const { user, clerkUser } = useAuthContext();
  const activeUserId = user?.id ?? clerkUser?.id ?? null;

  const eligibleTemplates = useMemo(() => {
    return getEligibleTemplatesForApplication(app, 'issuance');
  }, [app]);

  const defaultTemplate = useMemo(() => {
    return eligibleTemplates[0] ?? findMatchingTemplate(app);
  }, [eligibleTemplates, app]);

  const [activeTarget, setActiveTarget] = useState<IssuedPrintTargetMode>('pdf');
  const [selectedApplicantId, setSelectedApplicantId] = useState<string>('ALL');

  const applicantsList = app.applicantsList ?? [];
  const isBulkApp =
    app.applicationType === 'BULK' ||
    app.mode === 'Bulk' ||
    applicantsList.length > 1;
  const selectedApplicant = useMemo(
    () => (selectedApplicantId !== 'ALL' ? applicantsList.find((a) => a.id === selectedApplicantId) : undefined),
    [applicantsList, selectedApplicantId]
  );
  const effectiveApplicantId = selectedApplicant?.id;
  const effectiveApp = useMemo<ApplicationData>(() => {
    if (!selectedApplicant) return app;
    return {
      ...app,
      applicant: selectedApplicant.name || app.applicant,
      basicInfo: selectedApplicant.basicInfo ?? app.basicInfo,
      address: {
        streetAddress: selectedApplicant.streetAddress || selectedApplicant.address || app.address?.streetAddress || '',
        address: selectedApplicant.address || selectedApplicant.streetAddress || app.address?.address || '',
        barangay: selectedApplicant.barangay || app.address?.barangay || '',
        city: selectedApplicant.city || app.address?.city || '',
        province: selectedApplicant.province || app.address?.province || '',
        region: selectedApplicant.region || app.address?.region || '',
        zipCode: selectedApplicant.zipCode || app.address?.zipCode || '',
      },
      applicantsList: [selectedApplicant],
    };
  }, [app, selectedApplicant]);

  // Printing Configurations
  const [outputMode, setOutputMode] = useState<PrintOutputMode>(
    initialOptions?.outputMode || 'plain_paper'
  );
  const [paperSize, setPaperSize] = useState<PaperSize>(
    initialOptions?.paperSize || defaultTemplate.defaultPaperSize || 'letter'
  );
  const [orientation, setOrientation] = useState<PageOrientation>(
    initialOptions?.orientation || defaultTemplate.defaultOrientation || 'portrait'
  );
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>(
    initialOptions?.selectedTemplateId &&
      eligibleTemplates.some((t) => t.id === initialOptions.selectedTemplateId)
      ? initialOptions.selectedTemplateId
      : defaultTemplate.id
  );

  // Keep selected template strictly locked within eligibleTemplates when switching applications
  useEffect(() => {
    if (!eligibleTemplates.some((t) => t.id === selectedTemplateId)) {
      setSelectedTemplateId(defaultTemplate.id);
    }
  }, [eligibleTemplates, selectedTemplateId, defaultTemplate.id]);

  const [showGhostWatermark, setShowGhostWatermark] = useState<boolean>(true);

  // Custom Size Inputs
  const [customWidthMm, setCustomWidthMm] = useState<string>('215.9');
  const [customHeightMm, setCustomHeightMm] = useState<string>('279.4');

  const activeTemplate = useMemo(() => {
    return ACCOUNTABLE_FORM_TEMPLATES.find((t) => t.id === selectedTemplateId) || defaultTemplate;
  }, [selectedTemplateId, defaultTemplate]);

  const parsedCustomWidthMm = parseFloat(customWidthMm);
  const parsedCustomHeightMm = parseFloat(customHeightMm);

  const calib = usePrinterCalibration({
    profileId: selectedTemplateId,
    template: activeTemplate,
    userId: activeUserId,
    paperSize,
    orientation,
    customWidthMm: Number.isNaN(parsedCustomWidthMm) ? 215.9 : parsedCustomWidthMm,
    customHeightMm: Number.isNaN(parsedCustomHeightMm) ? 279.4 : parsedCustomHeightMm,
    enabled: visible,
    onHydratePaperOptions: (loaded) => {
      if (loaded !== null) {
        if (loaded.paperSize !== undefined) setPaperSize(loaded.paperSize);
        if (loaded.outputMode !== undefined) setOutputMode(loaded.outputMode);
        if (loaded.orientation !== undefined) setOrientation(loaded.orientation);
        if (typeof loaded.customWidthMm === 'number') setCustomWidthMm(String(loaded.customWidthMm));
        if (typeof loaded.customHeightMm === 'number') setCustomHeightMm(String(loaded.customHeightMm));
      } else {
        setPaperSize(activeTemplate.defaultPaperSize);
        setOrientation(activeTemplate.defaultOrientation);
        setCustomWidthMm(String(activeTemplate.dimensions.widthMm));
        setCustomHeightMm(String(activeTemplate.dimensions.heightMm));
      }
    },
  });

  // Real Cloud PDF Preview State
  const [pdfBlobUrl, setPdfBlobUrl] = useState<string | null>(null);
  const [isLoadingPdf, setIsLoadingPdf] = useState<boolean>(false);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState<number>(0);

  const initialFormNumber = initialOptions?.formNumber;
  const initialLicenseNumber = initialOptions?.licenseNumber;
  const initialIssueDate = initialOptions?.issueDate;
  const initialExpiryDate = initialOptions?.expiryDate;
  const initialDocType = initialOptions?.issuedDocumentType;
  const initialStationClass = initialOptions?.stationClass;
  const initialFrequencyBand = initialOptions?.frequencyBand;
  const initialCallSign = initialOptions?.callSign;
  const initialRemarks = initialOptions?.remarks;

  // Load official statutory PDF from backend / cloud template
  useEffect(() => {
    let active = true;
    let createdUrl: string | null = null;

    if (visible && app?.id && Platform.OS === 'web' && activeTarget === 'pdf') {
      setIsLoadingPdf(true);
      setPdfError(null);
      setPdfBlobUrl(null);

      const loadBlob = async () => {
        try {
          const [blob, err] = await applicationService.previewIssuedDocumentPdf(app.id, {
            formNumber: initialFormNumber,
            licenseNumber: initialLicenseNumber,
            issueDate: initialIssueDate,
            expiryDate: initialExpiryDate,
            documentType: initialDocType,
            stationClass: initialStationClass,
            frequencyBand: initialFrequencyBand,
            callSign: initialCallSign,
            remarks: initialRemarks,
            applicantId: effectiveApplicantId,
          });

          if (!active) return;

          if (err !== null || blob === null) {
            const errDetail =
              typeof err === 'string' && err.trim().length > 0
                ? err
                : 'Failed to load official statutory PDF template.';
            setPdfError(errDetail);
            setIsLoadingPdf(false);
            return;
          }

          if (typeof window !== 'undefined') {
            createdUrl = window.URL.createObjectURL(blob);
            setPdfBlobUrl(createdUrl);
            setIsLoadingPdf(false);
          }
        } catch (fetchErr: unknown) {
          if (!active) return;
          console.error('[IssuedDocumentPrintModal] PDF load failed:', fetchErr);
          setPdfError(parseApiError(fetchErr, 'Error loading official document template.'));
          setIsLoadingPdf(false);
        }
      };

      void loadBlob();
    } else {
      setIsLoadingPdf(false);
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
    activeTarget,
    initialFormNumber,
    initialLicenseNumber,
    initialIssueDate,
    initialExpiryDate,
    initialDocType,
    initialStationClass,
    initialFrequencyBand,
    initialCallSign,
    initialRemarks,
    effectiveApplicantId,
    reloadKey,
  ]);

  // Applicant 1x1 Photo URL(s) for accountable form / admission slip
  const [applicantPhotoUrl, setApplicantPhotoUrl] = useState<string | null>(
    initialOptions?.applicantPhotoUrl ?? null
  );
  const [applicantPhotosById, setApplicantPhotosById] = useState<Record<string, string>>(
    initialOptions?.applicantPhotosById ?? {}
  );

  // Auto-detect applicant 1x1 photo from application requirements or query API
  useEffect(() => {
    let active = true;

    const blobToDataUrl = (blob: Blob): Promise<string> =>
      new Promise((resolve) => {
        if (typeof FileReader !== 'undefined') {
          const reader = new FileReader();
          reader.onloadend = () => {
            if (typeof reader.result === 'string' && reader.result.length > 0) {
              resolve(reader.result);
            } else if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
              resolve(URL.createObjectURL(blob));
            } else {
              resolve('');
            }
          };
          reader.onerror = () => {
            if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
              resolve(URL.createObjectURL(blob));
            } else {
              resolve('');
            }
          };
          reader.readAsDataURL(blob);
          return;
        }
        if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
          resolve(URL.createObjectURL(blob));
        } else {
          resolve('');
        }
      });

    const resolveUrlToRenderableSrc = async (rawUrl: string): Promise<string> => {
      if (rawUrl.startsWith('data:') || rawUrl.startsWith('blob:')) return rawUrl;
      try {
        const [blobData, blobErr] = await storageService.downloadFileByUrl(rawUrl);
        if (blobErr === null && blobData instanceof Blob && blobData.size > 0) {
          const dataUrl = await blobToDataUrl(blobData);
          if (dataUrl) return dataUrl;
        }
      } catch {
        // fallback to rawUrl
      }
      return rawUrl;
    };

    const loadPhotos = async () => {
      // 1. Check pre-loaded requirements on app (for single applications)
      if (!isBulkApp && app.requirements && app.requirements.length > 0) {
        const match = app.requirements.find((r) => {
          const lbl = (r.label || '').toLowerCase();
          const fname = (r.filename || '').toLowerCase();
          return (
            lbl.includes('1x1') ||
            lbl.includes('2x2') ||
            lbl.includes('photo') ||
            lbl.includes('picture') ||
            fname.includes('1x1') ||
            fname.includes('photo')
          );
        });
        const candidateUri = match?.thumbnailUri || match?.url;
        if (candidateUri) {
          const resolved = await resolveUrlToRenderableSrc(candidateUri);
          if (active && resolved) {
            setApplicantPhotoUrl(resolved);
          }
        }
      }

      // 2. Fetch from applicant requirements API for all applicants in the application
      if (visible && app?.id) {
        const targetApplicantIds =
          applicantsList.length > 0
            ? applicantsList.map((a) => a.id).filter((id): id is string => Boolean(id))
            : [app.id];

        const nextMap: Record<string, string> = {};

        for (const targetAppId of targetApplicantIds) {
          try {
            const [res, err] = await applicationService.getApplicantRequirements(
              app.id,
              targetAppId
            );
            if (!active) return;
            if (err === null && res?.data && Array.isArray(res.data)) {
              const hasUploadedFile = (item: ApplicantRequirementItemDto): boolean =>
                (typeof item.storedFileId === 'string' &&
                  item.storedFileId.trim() !== '' &&
                  item.storedFileId !== 'null') ||
                (typeof item.url === 'string' && item.url.trim() !== '' && item.url !== 'null');

              const isPhotoReqItem = (item: ApplicantRequirementItemDto): boolean => {
                const name = (item.requirementName || '').toLowerCase();
                const fileName = (item.fileName || '').toLowerCase();
                return (
                  name.includes('1x1') ||
                  name.includes('2x2') ||
                  name.includes('photo') ||
                  name.includes('picture') ||
                  name.includes('id pic') ||
                  fileName.includes('1x1') ||
                  fileName.includes('photo') ||
                  item.requirementId === '70000000-0000-0000-0000-000000000503' ||
                  item.requirementId === '70000000-0000-0000-0000-000000000003' ||
                  item.requirementId === '70000000-0000-0000-0000-000000000033'
                );
              };

              const isImageAttachmentItem = (item: ApplicantRequirementItemDto): boolean => {
                const ct = (item.contentType || '').toLowerCase();
                if (ct.startsWith('image/')) return true;
                const fn = (item.fileName || item.url || '').toLowerCase();
                return (
                  fn.endsWith('.jpg') ||
                  fn.endsWith('.jpeg') ||
                  fn.endsWith('.png') ||
                  fn.endsWith('.webp') ||
                  fn.endsWith('.bmp') ||
                  fn.endsWith('.gif')
                );
              };

              const uploadedItems = res.data.filter(hasUploadedFile);
              const photoItem =
                uploadedItems.find(isPhotoReqItem) ??
                uploadedItems[uploadedItems.length - 1 && uploadedItems.findIndex(isImageAttachmentItem) >= 0 ? uploadedItems.findIndex(isImageAttachmentItem) : -1] ??
                res.data.find(isPhotoReqItem);

              if (photoItem) {
                const effectiveTenant =
                  resolveEffectiveTenantId(app.tenantId, app.address?.region) ||
                  app.tenantId ||
                  undefined;
                let rawDownloadUrl = '';
                if (
                  typeof photoItem.url === 'string' &&
                  photoItem.url.trim() !== '' &&
                  photoItem.url !== 'null'
                ) {
                  rawDownloadUrl = photoItem.url.trim();
                } else if (
                  typeof photoItem.storedFileId === 'string' &&
                  photoItem.storedFileId.trim() !== '' &&
                  photoItem.storedFileId !== 'null'
                ) {
                  rawDownloadUrl = storageService.getFileDownloadUrl(
                    photoItem.storedFileId,
                    effectiveTenant
                  );
                }

                if (rawDownloadUrl) {
                  const renderable = await resolveUrlToRenderableSrc(rawDownloadUrl);
                  if (!active) return;
                  if (renderable) {
                    nextMap[targetAppId] = renderable;
                  }
                }
              }
            }
          } catch {
            // Graceful fallback if requirements fetch fails for an applicant
          }
        }

        if (active && Object.keys(nextMap).length > 0) {
          setApplicantPhotosById((prev) => ({ ...prev, ...nextMap }));
          const firstResolved =
            (effectiveApplicantId && nextMap[effectiveApplicantId]) ||
            Object.values(nextMap)[0] ||
            null;
          if (firstResolved) {
            setApplicantPhotoUrl(firstResolved);
          }
        }
      }
    };

    void loadPhotos();

    return () => {
      active = false;
    };
  }, [visible, app.id, app.requirements, applicantsList, app.tenantId, isBulkApp, effectiveApplicantId]);

  const matchedIssuedDoc = useMemo(() => {
    const docs = app.issuedDocumentDetails;
    if (!docs || docs.length === 0) return undefined;
    if (effectiveApplicantId) {
      const byApplicant = docs.find((d) => d.applicantId === effectiveApplicantId);
      if (byApplicant) return byApplicant;
    }
    return docs[0];
  }, [app.issuedDocumentDetails, effectiveApplicantId]);

  const issuanceProfile = useMemo(
    () =>
      resolveIssuanceProfile({
        serviceName: effectiveApp.serviceName || effectiveApp.permitTitle,
        serviceCategory: effectiveApp.serviceCategory || effectiveApp.category,
        variantName: effectiveApp.serviceVariantName,
        formFieldValues: selectedApplicant?.formFieldValues ?? effectiveApp.formFieldValues,
      }),
    [effectiveApp, selectedApplicant?.formFieldValues]
  );

  const currentPrintOptions = useMemo<DocumentPrintOptions>(() => ({
    paperSize,
    outputMode: activeTarget === 'accountable' ? 'accountable_form' : outputMode,
    orientation,
    customWidthMm: Number.isNaN(parsedCustomWidthMm) ? 215.9 : parsedCustomWidthMm,
    customHeightMm: Number.isNaN(parsedCustomHeightMm) ? 279.4 : parsedCustomHeightMm,
    calibration: calib.calibration,
    showGhostWatermark,
    selectedTemplateId: activeTemplate.id,
    issuedDocumentType: issuanceProfile.canonicalDocumentType,
    formNumber:
      initialOptions?.formNumber ||
      matchedIssuedDoc?.formNumber ||
      app.applicationNumber,
    licenseNumber: issuanceProfile.showSecondaryNumber
      ? (initialOptions?.licenseNumber ||
          matchedIssuedDoc?.licenseNumber ||
          matchedIssuedDoc?.formNumber ||
          app.applicationNumber)
      : undefined,
    callSign: issuanceProfile.showCallSign
      ? (initialOptions?.callSign || matchedIssuedDoc?.callSign)
      : undefined,
    stationClass: issuanceProfile.showStationClass
      ? (initialOptions?.stationClass || matchedIssuedDoc?.stationClass)
      : undefined,
    frequencyBand: issuanceProfile.showFrequencyBand
      ? (initialOptions?.frequencyBand || matchedIssuedDoc?.frequencyBand)
      : undefined,
    issueDate:
      initialOptions?.issueDate ||
      matchedIssuedDoc?.issueDate ||
      new Date().toISOString(),
    expiryDate: issuanceProfile.showExpiryDate
      ? (initialOptions?.expiryDate ||
          matchedIssuedDoc?.expiryDate ||
          new Date(Date.now() + (issuanceProfile.defaultValidityYears ?? 3) * 365 * 24 * 3600 * 1000).toISOString())
      : undefined,
    officialReceiptNumber:
      initialOptions?.officialReceiptNumber ||
      matchedIssuedDoc?.officialReceiptNumber ||
      app.payment?.orNumber ||
      '',
    signatoryName:
      initialOptions?.signatoryName ||
      matchedIssuedDoc?.issuedByStaffName ||
      app.issuingOfficer ||
      app.evaluatingOfficer ||
      'REGIONAL DIRECTOR',
    signatoryTitle: 'Regional Director / Authorized Officer',
    remarks:
      initialOptions?.remarks ||
      matchedIssuedDoc?.remarks ||
      app.note ||
      '',
    applicantPhotoUrl:
      (effectiveApplicantId && applicantPhotosById[effectiveApplicantId]) ||
      applicantPhotoUrl ||
      initialOptions?.applicantPhotoUrl,
    applicantPhotosById,
    qrCodeValue:
      initialOptions?.qrCodeValue ||
      matchedIssuedDoc?.qrVerificationCode ||
      `NTC-VERIFY-${app.referenceNumber || app.applicationNumber || app.id.slice(0, 8).toUpperCase()}`,
  }), [
    paperSize,
    outputMode,
    activeTarget,
    orientation,
    parsedCustomWidthMm,
    parsedCustomHeightMm,
    calib.calibration,
    showGhostWatermark,
    activeTemplate.id,
    effectiveApplicantId,
    applicantPhotoUrl,
    applicantPhotosById,
    initialOptions,
    matchedIssuedDoc,
    app,
  ]);

  const liveCalibrationSampleValues = useMemo<Record<string, string>>(
    () => buildAccountableFieldValuesMap(effectiveApp, currentPrintOptions),
    [effectiveApp, currentPrintOptions]
  );

  const modifiedFieldCount = useMemo<number>(
    () => countModifiedFields(activeTemplate, calib.fieldOverrides),
    [activeTemplate, calib.fieldOverrides]
  );

  // Accountable Form Overlay HTML
  const accountableOverlayHtml = useMemo(() => {
    try {
      return generateAccountableFormOverlayHtml(effectiveApp, currentPrintOptions, activeTemplate);
    } catch {
      return '';
    }
  }, [effectiveApp, currentPrintOptions, activeTemplate]);

  const [feedbackStatus, setFeedbackStatus] = useState<ApplicationFeedbackStatusDto | null>(null);
  const [walkInModalTrigger, setWalkInModalTrigger] = useState(0);
  const [showFeedbackPrintPrompt, setShowFeedbackPrintPrompt] = useState(false);

  const executePrint = async () => {
    if (activeTarget === 'pdf') {
      try {
        const [pdfBlob, err] = await applicationService.previewIssuedDocumentPdf(app.id, {
          formNumber: initialFormNumber,
          licenseNumber: initialLicenseNumber,
          issueDate: initialIssueDate,
          expiryDate: initialExpiryDate,
          documentType: initialDocType,
          stationClass: initialStationClass,
          frequencyBand: initialFrequencyBand,
          callSign: initialCallSign,
          remarks: initialRemarks,
          applicantId: effectiveApplicantId,
        });

        if (pdfBlob !== null && err === null && Platform.OS === 'web' && typeof window !== 'undefined') {
          const blobUrl = window.URL.createObjectURL(pdfBlob);
          const printWindow = window.open(blobUrl, '_blank');
          if (printWindow !== null) {
            printWindow.focus();
          }
          return;
        }

        if (Platform.OS === 'web') {
          toast.error(
            typeof err === 'string' && err.trim().length > 0
              ? err
              : 'Unable to open the official document PDF for printing.'
          );
          return;
        }
      } catch (err) {
        if (Platform.OS === 'web') {
          toast.error(parseApiError(err, 'Unable to open the official document PDF for printing.'));
          return;
        }
      }

      const url = applicationService.getIssuedDocumentPrintUrl(app.id, effectiveApplicantId);
      void Linking.openURL(url);
    } else if (activeTarget === 'accountable') {
      const html = generateAccountableFormOverlayHtml(effectiveApp, currentPrintOptions, activeTemplate);
      openDocumentPrintWindow(html);
    } else {
      const html = generateAlignmentTestSheetHtml(currentPrintOptions, activeTemplate);
      openDocumentPrintWindow(html);
    }
  };

  const handlePrint = () => {
    const isFeedbackPending =
      feedbackStatus !== null &&
      feedbackStatus.requireFeedbackBeforeRelease &&
      !feedbackStatus.hasSubmittedFeedback;

    if (activeTarget !== 'calibration' && isFeedbackPending) {
      setShowFeedbackPrintPrompt(true);
      return;
    }

    void executePrint();
  };

  const handleDownload = async () => {
    try {
      const [pdfBlob, err] = await applicationService.downloadIssuedDocumentPdf(app.id, {
        formNumber: initialFormNumber,
        licenseNumber: initialLicenseNumber,
        issueDate: initialIssueDate,
        expiryDate: initialExpiryDate,
        documentType: initialDocType,
        stationClass: initialStationClass,
        frequencyBand: initialFrequencyBand,
        callSign: initialCallSign,
        remarks: initialRemarks,
        applicantId: effectiveApplicantId,
      });

      if (
        pdfBlob !== null &&
        err === null &&
        Platform.OS === 'web' &&
        typeof window !== 'undefined' &&
        typeof document !== 'undefined'
      ) {
        const blobUrl = window.URL.createObjectURL(pdfBlob);
        const link = document.createElement('a');
        link.href = blobUrl;
        const docTitle = (initialDocType || app.serviceName || 'Document').replace(
          /\s+/g,
          '_'
        );
        const ref =
          initialLicenseNumber ||
          initialFormNumber ||
          app.referenceNumber ||
          app.id.slice(0, 8);
        link.download = `${docTitle}_${ref}.pdf`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        setTimeout(() => window.URL.revokeObjectURL(blobUrl), 10000);
        toast.success('Official statutory document downloaded successfully.');
        return;
      }

      if (Platform.OS === 'web') {
        toast.error(
          typeof err === 'string' && err.trim().length > 0
            ? err
            : 'Unable to download the official document PDF.'
        );
        return;
      }
    } catch (err) {
      if (Platform.OS === 'web') {
        toast.error(parseApiError(err, 'Unable to download the official document PDF.'));
        return;
      }
    }

    const url = applicationService.getIssuedDocumentDownloadUrl(app.id, effectiveApplicantId);
    void Linking.openURL(url);
  };

  const handleSavePreferences = () => {
    calib.saveCurrentCalibration({
      paperSize,
      outputMode,
      orientation,
      customWidthMm: Number.isNaN(parsedCustomWidthMm) ? 215.9 : parsedCustomWidthMm,
      customHeightMm: Number.isNaN(parsedCustomHeightMm) ? 279.4 : parsedCustomHeightMm,
      displayLabel: activeTemplate.title,
      updatedByName: user?.name || clerkUser?.fullName || user?.email || undefined,
    });
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.modalOverlay}>
        <View
          style={[
            styles.modalContainer,
            {
              backgroundColor: isDark ? colors.neutral[900] : COLORS.neutral.white,
              borderColor: isDark ? colors.neutral[700] : colors.neutral[200],
            },
          ]}
        >
          {/* Top Header Bar: Title, Subtitle, and Window Actions */}
          <View
            style={[
              styles.modalHeader,
              { borderBottomColor: isDark ? colors.neutral[800] : colors.neutral[200] },
            ]}
          >
            <View style={styles.headerLeft}>
              <View
                style={[
                  styles.iconCircle,
                  { backgroundColor: isDark ? colors.brand[900] : colors.brand[50] },
                ]}
              >
                <Lucide
                  name="award"
                  size={22}
                  color={isDark ? colors.brand[400] : colors.brand[600]}
                />
              </View>
              <View style={styles.headerTitleWrap}>
                <Text
                  style={[
                    styles.modalTitle,
                    { color: isDark ? colors.neutral[100] : colors.neutral[900] },
                  ]}
                  numberOfLines={1}
                >
                  Statutory Document & Accountable Form Printing
                </Text>
                <Text
                  style={[
                    styles.modalSubtitle,
                    { color: isDark ? colors.neutral[400] : colors.neutral[500] },
                  ]}
                  numberOfLines={1}
                >
                  Authentic statutory license, certificate, or permit filled from official cloud template for{' '}
                  <Text
                    style={{
                      fontWeight: '700',
                      color: isDark ? colors.neutral[200] : colors.neutral[800],
                    }}
                  >
                    {app.applicant}
                  </Text>
                </Text>
              </View>
            </View>

            {/* Header Right Window Action Buttons */}
            <View style={styles.headerRightActions}>
              <TouchableOpacity
                onPress={() => setReloadKey((k) => k + 1)}
                style={[
                  styles.actionIconBtn,
                  {
                    backgroundColor: isDark ? colors.neutral[800] : colors.neutral[100],
                    borderColor: isDark ? colors.neutral[700] : colors.neutral[200],
                  },
                ]}
                activeOpacity={0.7}
                accessibilityLabel="Refresh Document Preview"
              >
                <Lucide
                  name="refresh-cw"
                  size={15}
                  color={isDark ? colors.neutral[300] : colors.neutral[700]}
                />
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => void handleDownload()}
                style={[
                  styles.downloadBtn,
                  {
                    backgroundColor: isDark ? colors.neutral[800] : colors.neutral[100],
                    borderColor: isDark ? colors.neutral[700] : colors.neutral[200],
                  },
                ]}
                activeOpacity={0.7}
              >
                <Lucide
                  name="download"
                  size={14}
                  color={isDark ? colors.neutral[200] : colors.neutral[800]}
                />
                <Text
                  style={[
                    styles.downloadBtnText,
                    { color: isDark ? colors.neutral[200] : colors.neutral[800] },
                  ]}
                >
                  Download PDF
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => void handlePrint()}
                style={[styles.printBtn, { backgroundColor: colors.brand[600] }]}
                activeOpacity={0.7}
              >
                <Lucide name="printer" size={15} color={COLORS.neutral.white} />
                <Text style={styles.printBtnText}>Print Document</Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={onClose}
                style={[
                  styles.closeBtn,
                  { backgroundColor: isDark ? colors.neutral[800] : colors.neutral[100] },
                ]}
                activeOpacity={0.7}
                accessibilityLabel="Close Print Dialog"
              >
                <Lucide
                  name="x"
                  size={18}
                  color={isDark ? colors.neutral[400] : colors.neutral[600]}
                />
              </TouchableOpacity>
            </View>
          </View>

          {/* Pre-Release Client Satisfaction Measurement (CSM) Status Banner */}
          <ClientFeedbackStatusBanner
            visible={visible}
            applicationId={app.id}
            tenantId={resolveEffectiveTenantId(app.tenantId)}
            referenceNumber={app.referenceNumber}
            serviceName={app.serviceName || app.permitTitle || app.category}
            applicantName={app.applicant}
            applicantEmail={selectedApplicant?.email ?? app.applicantsList?.[0]?.email ?? app.companyDetails?.email}
            defaultClientType={isBulkApp ? 'Business' : 'Citizen'}
            onStatusChange={setFeedbackStatus}
            openModalTrigger={walkInModalTrigger}
          />

          {/* Sub-Header Toolbar: Dedicated Mode & Target Options Bar */}
          <View
            style={[
              styles.modeSubHeader,
              {
                backgroundColor: isDark ? colors.neutral[900] : colors.neutral[50],
                borderBottomColor: isDark ? colors.neutral[800] : colors.neutral[200],
              },
            ]}
          >
            {/* Target / Mode Switcher Pills */}
            <View
              style={[
                styles.modePillGroup,
                { backgroundColor: isDark ? colors.neutral[800] : colors.neutral[200] },
              ]}
            >
              <TouchableOpacity
                onPress={() => setActiveTarget('pdf')}
                style={[
                  styles.modePill,
                  activeTarget === 'pdf' && {
                    backgroundColor: isDark ? colors.brand[700] : COLORS.neutral.white,
                    ...SHADOWS.card,
                  },
                ]}
                activeOpacity={0.7}
              >
                <Lucide
                  name="file-text"
                  size={13}
                  color={
                    activeTarget === 'pdf'
                      ? isDark
                        ? colors.neutral[100]
                        : colors.brand[600]
                      : colors.neutral[500]
                  }
                />
                <Text
                  style={[
                    styles.modePillText,
                    {
                      color:
                        activeTarget === 'pdf'
                          ? isDark
                            ? colors.neutral[100]
                            : colors.brand[700]
                          : isDark
                            ? colors.neutral[400]
                            : colors.neutral[600],
                      fontWeight: activeTarget === 'pdf' ? '700' : '500',
                    },
                  ]}
                >
                  Official Cloud PDF
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => setActiveTarget('accountable')}
                style={[
                  styles.modePill,
                  activeTarget === 'accountable' && {
                    backgroundColor: isDark ? colors.brand[700] : COLORS.neutral.white,
                    ...SHADOWS.card,
                  },
                ]}
                activeOpacity={0.7}
              >
                <Lucide
                  name="layers"
                  size={13}
                  color={
                    activeTarget === 'accountable'
                      ? isDark
                        ? colors.neutral[100]
                        : colors.brand[600]
                      : colors.neutral[500]
                  }
                />
                <Text
                  style={[
                    styles.modePillText,
                    {
                      color:
                        activeTarget === 'accountable'
                          ? isDark
                            ? colors.neutral[100]
                            : colors.brand[700]
                          : isDark
                            ? colors.neutral[400]
                            : colors.neutral[600],
                      fontWeight: activeTarget === 'accountable' ? '700' : '500',
                    },
                  ]}
                >
                  Accountable Form
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => setActiveTarget('calibration')}
                style={[
                  styles.modePill,
                  activeTarget === 'calibration' && {
                    backgroundColor: isDark ? colors.brand[700] : COLORS.neutral.white,
                    ...SHADOWS.card,
                  },
                ]}
                activeOpacity={0.7}
              >
                <Lucide
                  name="sliders"
                  size={13}
                  color={
                    activeTarget === 'calibration'
                      ? isDark
                        ? colors.neutral[100]
                        : colors.brand[600]
                      : colors.neutral[500]
                  }
                />
                <Text
                  style={[
                    styles.modePillText,
                    {
                      color:
                        activeTarget === 'calibration'
                          ? isDark
                            ? colors.neutral[100]
                            : colors.brand[700]
                          : isDark
                            ? colors.neutral[400]
                            : colors.neutral[600],
                      fontWeight: activeTarget === 'calibration' ? '700' : '500',
                    },
                  ]}
                >
                  Tray Calibration
                </Text>
              </TouchableOpacity>
            </View>

            {/* Context Badge / Status indicator */}
            <View style={styles.subHeaderContextWrap}>
              <Text
                style={[
                  styles.subHeaderContextText,
                  { color: isDark ? colors.neutral[400] : colors.neutral[500] },
                ]}
                numberOfLines={1}
              >
                {activeTarget === 'pdf'
                  ? 'Official PDF Template • Pre-formatted Cloud Document'
                  : activeTarget === 'accountable'
                    ? `${calib.activePrinterName} • ${activeTemplate.code} (${paperSize.toUpperCase()})${modifiedFieldCount > 0 ? ` • ${modifiedFieldCount} custom field${modifiedFieldCount === 1 ? '' : 's'}` : ''}`
                    : `${calib.activePrinterName} • Tray X: ${calib.offsetXmm > 0 ? `+${calib.offsetXmm}` : calib.offsetXmm} mm, Y: ${calib.offsetYmm > 0 ? `+${calib.offsetYmm}` : calib.offsetYmm} mm${modifiedFieldCount > 0 ? ` • ${modifiedFieldCount} custom field${modifiedFieldCount === 1 ? '' : 's'}` : ''}`}
              </Text>
            </View>
          </View>

          {/* Bulk Applicants Selector Bar */}
          {isBulkApp && applicantsList.length > 1 && (
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: 8,
                paddingHorizontal: SPACING[16],
                paddingVertical: 8,
                backgroundColor: isDark ? colors.neutral[800] : colors.brand[50],
                borderBottomWidth: 1,
                borderBottomColor: isDark ? colors.neutral[700] : colors.brand[200],
                borderLeftWidth: 4,
                borderLeftColor: isDark ? '#818cf8' : '#4f46e5',
              }}
            >
              <Text
                style={{
                  fontSize: 11,
                  fontWeight: '700',
                  color: isDark ? colors.brand[300] : colors.brand[800],
                }}
              >
                APPLICANTS ({applicantsList.length}):
              </Text>
              <TouchableOpacity
                onPress={() => setSelectedApplicantId('ALL')}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 5,
                  paddingHorizontal: 10,
                  paddingVertical: 4,
                  borderRadius: 6,
                  backgroundColor:
                    selectedApplicantId === 'ALL'
                      ? (isDark ? colors.brand[600] : colors.brand[700])
                      : (isDark ? colors.neutral[800] : '#FFFFFF'),
                  borderWidth: 1,
                  borderColor:
                    selectedApplicantId === 'ALL'
                      ? (isDark ? colors.brand[400] : colors.brand[700])
                      : (isDark ? colors.neutral[700] : '#CBD5E1'),
                }}
              >
                <Lucide
                  name="layers"
                  size={11}
                  color={selectedApplicantId === 'ALL' ? '#FFFFFF' : (isDark ? colors.neutral[400] : '#64748B')}
                />
                <Text
                  style={{
                    fontSize: 11,
                    fontWeight: selectedApplicantId === 'ALL' ? '700' : '500',
                    color: selectedApplicantId === 'ALL' ? '#FFFFFF' : (isDark ? colors.neutral[200] : '#334155'),
                  }}
                >
                  All ({applicantsList.length} Forms)
                </Text>
              </TouchableOpacity>
              {applicantsList.map((appItem, idx) => {
                const isSelected = selectedApplicantId === appItem.id;
                return (
                  <TouchableOpacity
                    key={appItem.id || `print-app-${idx}`}
                    onPress={() => setSelectedApplicantId(appItem.id)}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 5,
                      paddingHorizontal: 10,
                      paddingVertical: 4,
                      borderRadius: 6,
                      backgroundColor: isSelected
                        ? (isDark ? colors.brand[600] : colors.brand[700])
                        : (isDark ? colors.neutral[800] : '#FFFFFF'),
                      borderWidth: 1,
                      borderColor: isSelected
                        ? (isDark ? colors.brand[400] : colors.brand[700])
                        : (isDark ? colors.neutral[700] : '#CBD5E1'),
                    }}
                  >
                    <Lucide
                      name="user"
                      size={11}
                      color={isSelected ? '#FFFFFF' : (isDark ? colors.neutral[400] : '#64748B')}
                    />
                    <Text
                      style={{
                        fontSize: 11,
                        fontWeight: isSelected ? '700' : '500',
                        color: isSelected ? '#FFFFFF' : (isDark ? colors.neutral[200] : '#334155'),
                      }}
                    >
                      {appItem.name || `Applicant #${idx + 1}`}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          )}

          {/* Animated Progress Bar during PDF generation from Cloud */}
          {activeTarget === 'pdf' && isLoadingPdf && (
            <View style={{ width: '100%', height: 3, overflow: 'hidden' }}>
              <PdfLoadBar height={3} />
            </View>
          )}

          {/* Modal Main View */}
          <View style={styles.modalBody}>
            {/* Mode 1: Authentic Official Cloud PDF (Default) */}
            {activeTarget === 'pdf' && (
              <View style={styles.pdfFullViewerWrapper}>
                {isLoadingPdf ? (
                  <View
                    style={[
                      styles.pdfLoadingCard,
                      {
                        backgroundColor: isDark ? colors.neutral[900] : '#ffffff',
                        borderColor: isDark ? colors.neutral[800] : colors.neutral[200],
                      },
                    ]}
                  >
                    <View style={styles.loadingInnerContent}>
                      <View
                        style={[
                          styles.loadingIconCircle,
                          {
                            backgroundColor: isDark ? colors.brand[900] : colors.brand[50],
                            borderColor: isDark ? colors.brand[700] : colors.brand[200],
                          },
                        ]}
                      >
                        <Lucide
                          name="file-text"
                          size={28}
                          color={isDark ? colors.brand[400] : colors.brand[600]}
                        />
                      </View>

                      <View style={{ alignItems: 'center', gap: 6 }}>
                        <Text
                          style={[
                            styles.loadingTitle,
                            { color: isDark ? colors.neutral[100] : colors.neutral[900] },
                          ]}
                        >
                          Generating Authentic Statutory Document from Cloud Template...
                        </Text>
                        <Text
                          style={[
                            styles.loadingDesc,
                            { color: isDark ? colors.neutral[400] : colors.neutral[600] },
                          ]}
                        >
                          Fetching official statutory template from Cloudflare R2 / NTC repository and overlaying AcroForm vector fields.
                        </Text>
                      </View>

                      <View style={{ width: '100%', marginTop: SPACING[8] }}>
                        <PdfLoadBar height={6} />
                      </View>

                      <View
                        style={[
                          styles.templateStatusBadge,
                          {
                            backgroundColor: isDark ? colors.neutral[800] : colors.neutral[100],
                            borderColor: isDark ? colors.neutral[700] : colors.neutral[200],
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.templateStatusBadgeText,
                            { color: isDark ? colors.neutral[300] : colors.neutral[700] },
                          ]}
                        >
                          Target: {activeTemplate.code} • {activeTemplate.title}
                        </Text>
                      </View>
                    </View>
                  </View>
                ) : pdfError ? (
                  <View
                    style={[
                      styles.pdfErrorCard,
                      {
                        backgroundColor: isDark ? colors.neutral[900] : '#ffffff',
                        borderColor: isDark ? colors.neutral[800] : colors.neutral[200],
                      },
                    ]}
                  >
                    <Lucide name="alert-triangle" size={36} color="#EF4444" />
                    <Text
                      style={[
                        styles.pdfErrorTitle,
                        { color: isDark ? colors.neutral[100] : colors.neutral[900] },
                      ]}
                    >
                      Unable to Load Cloud PDF Template
                    </Text>
                    <Text style={styles.pdfErrorSubtitle}>{pdfError}</Text>
                    <TouchableOpacity
                      onPress={() => setReloadKey((k) => k + 1)}
                      style={[styles.retryBtn, { backgroundColor: colors.brand[600] }]}
                      activeOpacity={0.8}
                    >
                      <Lucide name="refresh-cw" size={14} color={COLORS.neutral.white} />
                      <Text style={styles.retryBtnText}>Retry Loading Cloud PDF</Text>
                    </TouchableOpacity>
                  </View>
                ) : pdfBlobUrl && Platform.OS === 'web' ? (
                  <View style={styles.pdfFrameHolder}>
                    {React.createElement('iframe', {
                      src: `${pdfBlobUrl}#toolbar=0&navpanes=0`,
                      style: {
                        width: '100%',
                        height: '100%',
                        minHeight: '660px',
                        border: 'none',
                        borderRadius: '8px',
                        backgroundColor: isDark ? '#1e293b' : '#525659',
                      },
                      title: 'Authentic Official Statutory Document PDF',
                    })}
                  </View>
                ) : (
                  <View style={styles.pdfLoadingCard}>
                    <ActivityIndicator size="small" color={colors.brand[600]} />
                    <Text
                      style={[
                        styles.pdfLoadingText,
                        { color: isDark ? colors.neutral[400] : colors.neutral[500] },
                      ]}
                    >
                      Preparing document preview...
                    </Text>
                  </View>
                )}
              </View>
            )}

            {/* Mode 2: Pre-Printed Accountable Form (Physical Stationery Overlay) */}
            {activeTarget === 'accountable' && (
              <View style={[styles.splitBody, isDesktop ? styles.desktopSplit : styles.mobileSplit]}>
                {/* Left Controls: Select Accountable Form Stationery */}
                <View
                  style={[
                    styles.sideConfigPanel,
                    {
                      backgroundColor: isDark ? colors.neutral[900] : colors.neutral[50],
                      borderColor: isDark ? colors.neutral[800] : colors.neutral[200],
                    },
                    isDesktop && { width: 340 },
                  ]}
                >
                  <Text
                    style={[
                      styles.sectionHeading,
                      { color: isDark ? colors.neutral[300] : colors.neutral[700] },
                    ]}
                  >
                    ACCOUNTABLE FORM TEMPLATE
                  </Text>
                  <ScrollView style={{ maxHeight: 360 }} showsVerticalScrollIndicator={false}>
                    <View style={{ gap: SPACING[8] }}>
                      {eligibleTemplates.map((tmpl) => {
                        const isSelected = selectedTemplateId === tmpl.id;
                        return (
                          <TouchableOpacity
                            key={tmpl.id}
                            onPress={() => setSelectedTemplateId(tmpl.id)}
                            style={[
                              styles.templateOptionRow,
                              isSelected && {
                                borderColor: '#D97706',
                                backgroundColor: isDark
                                  ? 'rgba(217, 119, 6, 0.15)'
                                  : '#FEF3C7',
                              },
                              {
                                backgroundColor: isDark
                                  ? colors.neutral[800]
                                  : colors.neutral[100],
                                borderColor: isSelected
                                  ? '#D97706'
                                  : isDark
                                    ? colors.neutral[700]
                                    : colors.neutral[200],
                              },
                            ]}
                            activeOpacity={0.7}
                          >
                            <View style={{ flex: 1 }}>
                              <Text
                                style={[
                                  styles.templateOptionCode,
                                  {
                                    color: isSelected
                                      ? '#D97706'
                                      : isDark
                                        ? colors.neutral[200]
                                        : colors.neutral[800],
                                  },
                                ]}
                              >
                                {tmpl.code} • {tmpl.title}
                              </Text>
                              <Text
                                style={[
                                  styles.templateOptionMeta,
                                  {
                                    color: isDark
                                      ? colors.neutral[400]
                                      : colors.neutral[500],
                                  },
                                ]}
                              >
                                {tmpl.dimensions.widthMm} x {tmpl.dimensions.heightMm} mm ({tmpl.defaultPaperSize.toUpperCase()})
                              </Text>
                            </View>
                            {isSelected && <Lucide name="check" size={16} color="#D97706" />}
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  </ScrollView>

                  <View style={{ marginTop: SPACING[16], gap: SPACING[8] }}>
                    <Text
                      style={[
                        styles.sectionHeading,
                        { color: isDark ? colors.neutral[300] : colors.neutral[700] },
                      ]}
                    >
                      PAPER SIZE
                    </Text>
                    <View style={styles.paperSizePillsWrap}>
                      {AVAILABLE_PAPER_SIZES.map((sizeKey) => {
                        const isSelected = paperSize === sizeKey;
                        return (
                          <TouchableOpacity
                            key={sizeKey}
                            onPress={() => setPaperSize(sizeKey)}
                            style={[
                              styles.paperPill,
                              isSelected && {
                                borderColor: colors.brand[600],
                                backgroundColor: isDark
                                  ? colors.brand[900]
                                  : colors.brand[50],
                              },
                              {
                                backgroundColor: isDark
                                  ? colors.neutral[800]
                                  : colors.neutral[100],
                                borderColor: isSelected
                                  ? colors.brand[600]
                                  : isDark
                                    ? colors.neutral[700]
                                    : colors.neutral[200],
                              },
                            ]}
                            activeOpacity={0.7}
                          >
                            <Text
                              style={[
                                styles.paperPillText,
                                isSelected && { color: colors.brand[600], fontWeight: '700' },
                              ]}
                            >
                              {sizeKey.toUpperCase()}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  </View>

                  {/* Active Printer Profile & Quick Calibration Shortcut */}
                  <View style={{ marginTop: SPACING[16], gap: SPACING[8] }}>
                    <Text
                      style={[
                        styles.sectionHeading,
                        { color: isDark ? colors.neutral[300] : colors.neutral[700] },
                      ]}
                    >
                      ACTIVE PRINTER PROFILE
                    </Text>
                    <View style={styles.paperSizePillsWrap}>
                      {calib.printerProfiles.map((profile) => {
                        const isSelected = profile.id === calib.activePrinterProfileId;
                        return (
                          <TouchableOpacity
                            key={profile.id}
                            onPress={() => calib.handleSelectPrinterProfile(profile.id)}
                            style={[
                              styles.paperPill,
                              {
                                backgroundColor: isSelected
                                  ? isDark
                                    ? colors.brand[900]
                                    : colors.brand[50]
                                  : isDark
                                    ? colors.neutral[800]
                                    : colors.neutral[100],
                                borderColor: isSelected
                                  ? colors.brand[600]
                                  : isDark
                                    ? colors.neutral[700]
                                    : colors.neutral[200],
                              },
                            ]}
                            activeOpacity={0.7}
                          >
                            <Text
                              style={[
                                styles.paperPillText,
                                isSelected && { color: colors.brand[600], fontWeight: '700' },
                              ]}
                            >
                              {profile.name}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                    <TouchableOpacity
                      onPress={() => setActiveTarget('calibration')}
                      style={[
                        styles.savePrefsBtn,
                        {
                          backgroundColor: isDark ? colors.neutral[800] : '#EFF6FF',
                          borderWidth: 1,
                          borderColor: colors.brand[400],
                          marginTop: 4,
                        },
                      ]}
                      activeOpacity={0.75}
                    >
                      <Lucide name="sliders" size={13} color={colors.brand[600]} />
                      <Text
                        style={[
                          styles.savePrefsBtnText,
                          { color: isDark ? colors.brand[300] : colors.brand[700] },
                        ]}
                      >
                        Adjust Field Positions (Arrow Keys)
                      </Text>
                    </TouchableOpacity>
                  </View>
                </View>

                {/* Right Frame: Live HTML Stationery Overlay */}
                <View style={styles.overlayFrameHolder}>
                  {Platform.OS === 'web' ? (
                    React.createElement('iframe', {
                      srcDoc: accountableOverlayHtml,
                      style: {
                        width: '100%',
                        height: '100%',
                        minHeight: '640px',
                        border: 'none',
                        borderRadius: '8px',
                        backgroundColor: '#FFFFFF',
                      },
                      title: 'Pre-Printed Accountable Form Live Overlay',
                    })
                  ) : (
                    <View style={styles.pdfLoadingCard}>
                      <Text style={styles.loadingDesc}>
                        Accountable form live overlay preview is available on web.
                      </Text>
                    </View>
                  )}
                </View>
              </View>
            )}

            {/* Mode 3: Interactive Workstation Printer Calibration & Field Positioning */}
            {activeTarget === 'calibration' && (
              <View style={[styles.splitBody, isDesktop ? styles.desktopSplit : styles.mobileSplit]}>
                {/* Left Panel: Printer Profiles, Field Positioning & Global Tray Controls */}
                <CalibrationInspectorPanel
                  template={activeTemplate}
                  eligibleTemplates={eligibleTemplates}
                  onSelectTemplate={setSelectedTemplateId}
                  paperSize={paperSize}
                  onChangePaperSize={setPaperSize}
                  printerProfiles={calib.printerProfiles}
                  activePrinterProfileId={calib.activePrinterProfileId}
                  onSelectPrinterProfile={calib.handleSelectPrinterProfile}
                  onCreatePrinterProfile={calib.handleCreatePrinterProfile}
                  onRenamePrinterProfile={calib.handleRenamePrinterProfile}
                  onDeletePrinterProfile={calib.handleDeletePrinterProfile}
                  onExportPrinterProfile={calib.handleExportPrinterProfile}
                  onImportPrinterProfileJson={calib.handleImportPrinterProfileJson}
                  calibration={calib.calibration}
                  selectedFieldId={calib.selectedFieldId}
                  onSelectField={calib.setSelectedFieldId}
                  onUpdateFieldOverride={calib.handleUpdateFieldOverride}
                  onNudgeField={calib.handleNudgeField}
                  onResetField={calib.handleResetField}
                  onChangeOffsetX={calib.handleChangeOffsetX}
                  onChangeOffsetY={calib.handleChangeOffsetY}
                  onChangeScalePercent={calib.handleChangeScalePercent}
                  onResetAll={calib.handleResetAll}
                  onSavePreferences={handleSavePreferences}
                  nudgeStepMm={calib.nudgeStepMm}
                  width={isDesktop ? 360 : undefined}
                />

                {/* Right Canvas: Interactive Red-Border Field Calibration Sheet */}
                <AccountableFormCalibrationCanvas
                  template={activeTemplate}
                  paperSize={paperSize}
                  orientation={orientation}
                  customWidthMm={Number.isNaN(parsedCustomWidthMm) ? 215.9 : parsedCustomWidthMm}
                  customHeightMm={Number.isNaN(parsedCustomHeightMm) ? 279.4 : parsedCustomHeightMm}
                  calibration={calib.calibration}
                  selectedFieldId={calib.selectedFieldId}
                  onSelectField={calib.setSelectedFieldId}
                  onUpdateFieldOverride={calib.handleUpdateFieldOverride}
                  onNudgeField={calib.handleNudgeField}
                  onNudgeGlobalTray={calib.handleNudgeGlobalTray}
                  onUndo={calib.handleUndo}
                  canUndo={calib.canUndo}
                  nudgeStepMm={calib.nudgeStepMm}
                  onChangeNudgeStepMm={calib.setNudgeStepMm}
                  sampleValues={liveCalibrationSampleValues}
                  keyboardActive={visible && activeTarget === 'calibration'}
                />
              </View>
            )}
          </View>
        </View>
      </View>

      {showFeedbackPrintPrompt && (
        <View
          style={{
            position: 'absolute',
            top: 0,
            right: 0,
            bottom: 0,
            left: 0,
            backgroundColor: 'rgba(15, 23, 42, 0.55)',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 16,
            zIndex: 50,
          }}
        >
          <View
            style={{
              width: '100%',
              maxWidth: 440,
              alignSelf: 'center',
              borderRadius: 14,
              backgroundColor: isDark ? colors.neutral[900] : COLORS.neutral.white,
              borderWidth: 1,
              borderColor: isDark ? colors.neutral[700] : colors.neutral[200],
              padding: 20,
              gap: 14,
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <View
                style={{
                  width: 34,
                  height: 34,
                  borderRadius: 8,
                  backgroundColor: '#FEF3C7',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Lucide name="alert-circle" size={18} color="#B45309" />
              </View>
              <Text
                style={{
                  fontFamily: TYPOGRAPHY.fonts.primary,
                  fontSize: 15,
                  fontWeight: '700',
                  color: isDark ? colors.neutral[100] : colors.neutral[900],
                  flex: 1,
                }}
              >
                ARTA Feedback Pending
              </Text>
            </View>

            <Text
              style={{
                fontFamily: TYPOGRAPHY.fonts.primary,
                fontSize: 13,
                lineHeight: 19,
                color: isDark ? colors.neutral[300] : colors.neutral[600],
              }}
            >
              Client has not submitted the ARTA CSM survey yet. Record walk-in feedback before physical release, or continue printing.
            </Text>

            <View style={{ flexDirection: 'row', justifyContent: 'flex-end', flexWrap: 'wrap', gap: 8 }}>
              <TouchableOpacity
                onPress={() => setShowFeedbackPrintPrompt(false)}
                activeOpacity={0.75}
                style={{
                  paddingHorizontal: 12,
                  paddingVertical: 9,
                  borderRadius: 8,
                  borderWidth: 1,
                  borderColor: isDark ? colors.neutral[700] : colors.neutral[300],
                }}
              >
                <Text
                  style={{
                    fontFamily: TYPOGRAPHY.fonts.primary,
                    fontSize: 12.5,
                    fontWeight: '600',
                    color: isDark ? colors.neutral[200] : colors.neutral[700],
                  }}
                >
                  Cancel
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => {
                  setShowFeedbackPrintPrompt(false);
                  void executePrint();
                }}
                activeOpacity={0.75}
                style={{
                  paddingHorizontal: 12,
                  paddingVertical: 9,
                  borderRadius: 8,
                  borderWidth: 1,
                  borderColor: isDark ? colors.neutral[600] : colors.neutral[300],
                  backgroundColor: isDark ? colors.neutral[800] : colors.neutral[100],
                }}
              >
                <Text
                  style={{
                    fontFamily: TYPOGRAPHY.fonts.primary,
                    fontSize: 12.5,
                    fontWeight: '600',
                    color: isDark ? colors.neutral[100] : colors.neutral[800],
                  }}
                >
                  Print Anyway
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => {
                  setShowFeedbackPrintPrompt(false);
                  setWalkInModalTrigger((n) => n + 1);
                }}
                activeOpacity={0.85}
                style={{
                  paddingHorizontal: 14,
                  paddingVertical: 9,
                  borderRadius: 8,
                  backgroundColor: '#0F2C59',
                }}
              >
                <Text
                  style={{
                    fontFamily: TYPOGRAPHY.fonts.primary,
                    fontSize: 12.5,
                    fontWeight: '700',
                    color: '#FFFFFF',
                  }}
                >
                  Capture Walk-In CSM
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      )}
    </Modal>
  );
}

const styles = StyleSheet.create({
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.75)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: SPACING[16],
  },
  modalContainer: {
    width: '100%',
    maxWidth: 1240,
    maxHeight: '94%',
    borderRadius: RADIUS.dialog,
    borderWidth: 1,
    overflow: 'hidden',
    flexDirection: 'column',
    ...SHADOWS.modal,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING[20],
    paddingVertical: SPACING[12],
    borderBottomWidth: 1,
    gap: SPACING[12],
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[12],
    flex: 1,
    minWidth: 0,
  },
  headerTitleWrap: {
    flex: 1,
    minWidth: 0,
    justifyContent: 'center',
  },
  iconCircle: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  modalTitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 16.5,
    fontWeight: TYPOGRAPHY.weights.bold,
  },
  modalSubtitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    marginTop: 2,
  },
  headerRightActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[8],
    flexShrink: 0,
  },
  modeSubHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING[20],
    paddingVertical: SPACING[8],
    borderBottomWidth: 1,
    flexWrap: 'wrap',
    gap: SPACING[12],
  },
  subHeaderContextWrap: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  subHeaderContextText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    fontWeight: '500',
  },
  modePillGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: RADIUS.circle,
    padding: 3,
    gap: 3,
  },
  modePill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: SPACING[10],
    paddingVertical: 5,
    borderRadius: RADIUS.circle,
    gap: 6,
  },
  modePillText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
  },
  actionIconBtn: {
    width: 34,
    height: 34,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  downloadBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: SPACING[12],
    paddingVertical: 7,
    borderRadius: RADIUS.button,
    borderWidth: 1,
  },
  downloadBtnText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12.5,
    fontWeight: '600',
  },
  printBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: SPACING[16],
    paddingVertical: 7,
    borderRadius: RADIUS.button,
  },
  printBtnText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12.5,
    fontWeight: '700',
    color: COLORS.neutral.white,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: SPACING[4],
  },
  modalBody: {
    flex: 1,
    minHeight: 660,
  },
  pdfFullViewerWrapper: {
    flex: 1,
    padding: SPACING[16],
  },
  pdfFrameHolder: {
    flex: 1,
    minHeight: 660,
    borderRadius: RADIUS.card,
    overflow: 'hidden',
  },
  pdfLoadingCard: {
    flex: 1,
    minHeight: 640,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: RADIUS.card,
    borderWidth: 1,
    padding: SPACING[24],
  },
  loadingInnerContent: {
    width: '100%',
    maxWidth: 480,
    alignItems: 'center',
    gap: SPACING[16],
  },
  loadingIconCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  loadingTitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 16,
    fontWeight: '700',
    textAlign: 'center',
  },
  loadingDesc: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12.5,
    textAlign: 'center',
    lineHeight: 18,
  },
  templateStatusBadge: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: RADIUS.circle,
    borderWidth: 1,
  },
  templateStatusBadgeText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11.5,
    fontWeight: '600',
  },
  pdfErrorCard: {
    flex: 1,
    minHeight: 640,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: RADIUS.card,
    borderWidth: 1,
    padding: SPACING[32],
    gap: SPACING[12],
  },
  pdfErrorTitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 16,
    fontWeight: '700',
  },
  pdfErrorSubtitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    color: '#EF4444',
    textAlign: 'center',
    maxWidth: 440,
  },
  retryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: SPACING[16],
    paddingVertical: SPACING[8],
    borderRadius: RADIUS.button,
    marginTop: SPACING[8],
  },
  retryBtnText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.neutral.white,
  },
  pdfLoadingText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
  },
  splitBody: {
    flex: 1,
    padding: SPACING[16],
    gap: SPACING[16],
  },
  desktopSplit: {
    flexDirection: 'row',
  },
  mobileSplit: {
    flexDirection: 'column',
  },
  sideConfigPanel: {
    borderRadius: RADIUS.card,
    borderWidth: 1,
    padding: SPACING[16],
    gap: SPACING[12],
  },
  sectionHeading: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  templateOptionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: SPACING[10],
    borderRadius: RADIUS.sm,
    borderWidth: 1,
    gap: SPACING[8],
  },
  templateOptionCode: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    fontWeight: '700',
  },
  templateOptionMeta: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 10.5,
    marginTop: 2,
  },
  paperSizePillsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  paperPill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
  },
  paperPillText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    color: '#64748B',
  },
  overlayFrameHolder: {
    flex: 1,
    minHeight: 640,
    borderRadius: RADIUS.card,
    overflow: 'hidden',
  },
  calibrationHelperText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11.5,
    lineHeight: 16,
  },
  nudgeControlRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: SPACING[6],
  },
  nudgeLabel: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    fontWeight: '500',
  },
  nudgeBtnGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  nudgeBtn: {
    backgroundColor: '#F1F5F9',
    paddingVertical: 4,
    paddingHorizontal: 8,
    borderRadius: 4,
  },
  nudgeBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#334155',
  },
  nudgeValueDisplay: {
    minWidth: 64,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 4,
    paddingVertical: 4,
    paddingHorizontal: 6,
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
  },
  nudgeValueText: {
    fontFamily: 'monospace',
    fontSize: 11.5,
    fontWeight: 'bold',
  },
  calibActionButtonsRow: {
    flexDirection: 'row',
    gap: SPACING[8],
    marginTop: SPACING[12],
  },
  resetBtn: {
    flex: 1,
    paddingVertical: SPACING[8],
    borderRadius: RADIUS.button,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  resetBtnText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    fontWeight: '600',
  },
  savePrefsBtn: {
    flex: 1.5,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: SPACING[8],
    borderRadius: RADIUS.button,
  },
  savePrefsBtnText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.neutral.white,
  },
});
