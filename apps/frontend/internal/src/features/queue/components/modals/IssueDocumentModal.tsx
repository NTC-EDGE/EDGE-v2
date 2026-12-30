import React, { useState, useEffect, useMemo } from 'react';
import {
  StyleSheet,
  View,
  Text,
  Pressable,
  TouchableOpacity,
  Modal,
  TextInput,
  ScrollView,
  ActivityIndicator,
  Platform,
  useWindowDimensions,
} from 'react-native';
import {
  COLORS,
  EdgeCircleSpinner,
  SPACING,
  RADIUS,
  SHADOWS,
  TYPOGRAPHY,
  Icon as Lucide,
  useTheme,
  toast,
  DatePickerInput,
  RichSoaNoteEditor,
  RichSoaNoteText,
} from '@edge/ui';
import {
  applicationService,
  storageService,
  useServiceNotes,
  ApplicantRequirementItemDto,
  IssueApplicationRequest,
  IssuanceTransitionAction,
  formatOrDisplay,
  resolveEffectiveTenantId,
  resolveIssuanceProfile,
} from '@edge/api';
import { ApplicationData } from '../../../../types/application';
import { IssuedDocumentPrintModal } from './IssuedDocumentPrintModal';
import { ClientFeedbackStatusBanner } from '../../features/walkInFeedback/components/ClientFeedbackStatusBanner';
import { DocumentPrintOptions } from '../../types/documentPrintTypes';
import {
  extractTechnicalFieldsFromFormResponses,
  findMatchingTemplate,
  generateAccountableFormOverlayHtml,
  generateStatutoryDocumentHtml,
  PreviewFormSchemaForExtraction,
} from '../../utils/documentPrintGenerator';
import { resolvePreviewElements } from '../../../../shared/formPreview/core/formPreviewHelpers';
import {
  getIssuanceStageBadge,
  resolveIssuanceAction,
  resolveIssuanceApprovalStage,
} from '../../utils/issuanceApprovalHelpers';

const ISSUANCE_STEP_LABELS: readonly string[] = [
  '1. Draft',
  '2. Chief',
  '3. RD',
  '4. Release',
];

const RD_RETURN_TARGETS: readonly ('Evaluator' | 'Chief')[] = ['Evaluator', 'Chief'];

const DEFAULT_ADMISSION_SLIP_REMARKS = [
  '1. Examinees shall present this Admission Slip and any valid government issued ID with picture or School ID, for students. (No Admission Slip and ID, No Exam.)',
  '2. Examinees who are late for more than 30 minutes shall not be allowed to take the examination.',
  '3. Request for re-schedule of examination must be filed at least 1 week before the date of examination.',
  '4. In case of suspension/cancellation of work in government offices due to force majeure, the scheduled regular examination shall be conducted on the next regular working day.',
].join('\n');

interface IssueDocumentModalProps {
  visible: boolean;
  app: ApplicationData;
  currentOfficerName: string;
  requireIssuanceApprovalChain?: boolean;
  returnToEvaluatorAfterRdApproval?: boolean;
  currentRole?: string;
  currentUserRoles?: readonly string[];
  isAdmin?: boolean;
  canApproveApplication?: boolean;
  onClose: () => void;
  onSuccess: (keepOpenForPrint?: boolean) => Promise<void> | void;
}

export function IssueDocumentModal({
  visible,
  app,
  currentOfficerName,
  requireIssuanceApprovalChain = false,
  returnToEvaluatorAfterRdApproval = true,
  currentRole = '',
  currentUserRoles,
  isAdmin = false,
  canApproveApplication = false,
  onClose,
  onSuccess,
}: IssueDocumentModalProps) {
  const { colors, isDark } = useTheme();
  const { width } = useWindowDimensions();
  const isDesktop = width >= 960;

  const [isLoadingDefaults, setIsLoadingDefaults] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showPrintModal, setShowPrintModal] = useState(false);
  const [selectedApplicantIndex, setSelectedApplicantIndex] = useState<number>(0);
  const [reviewRemarks, setReviewRemarks] = useState('');
  const [showReturnBox, setShowReturnBox] = useState(false);
  const [returnTarget, setReturnTarget] = useState<'Evaluator' | 'Chief'>('Evaluator');

  const currentIssuanceStage = useMemo(() => resolveIssuanceApprovalStage(app), [app]);
  const issuanceStageBadge = useMemo(
    () => getIssuanceStageBadge(currentIssuanceStage),
    [currentIssuanceStage]
  );
  const issuanceAction = useMemo(
    () =>
      resolveIssuanceAction({
        requireChain: requireIssuanceApprovalChain,
        stage: currentIssuanceStage,
        role: currentRole,
        userRoles: currentUserRoles,
        isAdmin,
        canIssueOrEvaluate: true,
        canApproveApplication,
      }),
    [
      requireIssuanceApprovalChain,
      currentIssuanceStage,
      currentRole,
      currentUserRoles,
      isAdmin,
      canApproveApplication,
    ]
  );
  const isFormEditable =
    issuanceAction.mode === 'direct' || issuanceAction.mode === 'prepare';

  const applicantsList = app.applicantsList ?? [];
  const isBulkApp =
    app.applicationType === 'BULK' ||
    app.mode === 'Bulk' ||
    applicantsList.length > 1;
  const activeApplicant = isBulkApp ? applicantsList[selectedApplicantIndex] : applicantsList[0];

  const existingDraftDoc = useMemo(() => {
    const docs = app.issuedDocumentDetails ?? [];
    if (docs.length === 0) return undefined;
    if (activeApplicant?.id) {
      const matched = docs.find((d) => d.applicantId === activeApplicant.id);
      if (matched !== undefined) return matched;
    }
    return docs[selectedApplicantIndex] ?? docs[0];
  }, [app.issuedDocumentDetails, activeApplicant?.id, selectedApplicantIndex]);

  const matchedSoa = useMemo(() => {
    if (!app.soasList || app.soasList.length === 0) return undefined;
    if (activeApplicant?.id) {
      const byApp = app.soasList.find((s) => s.applicantId === activeApplicant.id);
      if (byApp) return byApp;
    }
    return app.soasList[selectedApplicantIndex] ?? app.soasList[0];
  }, [app.soasList, activeApplicant?.id, selectedApplicantIndex]);

  const matchedOp = useMemo(() => {
    if (!app.opsList || app.opsList.length === 0) return undefined;
    if (matchedSoa?.id) {
      const bySoa = app.opsList.find((o) => o.statementOfAccountId === matchedSoa.id);
      if (bySoa) return bySoa;
    }
    if (activeApplicant?.id) {
      const byApp = app.opsList.find((o) => o.applicantId === activeApplicant.id);
      if (byApp) return byApp;
    }
    return app.opsList[selectedApplicantIndex] ?? app.opsList[0];
  }, [app.opsList, matchedSoa?.id, activeApplicant?.id, selectedApplicantIndex]);

  // Application type and variant resolution
  const applicationType =
    app.serviceName ||
    app.permitTitle ||
    app.category ||
    'Statutory License / Permit';

  const isCombinedApplication =
    Boolean(activeApplicant?.includeModification) ||
    Boolean(activeApplicant?.includeDuplicate) ||
    Boolean(activeApplicant?.secondaryServiceVariantId) ||
    Boolean(app.includeModification) ||
    Boolean(app.includeDuplicate) ||
    Boolean(app.secondaryServiceVariantId) ||
    Boolean(activeApplicant?.combinationLabel && activeApplicant.combinationLabel.includes('+')) ||
    Boolean(app.combinationLabel && app.combinationLabel.includes('+'));

  const applicationVariant =
    (isCombinedApplication
      ? (activeApplicant?.combinationLabel || app.combinationLabel)
      : null) ||
    activeApplicant?.serviceVariantName ||
    app.serviceVariantName ||
    app.services?.[0]?.serviceVariantName ||
    '';

  const [activeFormSchema, setActiveFormSchema] = useState<PreviewFormSchemaForExtraction | null>(null);
  const [liveFormFieldValues, setLiveFormFieldValues] = useState<
    Array<{ fieldId: string; fieldLabel: string; value: string }> | null
  >(null);

  const effectiveFieldValues = useMemo(() => {
    if (liveFormFieldValues && liveFormFieldValues.length > 0) {
      return liveFormFieldValues;
    }
    return activeApplicant?.formFieldValues ?? app.formFieldValues;
  }, [liveFormFieldValues, activeApplicant?.formFieldValues, app.formFieldValues]);

  const activeServiceName = useMemo(() => {
    if (activeApplicant?.id && app.services && app.services.length > 0) {
      const matchedSvc = app.services.find((s) => s.applicantId === activeApplicant.id);
      if (matchedSvc?.serviceName) return matchedSvc.serviceName;
    }
    return app.serviceName || app.permitTitle || '';
  }, [activeApplicant?.id, app.services, app.serviceName, app.permitTitle]);

  // Dynamic authoritative issuance profile derived strictly from the applicant's service & variant
  const issuanceProfile = useMemo(
    () =>
      resolveIssuanceProfile({
        serviceName: activeServiceName,
        serviceCategory: app.serviceCategory || app.category,
        variantName: applicationVariant,
        formFieldValues: effectiveFieldValues,
      }),
    [
      activeServiceName,
      app.serviceCategory,
      app.category,
      applicationVariant,
      effectiveFieldValues,
    ]
  );

  const defaultCanonicalDocType = issuanceProfile.canonicalDocumentType;

  // Extract technical details using the EXACT same Form Builder visibility & option-label rules as Application Preview
  const extractedTech = useMemo(
    () =>
      extractTechnicalFieldsFromFormResponses(effectiveFieldValues, {
        formSchema: activeFormSchema,
        activeVariantName: applicationVariant,
      }),
    [effectiveFieldValues, activeFormSchema, applicationVariant]
  );

  const resolvedExamElements = useMemo(
    () =>
      resolvePreviewElements({
        element: activeApplicant?.element || app.element || app.elements,
        elements: activeApplicant?.elements || app.elements,
        formFieldValues: effectiveFieldValues,
        variantName: applicationVariant,
      }),
    [activeApplicant?.element, activeApplicant?.elements, app.element, app.elements, effectiveFieldValues, applicationVariant]
  );

  // Form Fields
  const [formNumber, setFormNumber] = useState<string>('');
  const [licenseNumber, setLicenseNumber] = useState<string>('');
  const [callSign, setCallSign] = useState<string>('');
  const [stationClass, setStationClass] = useState<string>('');
  const [frequencyBand, setFrequencyBand] = useState<string>('');
  const [issueDate, setIssueDate] = useState<string>(
    new Date().toISOString().split('T')[0] ?? ''
  );
  const [expiryDate, setExpiryDate] = useState<string>('');
  const [serviceNoteId, setServiceNoteId] = useState<string | null>(null);
  const [serviceNotes, setServiceNotes] = useState<string>('');
  const [handoffRemarks, setHandoffRemarks] = useState<string>('');
  const [isRenewal, setIsRenewal] = useState<boolean>(false);

  const isServiceNotesLocked =
    existingDraftDoc?.isServiceNotesLocked === true ||
    app.isServiceNotesLocked === true ||
    !isFormEditable;

  const { notes: serviceNoteTemplates } = useServiceNotes({
    serviceId: app.serviceId,
    serviceVariantId: app.serviceVariantId,
    tenantId: app.tenantId,
    enabled: visible && !isServiceNotesLocked && Boolean(app.serviceId),
  });
  const [previousExpiryDate, setPreviousExpiryDate] = useState<string>('');
  const [validityYears, setValidityYears] = useState<number>(1);

  // Auto-loaded metadata
  const [officialReceiptNumber, setOfficialReceiptNumber] = useState<string>('');
  const [originalEvaluatorName, setOriginalEvaluatorName] = useState<string>('');
  const [isAlternateIssuer, setIsAlternateIssuer] = useState<boolean>(false);

  // Live Preview State
  const [previewFormat, setPreviewFormat] = useState<'accountable' | 'pdf'>('pdf');
  const [mobileTab, setMobileTab] = useState<'form' | 'preview'>('form');
  const [pdfBlobUrl, setPdfBlobUrl] = useState<string | null>(null);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const [isLoadingPdf, setIsLoadingPdf] = useState<boolean>(false);
  const [reloadKey, setReloadKey] = useState<number>(0);
  const [applicantPhotoUrl, setApplicantPhotoUrl] = useState<string | null>(null);
  const [applicantPhotosById, setApplicantPhotosById] = useState<Record<string, string>>({});

  // Load live Form Builder schema & field values for the active applicant (ensures 3-way Form Builder <-> Preview <-> Issuance parity)
  useEffect(() => {
    if (!visible || !app.id) return;
    const targetApplicantId = activeApplicant?.id;
    if (!targetApplicantId) {
      setActiveFormSchema(null);
      setLiveFormFieldValues(null);
      return;
    }

    let isMounted = true;
    const fetchSchema = async () => {
      const [res, err] = await applicationService.getApplicantServiceFormSubmission(
        app.id,
        targetApplicantId
      );
      if (!isMounted) return;
      if (err === null && res?.data && Array.isArray(res.data.sections)) {
        const mappedSections = res.data.sections.map((sec) => ({
          id: sec.key,
          key: sec.key,
          title: sec.title,
          metadataJson: sec.metadataJson ?? null,
          visibilityCondition: sec.visibilityCondition ?? null,
          fields: (sec.fields ?? []).map((f) => ({
            id: f.fieldId,
            fieldId: f.fieldId,
            label: f.label,
            type: f.type,
            validationRules: f.validationRules ?? null,
            visibilityCondition: f.visibilityCondition ?? null,
          })),
        }));
        setActiveFormSchema({ sections: mappedSections });

        const flattenedValues: Array<{ fieldId: string; fieldLabel: string; value: string }> = [];
        for (const sec of res.data.sections) {
          for (const f of sec.fields ?? []) {
            if (typeof f.value === 'string' && f.value.trim().length > 0) {
              flattenedValues.push({
                fieldId: f.fieldId,
                fieldLabel: f.label || '',
                value: f.value,
              });
            }
          }
        }
        setLiveFormFieldValues(flattenedValues.length > 0 ? flattenedValues : null);
      }
    };

    void fetchSchema();
    return () => {
      isMounted = false;
    };
  }, [visible, app.id, activeApplicant?.id]);

  // Re-hydrate extracted technical fields cleanly whenever activeApplicant or Form Builder data updates
  useEffect(() => {
    if (!visible) return;
    if (existingDraftDoc !== undefined) {
      setCallSign(
        issuanceProfile.showCallSign
          ? (existingDraftDoc.callSign ?? extractedTech.callSign)
          : ''
      );
      setStationClass(
        issuanceProfile.showStationClass
          ? (existingDraftDoc.stationClass ?? extractedTech.stationClass ?? resolvedExamElements ?? '')
          : ''
      );
      setFrequencyBand(
        issuanceProfile.showFrequencyBand
          ? (existingDraftDoc.frequencyBand ?? extractedTech.frequencyBand)
          : ''
      );
      return;
    }
    setCallSign(issuanceProfile.showCallSign ? extractedTech.callSign : '');
    setStationClass(
      issuanceProfile.showStationClass
        ? (extractedTech.stationClass || resolvedExamElements || '')
        : ''
    );
    setFrequencyBand(issuanceProfile.showFrequencyBand ? extractedTech.frequencyBand : '');
  }, [
    visible,
    activeApplicant?.id,
    existingDraftDoc,
    issuanceProfile.showCallSign,
    issuanceProfile.showStationClass,
    issuanceProfile.showFrequencyBand,
    extractedTech.callSign,
    extractedTech.stationClass,
    extractedTech.frequencyBand,
    resolvedExamElements,
  ]);

  // Load recommended sequential control numbers or prefill saved issuance draft
  useEffect(() => {
    if (!visible || !app.id) return;

    let isMounted = true;
    setShowReturnBox(false);
    setReviewRemarks('');
    setReturnTarget('Evaluator');

    const rawDefaultOr = (app.payment?.orNumbers && app.payment.orNumbers.length > 0)
      ? app.payment.orNumbers.join(', ')
      : (app.payment?.orNumber ?? '');
    const cleanOr = (val: string) => formatOrDisplay(val);

    if (existingDraftDoc !== undefined && existingDraftDoc.formNumber.trim().length > 0) {
      setFormNumber(existingDraftDoc.formNumber);
      setLicenseNumber(
        issuanceProfile.showSecondaryNumber ? (existingDraftDoc.licenseNumber ?? '') : ''
      );
      setOfficialReceiptNumber(cleanOr(existingDraftDoc.officialReceiptNumber ?? rawDefaultOr));
      setOriginalEvaluatorName(
        existingDraftDoc.originalEvaluatorName ??
          existingDraftDoc.preparedByStaffName ??
          app.evaluatingOfficer ??
          ''
      );
      if (typeof existingDraftDoc.issueDate === 'string' && existingDraftDoc.issueDate.trim().length > 0) {
        const parsedIssue = new Date(existingDraftDoc.issueDate);
        if (!Number.isNaN(parsedIssue.getTime())) {
          setIssueDate(parsedIssue.toISOString().split('T')[0] ?? '');
        }
      }
      if (!issuanceProfile.showExpiryDate) {
        setExpiryDate('');
      } else if (
        typeof existingDraftDoc.expiryDate === 'string' &&
        existingDraftDoc.expiryDate.trim().length > 0
      ) {
        const parsedExpiry = new Date(existingDraftDoc.expiryDate);
        if (!Number.isNaN(parsedExpiry.getTime())) {
          setExpiryDate(parsedExpiry.toISOString().split('T')[0] ?? '');
        }
      } else {
        setExpiryDate('');
      }
      const resolvedExistingNotes =
        (existingDraftDoc.serviceNotes ?? '').trim() ||
        (app.serviceNotes ?? '').trim() ||
        (app.defaultServiceNotes ?? '').trim() ||
        (existingDraftDoc.remarks ?? '').trim() ||
        (issuanceProfile.isExamAdmission ? DEFAULT_ADMISSION_SLIP_REMARKS : '');
      setServiceNotes(resolvedExistingNotes);
      setServiceNoteId(existingDraftDoc.serviceNoteId ?? app.serviceNoteId ?? null);
      setHandoffRemarks('');
      const orig = (
        existingDraftDoc.originalEvaluatorName ??
        app.evaluatingOfficer ??
        ''
      )
        .trim()
        .toLowerCase();
      const curr = currentOfficerName.trim().toLowerCase();
      setIsAlternateIssuer(orig.length > 0 && curr.length > 0 && orig !== curr);
      setIsLoadingDefaults(false);
      return () => {
        isMounted = false;
      };
    }

    setIsLoadingDefaults(true);
    setHandoffRemarks('');
    setServiceNoteId(app.serviceNoteId ?? null);
    const initialServiceNotes =
      (app.serviceNotes ?? '').trim() ||
      (app.defaultServiceNotes ?? '').trim() ||
      (issuanceProfile.isExamAdmission ? DEFAULT_ADMISSION_SLIP_REMARKS : '');
    setServiceNotes(initialServiceNotes);

    const loadRecommendations = async () => {
      const [res, err] = await applicationService.getNextDocumentNumbers(app.id);
      if (!isMounted) return;
      setIsLoadingDefaults(false);

      if (err === null && res?.data) {
        const d = res.data;
        setFormNumber(d.recommendedFormNumber ?? '');
        setLicenseNumber(issuanceProfile.showSecondaryNumber ? (d.recommendedLicenseNumber ?? '') : '');
        setOfficialReceiptNumber(cleanOr(d.officialReceiptNumber ?? rawDefaultOr));
        setOriginalEvaluatorName(d.originalEvaluatorName ?? app.evaluatingOfficer ?? '');
        setIsRenewal(issuanceProfile.showExpiryDate && Boolean(d.isRenewal));
        setPreviousExpiryDate(
          issuanceProfile.showExpiryDate && d.previousExpiryDate ? String(d.previousExpiryDate) : ''
        );

        // Set default expiry date ONLY when this document type carries validity/expiry
        if (!issuanceProfile.showExpiryDate) {
          setExpiryDate('');
        } else if (typeof d.recommendedExpiryDate === 'string' && d.recommendedExpiryDate.trim().length > 0) {
          const parsedRec = new Date(d.recommendedExpiryDate);
          if (!Number.isNaN(parsedRec.getTime())) {
            const now = new Date();
            // Ensure renewal expiry always advances into at least next year (Row 114)
            if (Boolean(d.isRenewal) && parsedRec.getFullYear() <= now.getFullYear()) {
              const advanced = new Date(now);
              advanced.setFullYear(now.getFullYear() + 1);
              setExpiryDate(advanced.toISOString().split('T')[0] ?? '');
            } else {
              setExpiryDate(parsedRec.toISOString().split('T')[0] ?? '');
            }
          }
        } else if (issuanceProfile.defaultValidityYears !== null) {
          const issue = new Date();
          const expiry = new Date();
          expiry.setFullYear(issue.getFullYear() + issuanceProfile.defaultValidityYears);
          setExpiryDate(expiry.toISOString().split('T')[0] ?? '');
        } else {
          setExpiryDate('');
        }

        // Detect alternate issuer status
        const orig = (d.originalEvaluatorName ?? app.evaluatingOfficer ?? '').trim().toLowerCase();
        const curr = currentOfficerName.trim().toLowerCase();
        if (orig.length > 0 && curr.length > 0 && orig !== curr) {
          setIsAlternateIssuer(true);
        } else {
          setIsAlternateIssuer(false);
        }
      } else {
        // Fallback default format
        const year = new Date().getFullYear();
        const officeCode = app.office ?? 'R07';
        const formTag = issuanceProfile.isExamAdmission ? 'ADM' : 'FORM';
        setFormNumber(`NTC-${officeCode}-${year}-${formTag}-1001`);
        if (issuanceProfile.showSecondaryNumber) {
          const secTag =
            issuanceProfile.canonicalDocumentType === 'License'
              ? 'LIC'
              : issuanceProfile.canonicalDocumentType === 'Permit'
                ? 'PER'
                : issuanceProfile.canonicalDocumentType === 'Accreditation'
                  ? 'ACC'
                  : 'CERT';
          setLicenseNumber(`NTC-${officeCode}-${year}-${secTag}-1001`);
        } else {
          setLicenseNumber('');
        }
        if (!issuanceProfile.showExpiryDate) {
          setExpiryDate('');
        } else if (issuanceProfile.defaultValidityYears !== null) {
          const expiry = new Date();
          expiry.setFullYear(expiry.getFullYear() + issuanceProfile.defaultValidityYears);
          setExpiryDate(expiry.toISOString().split('T')[0] ?? '');
        }
        setOfficialReceiptNumber(cleanOr(rawDefaultOr));
      }
    };

    void loadRecommendations();

    return () => {
      isMounted = false;
    };
  }, [
    visible,
    app.id,
    app.office,
    app.payment?.orNumber,
    app.evaluatingOfficer,
    existingDraftDoc,
    currentOfficerName,
    issuanceProfile.showSecondaryNumber,
    issuanceProfile.showExpiryDate,
    issuanceProfile.defaultValidityYears,
    issuanceProfile.isExamAdmission,
    issuanceProfile.canonicalDocumentType,
  ]);

  const effectiveOrNumber = useMemo(() => {
    if (matchedOp?.officialReceiptNumber && matchedOp.officialReceiptNumber.trim().length > 0) {
      return formatOrDisplay(matchedOp.officialReceiptNumber);
    }
    return officialReceiptNumber;
  }, [matchedOp?.officialReceiptNumber, officialReceiptNumber]);

  const effectiveSoaNumber = matchedSoa?.soaNumber || app.soaNumber || 'N/A';
  const effectiveOpNumber = matchedOp?.opNumber || app.payment?.opNumber || 'N/A';

  const effectiveAppForPreview = useMemo<ApplicationData>(() => {
    if (!activeApplicant) return app;
    return {
      ...app,
      applicant: activeApplicant.name || app.applicant,
      basicInfo: activeApplicant.basicInfo ?? app.basicInfo,
      address: {
        streetAddress: activeApplicant.streetAddress || activeApplicant.address || app.address?.streetAddress || '',
        address: activeApplicant.address || activeApplicant.streetAddress || app.address?.address || '',
        barangay: activeApplicant.barangay || app.address?.barangay || '',
        city: activeApplicant.city || app.address?.city || '',
        province: activeApplicant.province || app.address?.province || '',
        region: activeApplicant.region || app.address?.region || '',
        zipCode: activeApplicant.zipCode || app.address?.zipCode || '',
      },
      applicantsList: [activeApplicant],
    };
  }, [app, activeApplicant]);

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
            // Graceful fallback
          }
        }

        if (active && Object.keys(nextMap).length > 0) {
          setApplicantPhotosById((prev) => ({ ...prev, ...nextMap }));
          const firstResolved =
            (activeApplicant?.id && nextMap[activeApplicant.id]) ||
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
  }, [visible, app.id, app.requirements, applicantsList, app.tenantId, isBulkApp, activeApplicant?.id]);

  // Active print options for live preview rendering
  const currentPrintOptions: DocumentPrintOptions = useMemo(() => {
    const activePhoto =
      (activeApplicant?.id && applicantPhotosById[activeApplicant.id]) ||
      applicantPhotoUrl ||
      undefined;
    const baseQr = `NTC-VERIFY-${formNumber.trim() || app.referenceNumber || app.applicationNumber || app.id.slice(0, 8).toUpperCase()}`;
    return {
      outputMode: previewFormat === 'accountable' ? 'accountable_form' : 'plain_paper',
      paperSize: 'letter',
      orientation: 'portrait',
      calibration: { offsetXmm: 0, offsetYmm: 0, scalePercent: 100 },
      issuedDocumentType: defaultCanonicalDocType,
      formNumber: formNumber.trim(),
      licenseNumber: issuanceProfile.showSecondaryNumber ? licenseNumber.trim() : undefined,
      callSign: issuanceProfile.showCallSign ? callSign.trim().toUpperCase() : undefined,
      stationClass: issuanceProfile.showStationClass ? stationClass.trim() : undefined,
      frequencyBand: issuanceProfile.showFrequencyBand ? frequencyBand.trim() : undefined,
      issueDate,
      expiryDate: issuanceProfile.showExpiryDate ? expiryDate : undefined,
      officialReceiptNumber: effectiveOrNumber,
      signatoryName: currentOfficerName,
      remarks: serviceNotes.trim(),
      serviceNotes: serviceNotes.trim(),
      applicantPhotoUrl: activePhoto,
      applicantPhotosById,
      qrCodeValue: baseQr,
    };
  }, [
    previewFormat,
    defaultCanonicalDocType,
    issuanceProfile.showSecondaryNumber,
    issuanceProfile.showCallSign,
    issuanceProfile.showStationClass,
    issuanceProfile.showFrequencyBand,
    issuanceProfile.showExpiryDate,
    formNumber,
    licenseNumber,
    callSign,
    stationClass,
    frequencyBand,
    issueDate,
    expiryDate,
    effectiveOrNumber,
    currentOfficerName,
    serviceNotes,
    activeApplicant?.id,
    applicantPhotoUrl,
    applicantPhotosById,
    app.referenceNumber,
    app.applicationNumber,
    app.id,
  ]);

  const printModalInitialOptions = useMemo<Partial<DocumentPrintOptions>>(
    () => ({
      issuedDocumentType: defaultCanonicalDocType,
      formNumber: formNumber.trim(),
      licenseNumber: issuanceProfile.showSecondaryNumber ? licenseNumber.trim() : undefined,
      callSign: issuanceProfile.showCallSign ? callSign.trim().toUpperCase() : undefined,
      stationClass: issuanceProfile.showStationClass ? stationClass.trim() : undefined,
      frequencyBand: issuanceProfile.showFrequencyBand ? frequencyBand.trim() : undefined,
      issueDate,
      expiryDate: issuanceProfile.showExpiryDate ? expiryDate : undefined,
      officialReceiptNumber: effectiveOrNumber,
      signatoryName: currentOfficerName,
      remarks: serviceNotes.trim(),
      serviceNotes: serviceNotes.trim(),
      applicantPhotoUrl: currentPrintOptions.applicantPhotoUrl,
      applicantPhotosById,
      qrCodeValue: currentPrintOptions.qrCodeValue,
    }),
    [
      defaultCanonicalDocType,
      issuanceProfile.showSecondaryNumber,
      issuanceProfile.showCallSign,
      issuanceProfile.showStationClass,
      issuanceProfile.showFrequencyBand,
      issuanceProfile.showExpiryDate,
      formNumber,
      licenseNumber,
      callSign,
      stationClass,
      frequencyBand,
      issueDate,
      expiryDate,
      effectiveOrNumber,
      currentOfficerName,
      serviceNotes,
      currentPrintOptions.applicantPhotoUrl,
      applicantPhotosById,
      currentPrintOptions.qrCodeValue,
    ]
  );

  const activeTemplate = useMemo(() => {
    return findMatchingTemplate(effectiveAppForPreview);
  }, [effectiveAppForPreview]);

  // Accountable Form Overlay HTML
  const accountableOverlayHtml = useMemo(() => {
    try {
      return generateAccountableFormOverlayHtml(effectiveAppForPreview, currentPrintOptions, activeTemplate);
    } catch {
      return '';
    }
  }, [effectiveAppForPreview, currentPrintOptions, activeTemplate]);

  // Full Statutory Document HTML (fallback or plain bond paper mode)
  const statutoryHtml = useMemo(() => {
    try {
      return generateStatutoryDocumentHtml(effectiveAppForPreview, currentPrintOptions);
    } catch {
      return '';
    }
  }, [effectiveAppForPreview, currentPrintOptions]);

  // Load PDF preview when PDF tab is selected
  useEffect(() => {
    let active = true;
    let createdUrl: string | null = null;

    if (visible && app?.id && Platform.OS === 'web' && previewFormat === 'pdf') {
      setIsLoadingPdf(true);
      setPdfError(null);

      const loadBlob = async () => {
        try {
          const [blob, err] = await applicationService.previewIssuedDocumentPdf(app.id, {
            formNumber: formNumber.trim(),
            licenseNumber: issuanceProfile.showSecondaryNumber ? licenseNumber.trim() : undefined,
            issueDate,
            expiryDate: issuanceProfile.showExpiryDate ? expiryDate : undefined,
            documentType: defaultCanonicalDocType,
            stationClass: issuanceProfile.showStationClass ? stationClass.trim() : undefined,
            frequencyBand: issuanceProfile.showFrequencyBand ? frequencyBand.trim() : undefined,
            callSign: issuanceProfile.showCallSign ? callSign.trim().toUpperCase() : undefined,
            remarks: serviceNotes.trim(),
            serviceNotes: serviceNotes.trim(),
            applicantId: activeApplicant?.id,
          });

          if (!active) return;

          if (err === null && blob !== null && typeof window !== 'undefined') {
            createdUrl = window.URL.createObjectURL(blob);
            setPdfBlobUrl(createdUrl);
            setPdfError(null);
          } else {
            setPdfBlobUrl(null);
            setPdfError(
              typeof err === 'string' && err.trim().length > 0
                ? err
                : 'Unable to load the document PDF preview. Please retry.'
            );
          }
        } catch {
          if (!active) return;
          setPdfBlobUrl(null);
          setPdfError('Unable to load the document PDF preview. Please retry.');
        } finally {
          if (active) {
            setIsLoadingPdf(false);
          }
        }
      };

      const debounceTimer = setTimeout(() => {
        void loadBlob();
      }, 450);

      return () => {
        active = false;
        clearTimeout(debounceTimer);
        if (createdUrl !== null && typeof window !== 'undefined') {
          window.URL.revokeObjectURL(createdUrl);
        }
      };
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
    previewFormat,
    formNumber,
    licenseNumber,
    issueDate,
    expiryDate,
    defaultCanonicalDocType,
    issuanceProfile.showSecondaryNumber,
    issuanceProfile.showExpiryDate,
    issuanceProfile.showStationClass,
    issuanceProfile.showFrequencyBand,
    issuanceProfile.showCallSign,
    stationClass,
    frequencyBand,
    callSign,
    serviceNotes,
    activeApplicant?.id,
    reloadKey,
  ]);

  const canSubmit =
    formNumber.trim().length > 0 &&
    defaultCanonicalDocType.length > 0 &&
    !isSubmitting &&
    !isLoadingDefaults;

  const buildPayload = (): IssueApplicationRequest => ({
    formNumber: formNumber.trim(),
    documentType: defaultCanonicalDocType,
    licenseNumber:
      issuanceProfile.showSecondaryNumber && licenseNumber.trim().length > 0
        ? licenseNumber.trim()
        : undefined,
    callSign:
      issuanceProfile.showCallSign && callSign.trim().length > 0
        ? callSign.trim().toUpperCase()
        : undefined,
    stationClass:
      issuanceProfile.showStationClass && stationClass.trim().length > 0
        ? stationClass.trim()
        : undefined,
    frequencyBand:
      issuanceProfile.showFrequencyBand && frequencyBand.trim().length > 0
        ? frequencyBand.trim()
        : undefined,
    issueDate: new Date(issueDate || Date.now()).toISOString(),
    expiryDate:
      issuanceProfile.showExpiryDate && expiryDate.trim().length > 0
        ? new Date(expiryDate).toISOString()
        : undefined,
    serviceNoteId: serviceNoteId ?? undefined,
    serviceNotes: serviceNotes.trim().length > 0 ? serviceNotes.trim() : undefined,
    remarks: serviceNotes.trim().length > 0 ? serviceNotes.trim() : undefined,
    handoffRemarks: handoffRemarks.trim().length > 0 ? handoffRemarks.trim() : undefined,
  });

  const handleSaveDraft = async (endorseToChief: boolean) => {
    if (!canSubmit) return;

    setIsSubmitting(true);
    const basePayload = buildPayload();
    const [, err] = await applicationService.saveIssuanceDraft(app.id, {
      ...basePayload,
      endorseToChief,
      endorsementRemarks:
        endorseToChief && handoffRemarks.trim().length > 0 ? handoffRemarks.trim() : undefined,
    });
    setIsSubmitting(false);

    if (err !== null) {
      const errMsg =
        typeof err === 'string' && err.trim().length > 0
          ? err.trim()
          : 'Failed to save issuance draft.';
      toast.error(errMsg);
      return;
    }

    toast.success(
      endorseToChief
        ? 'Issuance draft saved and endorsed to Chief of EOD.'
        : 'Issuance draft saved.'
    );
    await onSuccess(false);
  };

  const handleTransitionApproval = async (
    action: IssuanceTransitionAction,
    target?: 'Evaluator' | 'Chief'
  ) => {
    if (isSubmitting) return;
    const trimmedReview = reviewRemarks.trim();
    if (action === 'ReturnForRevision' && trimmedReview.length === 0) {
      toast.error('Please enter return remarks.');
      return;
    }

    setIsSubmitting(true);
    const [res, err] = await applicationService.transitionIssuanceApproval(app.id, {
      action,
      returnTarget: action === 'ReturnForRevision' ? target : undefined,
      remarks: trimmedReview.length > 0 ? trimmedReview : undefined,
    });
    setIsSubmitting(false);

    if (err !== null) {
      const errMsg =
        typeof err === 'string' && err.trim().length > 0
          ? err.trim()
          : 'Failed to update issuance approval status.';
      toast.error(errMsg);
      return;
    }

    toast.success(res?.message || 'Issuance approval updated.');
    await onSuccess(false);
  };

  const handleConfirm = async (openPrint = false) => {
    if (!canSubmit) return;

    setIsSubmitting(true);
    const payload = buildPayload();

    const [, err] = await applicationService.issueApplication(app.id, payload);
    setIsSubmitting(false);

    if (err !== null) {
      const errMsg =
        typeof err === 'string' && err.trim().length > 0
          ? err.trim()
          : 'Failed to issue document.';
      toast.error(errMsg);
      return;
    }

    toast.success(`${defaultCanonicalDocType} issued successfully.`);
    await onSuccess(openPrint);

    if (openPrint) {
      setShowPrintModal(true);
    } else {
      onClose();
    }
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <View
          style={[
            styles.container,
            {
              backgroundColor: isDark ? colors.neutral[800] : COLORS.neutral.white,
              maxWidth: isDesktop ? 1120 : 540,
            },
          ]}
        >
          {/* Header */}
          <View style={styles.header}>
            <View style={styles.headerTitleRow}>
              <View
                style={[
                  styles.iconWrapper,
                  { backgroundColor: isDark ? '#064E3B' : COLORS.semantic.successBg },
                ]}
              >
                <Lucide
                  name="check-circle"
                  size={24}
                  color={isDark ? '#34D399' : COLORS.semantic.success}
                />
              </View>
              <View style={styles.headerText}>
                <Text
                  style={[
                    styles.title,
                    { color: isDark ? colors.neutral[100] : COLORS.neutral[900] },
                  ]}
                >
                  {issuanceProfile.modalTitle}
                </Text>
                <Text
                  style={[
                    styles.subtitle,
                    { color: isDark ? colors.neutral[400] : COLORS.neutral[500] },
                  ]}
                >
                  Sign off, verify accountable form preview, and finalize issuance for{' '}
                  <Text
                    style={[
                      styles.highlightName,
                      { color: isDark ? colors.neutral[200] : COLORS.neutral[800] },
                    ]}
                  >
                    {app.applicant}
                  </Text>
                </Text>
                {applicationVariant.length > 0 && (
                  <View
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      alignSelf: 'flex-start',
                      gap: 5,
                      marginTop: 6,
                      paddingHorizontal: 8,
                      paddingVertical: 3,
                      borderRadius: 999,
                      backgroundColor: isCombinedApplication
                        ? (isDark ? 'rgba(16, 185, 129, 0.2)' : '#ECFDF5')
                        : (isDark ? colors.neutral[700] : '#F1F5F9'),
                      borderWidth: 1,
                      borderColor: isCombinedApplication
                        ? (isDark ? '#059669' : '#A7F3D0')
                        : (isDark ? colors.neutral[600] : '#CBD5E1'),
                    }}
                  >
                    <Lucide
                      name="layers"
                      size={11}
                      color={isCombinedApplication ? (isDark ? '#34D399' : '#047857') : (isDark ? colors.neutral[300] : '#475569')}
                    />
                    <Text
                      style={{
                        fontSize: 11,
                        fontWeight: '700',
                        color: isCombinedApplication ? (isDark ? '#34D399' : '#047857') : (isDark ? colors.neutral[200] : '#334155'),
                      }}
                    >
                      {isCombinedApplication ? `Combined: ${applicationVariant}` : applicationVariant}
                    </Text>
                  </View>
                )}
              </View>
            </View>

            <TouchableOpacity
              onPress={onClose}
              style={[
                styles.closeButton,
                { backgroundColor: isDark ? colors.neutral[700] : colors.neutral[100] },
              ]}
              activeOpacity={0.7}
            >
              <Lucide name="x" size={18} color={isDark ? colors.neutral[300] : colors.neutral[600]} />
            </TouchableOpacity>
          </View>

          {/* Pre-Release Client Satisfaction Measurement (CSM) Status Banner */}
          <ClientFeedbackStatusBanner
            visible={visible}
            hideWhileLoading={isLoadingDefaults}
            applicationId={app.id}
            tenantId={resolveEffectiveTenantId(app.tenantId)}
            referenceNumber={app.referenceNumber}
            serviceName={applicationType}
            applicantName={app.applicant}
            applicantEmail={activeApplicant?.email ?? app.applicantsList?.[0]?.email ?? app.companyDetails?.email}
            defaultClientType={isBulkApp ? 'Business' : 'Citizen'}
          />

          {/* Post-Payment Issuance Approval Chain Progress Strip */}
          {requireIssuanceApprovalChain && (
            <View
              style={{
                padding: SPACING[10],
                borderRadius: RADIUS.input,
                borderWidth: 1,
                borderColor: isDark ? colors.neutral[700] : '#DBEAFE',
                backgroundColor: isDark ? colors.neutral[900] : '#F8FAFC',
                marginBottom: SPACING[10],
                gap: 8,
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  {ISSUANCE_STEP_LABELS.map((stepLabel, idx) => {
                    const isDone = issuanceStageBadge.stepIndex > idx;
                    const isActive = issuanceStageBadge.stepIndex === idx;
                    return (
                      <View
                        key={stepLabel}
                        style={{
                          paddingHorizontal: 8,
                          paddingVertical: 3,
                          borderRadius: 999,
                          backgroundColor: isDone
                            ? '#059669'
                            : isActive
                              ? issuanceStageBadge.bg
                              : (isDark ? colors.neutral[800] : '#E2E8F0'),
                        }}
                      >
                        <Text
                          style={{
                            fontSize: 11,
                            fontWeight: '700',
                            color: isDone || isActive
                              ? '#FFFFFF'
                              : (isDark ? colors.neutral[400] : '#64748B'),
                          }}
                        >
                          {stepLabel}
                        </Text>
                      </View>
                    );
                  })}
                </View>
                <Text
                  style={{
                    fontSize: 11.5,
                    fontWeight: '700',
                    color: isDark ? colors.neutral[200] : '#1E293B',
                  }}
                >
                  {issuanceStageBadge.label}
                </Text>
              </View>

              {(app.issuanceChiefApprovedByName || app.issuanceRdApprovedByName) && (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
                  {app.issuanceChiefApprovedByName && (
                    <Text style={{ fontSize: 11.5, color: isDark ? '#34D399' : '#047857', fontWeight: '600' }}>
                      Chief: {app.issuanceChiefApprovedByName}
                    </Text>
                  )}
                  {app.issuanceRdApprovedByName && (
                    <Text style={{ fontSize: 11.5, color: isDark ? '#34D399' : '#047857', fontWeight: '600' }}>
                      RD: {app.issuanceRdApprovedByName}
                    </Text>
                  )}
                </View>
              )}

              {typeof (app.issuanceReturnRemarks ?? existingDraftDoc?.issuanceReturnRemarks) === 'string' &&
                (app.issuanceReturnRemarks ?? existingDraftDoc?.issuanceReturnRemarks ?? '').trim().length > 0 && (
                  <View
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 6,
                      paddingHorizontal: 8,
                      paddingVertical: 6,
                      borderRadius: RADIUS.sm,
                      backgroundColor: isDark ? 'rgba(220, 38, 38, 0.16)' : '#FEF2F2',
                      borderWidth: 1,
                      borderColor: isDark ? '#B91C1C' : '#FECACA',
                    }}
                  >
                    <Lucide name="alert-circle" size={14} color={isDark ? '#FCA5A5' : '#DC2626'} />
                    <Text
                      style={{
                        flex: 1,
                        fontSize: 12,
                        color: isDark ? '#FECACA' : '#991B1B',
                        fontWeight: '600',
                      }}
                    >
                      Returned: {app.issuanceReturnRemarks ?? existingDraftDoc?.issuanceReturnRemarks}
                    </Text>
                  </View>
                )}
            </View>
          )}

          {/* Alternate Evaluator Disclaimer Banner */}
          {isAlternateIssuer && (
            <View
              style={[
                styles.alternateBanner,
                {
                  backgroundColor: isDark ? '#422006' : '#FEF3C7',
                  borderColor: isDark ? '#B45309' : '#F59E0B',
                },
              ]}
            >
              <Lucide name="alert-triangle" size={16} color={isDark ? '#FBBF24' : '#D97706'} />
              <Text
                style={[
                  styles.alternateBannerText,
                  { color: isDark ? '#FEF3C7' : '#92400E' },
                ]}
              >
                You are issuing as an <Text style={{ fontWeight: '700' }}>Alternate Issuing Officer</Text> on behalf of{' '}
                <Text style={{ fontWeight: '700' }}>{originalEvaluatorName || 'Primary Evaluator'}</Text>.
                Both officers will be logged in the permanent statutory audit trail.
              </Text>
            </View>
          )}

          {/* Mobile / Narrow Screen Tab Switcher */}
          {!isDesktop && (
            <View
              style={[
                styles.mobileTabsWrap,
                { backgroundColor: isDark ? colors.neutral[900] : colors.neutral[100] },
              ]}
            >
              <TouchableOpacity
                onPress={() => setMobileTab('form')}
                style={[
                  styles.mobileTabBtn,
                  mobileTab === 'form' && {
                    backgroundColor: isDark ? colors.neutral[700] : COLORS.neutral.white,
                  },
                ]}
                activeOpacity={0.8}
              >
                <Lucide
                  name="edit-3"
                  size={14}
                  color={mobileTab === 'form' ? colors.brand[600] : colors.neutral[500]}
                />
                <Text
                  style={[
                    styles.mobileTabBtnText,
                    {
                      color:
                        mobileTab === 'form'
                          ? colors.brand[600]
                          : isDark
                            ? colors.neutral[400]
                            : colors.neutral[600],
                      fontWeight: mobileTab === 'form' ? '700' : '500',
                    },
                  ]}
                >
                  Issuance Details
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => setMobileTab('preview')}
                style={[
                  styles.mobileTabBtn,
                  mobileTab === 'preview' && {
                    backgroundColor: isDark ? colors.neutral[700] : COLORS.neutral.white,
                  },
                ]}
                activeOpacity={0.8}
              >
                <Lucide
                  name="eye"
                  size={14}
                  color={mobileTab === 'preview' ? colors.brand[600] : colors.neutral[500]}
                />
                <Text
                  style={[
                    styles.mobileTabBtnText,
                    {
                      color:
                        mobileTab === 'preview'
                          ? colors.brand[600]
                          : isDark
                            ? colors.neutral[400]
                            : colors.neutral[600],
                      fontWeight: mobileTab === 'preview' ? '700' : '500',
                    },
                  ]}
                >
                  Document Preview
                </Text>
              </TouchableOpacity>
            </View>
          )}

          {isLoadingDefaults ? (
            <View
              style={[
                styles.loadingCard,
                {
                  backgroundColor: isDark ? colors.neutral[900] : '#FFFFFF',
                  borderColor: isDark ? colors.neutral[800] : colors.neutral[200],
                },
              ]}
            >
              <View style={styles.loadingInnerContent}>
                <EdgeCircleSpinner />
                <Text
                  style={[
                    styles.loadingTitle,
                    { color: isDark ? colors.neutral[100] : colors.neutral[900] },
                  ]}
                >
                  Preparing {activeTemplate.title}...
                </Text>
              </View>
            </View>
          ) : (
            <View style={[styles.mainLayout, isDesktop && styles.desktopLayout]}>
              {/* Left Column for Bulk Applications: Applicants List (Names Only) */}
              {isBulkApp && applicantsList.length > 1 && (
                <View
                  style={[
                    styles.bulkSidebar,
                    {
                      backgroundColor: isDark ? colors.neutral[900] : '#F8FAFC',
                      borderColor: isDark ? colors.neutral[700] : colors.neutral[200],
                      width: isDesktop ? 240 : '100%',
                    },
                  ]}
                >
                  <View style={styles.bulkSidebarHeader}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <Lucide name="users" size={15} color={isDark ? colors.brand[400] : '#1D4ED8'} />
                      <Text
                        style={[
                          styles.bulkSidebarTitle,
                          { color: isDark ? colors.neutral[100] : '#1E293B' },
                        ]}
                      >
                        Applicants List
                      </Text>
                    </View>
                    <View
                      style={[
                        styles.bulkCountBadge,
                        {
                          backgroundColor: isDark ? colors.brand[950] : '#EFF6FF',
                          borderColor: isDark ? colors.brand[700] : '#BFDBFE',
                        },
                      ]}
                    >
                      <Text
                        style={{
                          fontSize: 11,
                          fontWeight: '700',
                          color: isDark ? colors.brand[300] : '#1D4ED8',
                        }}
                      >
                        {applicantsList.length}
                      </Text>
                    </View>
                  </View>

                  <ScrollView
                    style={isDesktop ? { maxHeight: 460 } : { maxHeight: 160 }}
                    showsVerticalScrollIndicator={false}
                  >
                    {applicantsList.map((applicantItem, idx) => {
                      const isSelected = selectedApplicantIndex === idx;
                      return (
                        <TouchableOpacity
                          key={applicantItem.id || `bulk-app-${idx}`}
                          onPress={() => setSelectedApplicantIndex(idx)}
                          style={[
                            styles.bulkApplicantCard,
                            {
                              backgroundColor: isSelected
                                ? (isDark ? colors.brand[950] : '#EFF6FF')
                                : (isDark ? colors.neutral[800] : '#FFFFFF'),
                              borderColor: isSelected
                                ? (isDark ? colors.brand[500] : '#2563EB')
                                : (isDark ? colors.neutral[700] : '#E2E8F0'),
                            },
                          ]}
                          activeOpacity={0.75}
                        >
                          <View
                            style={[
                              styles.bulkApplicantIndex,
                              {
                                backgroundColor: isSelected
                                  ? '#2563EB'
                                  : (isDark ? colors.neutral[700] : '#F1F5F9'),
                              },
                            ]}
                          >
                            <Text
                              style={{
                                fontSize: 11,
                                fontWeight: '700',
                                color: isSelected
                                  ? '#FFFFFF'
                                  : (isDark ? colors.neutral[200] : '#475569'),
                              }}
                            >
                              {idx + 1}
                            </Text>
                          </View>
                          <Text
                            style={{
                              flex: 1,
                              fontSize: 12.5,
                              fontWeight: isSelected ? '700' : '600',
                              color: isSelected
                                ? (isDark ? colors.brand[300] : '#1D4ED8')
                                : (isDark ? colors.neutral[100] : '#1E293B'),
                            }}
                            numberOfLines={1}
                          >
                            {applicantItem.name || `Applicant #${idx + 1}`}
                          </Text>
                          <Lucide
                            name="chevron-right"
                            size={14}
                            color={isSelected ? '#2563EB' : '#94A3B8'}
                          />
                        </TouchableOpacity>
                      );
                    })}
                  </ScrollView>
                </View>
              )}

              {/* Form Input Column */}
              {(isDesktop || mobileTab === 'form') && (
                <View style={[styles.formColumn, isDesktop && { flex: 1, maxWidth: 480, minWidth: 0 }]}>
                  <ScrollView style={styles.scrollArea} showsVerticalScrollIndicator={false}>
                    <View
                      style={[styles.fields, !isFormEditable && { opacity: 0.85 }]}
                      pointerEvents={isFormEditable ? 'auto' : 'none'}
                    >
                      {/* Application Type & Variant Banner */}
                      <View
                        style={[
                          styles.appTypeCard,
                          {
                            backgroundColor: isDark ? colors.neutral[900] : colors.neutral[50],
                            borderColor: isDark ? colors.neutral[700] : colors.neutral[200],
                          },
                        ]}
                      >
                        <View style={styles.appTypeHeader}>
                          <View
                            style={[
                              styles.appTypeIconWrap,
                              { backgroundColor: isDark ? colors.brand[950] : colors.brand[50] },
                            ]}
                          >
                            <Lucide
                              name="award"
                              size={18}
                              color={isDark ? colors.brand[400] : COLORS.brand[700]}
                            />
                          </View>
                          <View style={{ flex: 1, minWidth: 0 }}>
                            <Text
                              style={[
                                styles.appTypeLabel,
                                { color: isDark ? colors.neutral[400] : colors.neutral[500] },
                              ]}
                            >
                              {isBulkApp && activeApplicant
                                ? `APPLICANT • ${activeApplicant.name.toUpperCase()}`
                                : 'APPLICATION TYPE & VARIANT'}
                            </Text>
                            <Text
                              style={[
                                styles.appTypeTitle,
                                { color: isDark ? colors.neutral[100] : colors.neutral[900] },
                              ]}
                            >
                              {applicationType}
                            </Text>
                          </View>
                          {applicationVariant.trim().length > 0 && (
                            <View
                              style={[
                                styles.variantBadge,
                                {
                                  backgroundColor: isDark
                                    ? 'rgba(59, 130, 246, 0.18)'
                                    : '#EFF6FF',
                                  borderColor: isDark ? '#3B82F6' : '#93C5FD',
                                },
                              ]}
                            >
                              <Text
                                style={[
                                  styles.variantBadgeText,
                                  { color: isDark ? '#93C5FD' : '#1D4ED8' },
                                ]}
                              >
                                {applicationVariant}
                              </Text>
                            </View>
                          )}
                        </View>
                      </View>

                      {/* Consolidated Billing & Payment Reference Card (SOA No., OP No., OR No.) */}
                      <View
                        style={[
                          styles.appTypeCard,
                          {
                            backgroundColor: isDark ? colors.neutral[900] : '#F8FAFC',
                            borderColor: isDark ? colors.neutral[700] : colors.neutral[200],
                            flexDirection: 'row',
                            flexWrap: 'wrap',
                            gap: 12,
                          },
                        ]}
                      >
                        <View style={{ flex: 1, minWidth: 110 }}>
                          <Text style={{ fontSize: 10, fontWeight: '700', color: isDark ? colors.neutral[400] : '#64748B' }}>
                            SOA NO.
                          </Text>
                          <Text style={{ fontSize: 12.5, fontWeight: '700', color: isDark ? colors.neutral[100] : '#0F172A', marginTop: 2 }}>
                            {effectiveSoaNumber}
                          </Text>
                        </View>
                        <View style={{ flex: 1, minWidth: 110 }}>
                          <Text style={{ fontSize: 10, fontWeight: '700', color: isDark ? colors.neutral[400] : '#64748B' }}>
                            OP NO.
                          </Text>
                          <Text style={{ fontSize: 12.5, fontWeight: '700', color: isDark ? colors.neutral[100] : '#0F172A', marginTop: 2 }}>
                            {effectiveOpNumber}
                          </Text>
                        </View>
                        <View style={{ flex: 1, minWidth: 110 }}>
                          <Text style={{ fontSize: 10, fontWeight: '700', color: isDark ? '#34D399' : '#059669' }}>
                            OR NO.
                          </Text>
                          <Text style={{ fontSize: 12.5, fontWeight: '700', color: isDark ? '#34D399' : '#059669', marginTop: 2 }}>
                            {effectiveOrNumber ? `#${effectiveOrNumber}` : 'Verified'}
                          </Text>
                        </View>
                      </View>

                      {/* Renewal Notice & Duration Selector (only for renewable documents with validity/expiry) */}
                      {isRenewal && issuanceProfile.showExpiryDate && (
                        <View
                          style={{
                            flexDirection: 'row',
                            flexWrap: 'wrap',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            backgroundColor: isDark ? 'rgba(217, 119, 6, 0.15)' : '#FFFBEB',
                            borderColor: isDark ? '#D97706' : '#FDE68A',
                            borderWidth: 1,
                            borderRadius: RADIUS.card,
                            padding: SPACING[12],
                            marginBottom: SPACING[16],
                            gap: SPACING[8],
                          }}
                        >
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
                            <Lucide name="refresh-cw" size={16} color="#D97706" />
                            <View style={{ flex: 1 }}>
                              <Text
                                style={{
                                  fontSize: 12,
                                  fontWeight: '700',
                                  color: isDark ? '#FBBF24' : '#92400E',
                                }}
                              >
                                License Renewal Active
                              </Text>
                              <Text
                                style={{
                                  fontSize: 11,
                                  color: isDark ? '#FCD34D' : '#B45309',
                                }}
                              >
                                Expiry calculated from original date: {previousExpiryDate ? new Date(previousExpiryDate).toLocaleDateString() : 'N/A'}
                              </Text>
                            </View>
                          </View>
                          <View style={{ flexDirection: 'row', gap: 6 }}>
                            <TouchableOpacity
                              onPress={() => {
                                setValidityYears(1);
                                const issueRef = issueDate && !Number.isNaN(new Date(issueDate).getTime())
                                  ? new Date(issueDate)
                                  : new Date();
                                const prev = previousExpiryDate && !Number.isNaN(new Date(previousExpiryDate).getTime())
                                  ? new Date(previousExpiryDate)
                                  : null;
                                const base = prev !== null && prev.getTime() >= issueRef.getTime() ? prev : issueRef;
                                const exp = new Date(base);
                                exp.setFullYear(base.getFullYear() + 1);
                                setExpiryDate(exp.toISOString().split('T')[0] ?? '');
                              }}
                              style={{
                                paddingVertical: 4,
                                paddingHorizontal: 10,
                                borderRadius: 6,
                                backgroundColor: validityYears === 1 ? '#D97706' : (isDark ? '#374151' : '#F3F4F6'),
                              }}
                            >
                              <Text
                                style={{
                                  fontSize: 11,
                                  fontWeight: '600',
                                  color: validityYears === 1 ? '#FFFFFF' : (isDark ? '#D1D5DB' : '#4B5563'),
                                }}
                              >
                                +1 Year
                              </Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                              onPress={() => {
                                setValidityYears(2);
                                const issueRef = issueDate && !Number.isNaN(new Date(issueDate).getTime())
                                  ? new Date(issueDate)
                                  : new Date();
                                const prev = previousExpiryDate && !Number.isNaN(new Date(previousExpiryDate).getTime())
                                  ? new Date(previousExpiryDate)
                                  : null;
                                const base = prev !== null && prev.getTime() >= issueRef.getTime() ? prev : issueRef;
                                const exp = new Date(base);
                                exp.setFullYear(base.getFullYear() + 2);
                                setExpiryDate(exp.toISOString().split('T')[0] ?? '');
                              }}
                              style={{
                                paddingVertical: 4,
                                paddingHorizontal: 10,
                                borderRadius: 6,
                                backgroundColor: validityYears === 2 ? '#D97706' : (isDark ? '#374151' : '#F3F4F6'),
                              }}
                            >
                              <Text
                                style={{
                                  fontSize: 11,
                                  fontWeight: '600',
                                  color: validityYears === 2 ? '#FFFFFF' : (isDark ? '#D1D5DB' : '#4B5563'),
                                }}
                              >
                                +2 Years
                              </Text>
                            </TouchableOpacity>
                          </View>
                        </View>
                      )}

                      {/* Locked Document Type (derived dynamically from application service) */}
                      <View style={styles.fieldGroup}>
                        <Text
                          style={[
                            styles.label,
                            { color: isDark ? colors.neutral[200] : COLORS.neutral[700] },
                          ]}
                        >
                          Document Type
                        </Text>
                        <View
                          style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            gap: 8,
                            paddingHorizontal: 12,
                            paddingVertical: 9,
                            borderRadius: RADIUS.sm,
                            borderWidth: 1,
                            backgroundColor: isDark ? 'rgba(37, 99, 235, 0.14)' : '#EFF6FF',
                            borderColor: isDark ? '#1D4ED8' : '#BFDBFE',
                          }}
                        >
                          <Lucide name="lock" size={13} color={isDark ? '#93C5FD' : '#1D4ED8'} />
                          <Text
                            style={{
                              fontFamily: TYPOGRAPHY.fonts.primary,
                              fontSize: 13,
                              fontWeight: '700',
                              color: isDark ? '#BFDBFE' : '#1E3A8A',
                            }}
                          >
                            {defaultCanonicalDocType}
                          </Text>
                        </View>
                      </View>

                      {/* Exam Schedule & Elements Summary (Admission Slip parity with Application Preview) */}
                      {issuanceProfile.isExamAdmission && (
                        <View
                          style={[
                            styles.appTypeCard,
                            {
                              backgroundColor: isDark ? colors.neutral[900] : '#F8FAFC',
                              borderColor: isDark ? colors.neutral[700] : colors.neutral[200],
                              gap: 6,
                            },
                          ]}
                        >
                          <Text style={{ fontSize: 11, fontWeight: '700', color: isDark ? colors.neutral[300] : '#334155' }}>
                            EXAMINATION SCHEDULE &amp; ELEMENTS
                          </Text>
                          {Boolean(app.scheduleVenue) && (
                            <Text style={{ fontSize: 12, color: isDark ? colors.neutral[200] : '#0F172A' }}>
                              Venue: <Text style={{ fontWeight: '600' }}>{app.scheduleVenue}</Text>
                            </Text>
                          )}
                          {(Boolean(app.scheduleStartDate) || Boolean(app.scheduleStartTime)) && (
                            <Text style={{ fontSize: 12, color: isDark ? colors.neutral[200] : '#0F172A' }}>
                              Schedule:{' '}
                              <Text style={{ fontWeight: '600' }}>
                                {[
                                  app.scheduleStartDate
                                    ? new Date(app.scheduleStartDate).toLocaleDateString('en-US', {
                                        month: 'long',
                                        day: 'numeric',
                                        year: 'numeric',
                                      })
                                    : '',
                                  app.scheduleStartTime || '',
                                ]
                                  .filter(Boolean)
                                  .join(' • ')}
                              </Text>
                            </Text>
                          )}
                          {Boolean(resolvedExamElements) && (
                            <Text style={{ fontSize: 12, color: isDark ? colors.neutral[200] : '#0F172A' }}>
                              Elements: <Text style={{ fontWeight: '600' }}>{resolvedExamElements}</Text>
                            </Text>
                          )}
                        </View>
                      )}

                      {/* Verified Equipment / Location Summary (Form Builder <-> Preview <-> Accountable Form parity) */}
                      {!issuanceProfile.isExamAdmission &&
                        (extractedTech.equipmentDetails.length > 0 || extractedTech.stationLocation.length > 0) && (
                          <View
                            style={[
                              styles.appTypeCard,
                              {
                                backgroundColor: isDark ? colors.neutral[900] : '#F8FAFC',
                                borderColor: isDark ? colors.neutral[700] : colors.neutral[200],
                                gap: 6,
                              },
                            ]}
                          >
                            <Text style={{ fontSize: 11, fontWeight: '700', color: isDark ? colors.neutral[300] : '#334155' }}>
                              VERIFIED FORM PARTICULARS
                            </Text>
                            {extractedTech.equipmentDetails.length > 0 && (
                              <Text style={{ fontSize: 12, color: isDark ? colors.neutral[200] : '#0F172A' }}>
                                Equipment: <Text style={{ fontWeight: '600' }}>{extractedTech.equipmentDetails}</Text>
                              </Text>
                            )}
                            {extractedTech.stationLocation.length > 0 && (
                              <Text style={{ fontSize: 12, color: isDark ? colors.neutral[200] : '#0F172A' }}>
                                Location: <Text style={{ fontWeight: '600' }}>{extractedTech.stationLocation}</Text>
                              </Text>
                            )}
                          </View>
                        )}

                      {/* Control Numbers: Dynamic per Document Type (Admission Slip hides License/Permit Number) */}
                      <View style={[styles.row, !isDesktop && styles.rowStacked]}>
                        <View style={[styles.fieldGroup, isDesktop && { flex: 1 }]}>
                          <Text
                            style={[
                              styles.label,
                              { color: isDark ? colors.neutral[200] : COLORS.neutral[700] },
                            ]}
                          >
                            {issuanceProfile.primaryNumberLabel} <Text style={styles.required}>*</Text>
                          </Text>
                          <TextInput
                            style={[
                              styles.input,
                              styles.monoInput,
                              {
                                backgroundColor: isDark ? colors.neutral[900] : COLORS.neutral[50],
                                borderColor: isDark ? colors.neutral[700] : COLORS.neutral[300],
                                color: isDark ? colors.neutral[100] : COLORS.neutral[900],
                              },
                            ]}
                            value={formNumber}
                            onChangeText={setFormNumber}
                            placeholder={issuanceProfile.primaryNumberPlaceholder}
                            placeholderTextColor={isDark ? colors.neutral[500] : COLORS.neutral[400]}
                            autoCapitalize="characters"
                          />
                        </View>

                        {issuanceProfile.showSecondaryNumber && (
                          <View style={[styles.fieldGroup, isDesktop && { flex: 1 }]}>
                            <Text
                              style={[
                                styles.label,
                                { color: isDark ? colors.neutral[200] : COLORS.neutral[700] },
                              ]}
                            >
                              {issuanceProfile.secondaryNumberLabel}
                            </Text>
                            <TextInput
                              style={[
                                styles.input,
                                styles.monoInput,
                                {
                                  backgroundColor: isDark ? colors.neutral[900] : COLORS.neutral[50],
                                  borderColor: isDark ? colors.neutral[700] : COLORS.neutral[300],
                                  color: isDark ? colors.neutral[100] : COLORS.neutral[900],
                                },
                              ]}
                              value={licenseNumber}
                              onChangeText={setLicenseNumber}
                              placeholder={issuanceProfile.secondaryNumberPlaceholder}
                              placeholderTextColor={isDark ? colors.neutral[500] : COLORS.neutral[400]}
                              autoCapitalize="characters"
                            />
                          </View>
                        )}
                      </View>

                      {/* Dynamic Radio / Operator Technical Fields (strictly per application profile) */}
                      {issuanceProfile.showCallSign && (
                        <View style={styles.fieldGroup}>
                          <Text
                            style={[
                              styles.label,
                              { color: isDark ? colors.neutral[200] : COLORS.neutral[700] },
                            ]}
                          >
                            Call Sign
                          </Text>
                          <TextInput
                            style={[
                              styles.input,
                              styles.monoInput,
                              {
                                backgroundColor: isDark ? colors.neutral[900] : COLORS.neutral[50],
                                borderColor: isDark ? colors.neutral[700] : COLORS.neutral[300],
                                color: isDark ? colors.neutral[100] : COLORS.neutral[900],
                              },
                            ]}
                            value={callSign}
                            onChangeText={setCallSign}
                            placeholder="e.g. DW7NTC / 4F1ABC"
                            placeholderTextColor={isDark ? colors.neutral[500] : COLORS.neutral[400]}
                            autoCapitalize="characters"
                          />
                        </View>
                      )}

                      {(issuanceProfile.showStationClass || issuanceProfile.showFrequencyBand) && (
                        <View style={[styles.row, !isDesktop && styles.rowStacked]}>
                          {issuanceProfile.showStationClass && (
                            <View style={[styles.fieldGroup, isDesktop && { flex: 1 }]}>
                              <Text
                                style={[
                                  styles.label,
                                  { color: isDark ? colors.neutral[200] : COLORS.neutral[700] },
                                ]}
                              >
                                {issuanceProfile.stationClassLabel}
                              </Text>
                              <TextInput
                                style={[
                                  styles.input,
                                  {
                                    backgroundColor: isDark ? colors.neutral[900] : COLORS.neutral[50],
                                    borderColor: isDark ? colors.neutral[700] : COLORS.neutral[300],
                                    color: isDark ? colors.neutral[100] : COLORS.neutral[900],
                                  },
                                ]}
                                value={stationClass}
                                onChangeText={setStationClass}
                                placeholder={issuanceProfile.stationClassPlaceholder}
                                placeholderTextColor={isDark ? colors.neutral[500] : COLORS.neutral[400]}
                              />
                            </View>
                          )}

                          {issuanceProfile.showFrequencyBand && (
                            <View style={[styles.fieldGroup, isDesktop && { flex: 1 }]}>
                              <Text
                                style={[
                                  styles.label,
                                  { color: isDark ? colors.neutral[200] : COLORS.neutral[700] },
                                ]}
                              >
                                Frequency / Band
                              </Text>
                              <TextInput
                                style={[
                                  styles.input,
                                  {
                                    backgroundColor: isDark ? colors.neutral[900] : COLORS.neutral[50],
                                    borderColor: isDark ? colors.neutral[700] : COLORS.neutral[300],
                                    color: isDark ? colors.neutral[100] : COLORS.neutral[900],
                                  },
                                ]}
                                value={frequencyBand}
                                onChangeText={setFrequencyBand}
                                placeholder="e.g. 144 - 146 MHz"
                                placeholderTextColor={isDark ? colors.neutral[500] : COLORS.neutral[400]}
                              />
                            </View>
                          )}
                        </View>
                      )}

                      {/* Dates: Issue Date & Validity Date (Validity Date hidden for Admission Slip / Lifetime / Exemption) */}
                      <View style={[styles.row, !isDesktop && styles.rowStacked]}>
                        <View style={[styles.fieldGroup, isDesktop && { flex: 1 }]}>
                          <DatePickerInput
                            label="Issue Date"
                            required
                            value={issueDate}
                            onChangeText={setIssueDate}
                            placeholder="YYYY-MM-DD"
                          />
                        </View>

                        {issuanceProfile.showExpiryDate && (
                          <View style={[styles.fieldGroup, isDesktop && { flex: 1 }]}>
                            <DatePickerInput
                              label="Validity Date"
                              value={expiryDate}
                              onChangeText={setExpiryDate}
                              placeholder="YYYY-MM-DD"
                            />
                          </View>
                        )}
                      </View>

                      {/* Printable Service Notes (Rich Text — same toolbar as SOA Notes) */}
                      <View style={styles.fieldGroup}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
                          <Text
                            style={[
                              styles.label,
                              { color: isDark ? colors.neutral[200] : COLORS.neutral[700], marginBottom: 0 },
                            ]}
                          >
                            Service Notes (Printed on Document)
                          </Text>
                          {isServiceNotesLocked ? (
                            <View
                              style={{
                                flexDirection: 'row',
                                alignItems: 'center',
                                gap: 4,
                                paddingHorizontal: 7,
                                paddingVertical: 2,
                                borderRadius: 999,
                                backgroundColor: isDark ? colors.neutral[700] : '#E2E8F0',
                              }}
                            >
                              <Lucide name="lock" size={10} color={isDark ? colors.neutral[300] : '#475569'} />
                              <Text style={{ fontSize: 10, fontWeight: '700', color: isDark ? colors.neutral[300] : '#475569' }}>
                                Locked
                              </Text>
                            </View>
                          ) : null}
                        </View>

                        {!isServiceNotesLocked && serviceNoteTemplates.length > 0 ? (
                          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 6 }}>
                            {serviceNoteTemplates.map((tpl) => {
                              const isSelected = serviceNoteId === tpl.id;
                              const chipLabel = (tpl.title ?? '').trim().length > 0
                                ? (tpl.title ?? '')
                                : (tpl.isDefault ? 'Default Note' : 'Template');
                              return (
                                <Pressable
                                  key={tpl.id}
                                  onPress={() => {
                                    setServiceNoteId(tpl.id);
                                    setServiceNotes(tpl.notes);
                                  }}
                                  style={{
                                    flexDirection: 'row',
                                    alignItems: 'center',
                                    gap: 4,
                                    paddingHorizontal: 8,
                                    paddingVertical: 4,
                                    borderRadius: RADIUS.xs,
                                    borderWidth: 1,
                                    borderColor: isSelected
                                      ? (isDark ? colors.brand[400] : colors.brand[600])
                                      : (isDark ? colors.neutral[600] : colors.neutral[300]),
                                    backgroundColor: isSelected
                                      ? (isDark ? colors.brand[900] : '#EFF6FF')
                                      : (isDark ? colors.neutral[900] : COLORS.neutral.white),
                                  }}
                                >
                                  <Lucide
                                    name={isSelected ? 'check-circle' : 'file-text'}
                                    size={11}
                                    color={isSelected ? (isDark ? colors.brand[300] : colors.brand[700]) : (isDark ? colors.neutral[400] : colors.neutral[500])}
                                  />
                                  <Text
                                    style={{
                                      fontSize: 11,
                                      fontWeight: isSelected ? '700' : '600',
                                      color: isSelected ? (isDark ? colors.brand[300] : colors.brand[700]) : (isDark ? colors.neutral[300] : colors.neutral[700]),
                                    }}
                                  >
                                    {chipLabel}
                                  </Text>
                                </Pressable>
                              );
                            })}
                          </View>
                        ) : null}

                        {isServiceNotesLocked ? (
                          <View
                            style={{
                              paddingHorizontal: 12,
                              paddingVertical: 10,
                              borderRadius: RADIUS.input,
                              borderWidth: 1,
                              borderColor: isDark ? colors.neutral[700] : COLORS.neutral[200],
                              backgroundColor: isDark ? colors.neutral[900] : COLORS.neutral[50],
                            }}
                          >
                            {serviceNotes.trim().length > 0 ? (
                              <RichSoaNoteText
                                value={serviceNotes}
                                style={{
                                  fontFamily: TYPOGRAPHY.fonts.primary,
                                  fontSize: 12.5,
                                  lineHeight: 19,
                                  color: isDark ? colors.neutral[200] : COLORS.neutral[800],
                                }}
                              />
                            ) : (
                              <Text style={{ fontSize: 12, fontStyle: 'italic', color: isDark ? colors.neutral[500] : COLORS.neutral[400] }}>
                                No service notes.
                              </Text>
                            )}
                          </View>
                        ) : (
                          <RichSoaNoteEditor
                            value={serviceNotes}
                            onChangeText={setServiceNotes}
                            placeholder="Printable service notes or conditions..."
                            minHeight={issuanceProfile.isExamAdmission ? 120 : 88}
                            disabled={isSubmitting}
                          />
                        )}
                      </View>

                      {/* Internal Officer Handoff / Endorsement Note (Not Printed) */}
                      {isFormEditable ? (
                        <View style={styles.fieldGroup}>
                          <Text
                            style={[
                              styles.label,
                              { color: isDark ? colors.neutral[200] : COLORS.neutral[700] },
                            ]}
                          >
                            Note for Next Officer (Optional)
                          </Text>
                          <TextInput
                            style={[
                              styles.input,
                              styles.textArea,
                              {
                                backgroundColor: isDark ? colors.neutral[900] : COLORS.neutral[50],
                                borderColor: isDark ? colors.neutral[700] : COLORS.neutral[300],
                                color: isDark ? colors.neutral[100] : COLORS.neutral[900],
                              },
                            ]}
                            value={handoffRemarks}
                            onChangeText={setHandoffRemarks}
                            placeholder="Internal note for next officer (not printed on document)..."
                            placeholderTextColor={isDark ? colors.neutral[500] : COLORS.neutral[400]}
                            multiline
                            numberOfLines={2}
                            editable={!isSubmitting}
                          />
                        </View>
                      ) : null}
                    </View>

                    {/* Chief / RD Review & Return Remarks Input */}
                    {(issuanceAction.mode === 'chief_review' || issuanceAction.mode === 'rd_review') && (
                      <View
                        style={{
                          marginTop: SPACING[12],
                          padding: SPACING[12],
                          borderRadius: RADIUS.input,
                          borderWidth: 1,
                          borderColor: showReturnBox
                            ? '#EF4444'
                            : (isDark ? colors.neutral[700] : '#CBD5E1'),
                          backgroundColor: isDark ? colors.neutral[900] : '#F8FAFC',
                          gap: 8,
                        }}
                      >
                        <Text
                          style={[
                            styles.label,
                            { color: isDark ? colors.neutral[200] : COLORS.neutral[700], marginBottom: 0 },
                          ]}
                        >
                          {showReturnBox ? 'Return Remarks (Required)' : 'Approval / Endorsement Remarks'}
                        </Text>
                        {showReturnBox && issuanceAction.mode === 'rd_review' && (
                          <View style={{ flexDirection: 'row', gap: 8 }}>
                            {RD_RETURN_TARGETS.map((tgt) => (
                              <Pressable
                                key={tgt}
                                onPress={() => setReturnTarget(tgt)}
                                style={{
                                  paddingHorizontal: 10,
                                  paddingVertical: 5,
                                  borderRadius: RADIUS.sm,
                                  borderWidth: 1,
                                  borderColor: returnTarget === tgt ? '#DC2626' : (isDark ? colors.neutral[600] : '#CBD5E1'),
                                  backgroundColor: returnTarget === tgt
                                    ? (isDark ? 'rgba(220, 38, 38, 0.2)' : '#FEF2F2')
                                    : 'transparent',
                                }}
                              >
                                <Text
                                  style={{
                                    fontSize: 12,
                                    fontWeight: '600',
                                    color: returnTarget === tgt ? '#DC2626' : (isDark ? colors.neutral[300] : '#475569'),
                                  }}
                                >
                                  Return to {tgt}
                                </Text>
                              </Pressable>
                            ))}
                          </View>
                        )}
                        <TextInput
                          style={[
                            styles.input,
                            styles.textArea,
                            {
                              backgroundColor: isDark ? colors.neutral[800] : COLORS.neutral.white,
                              borderColor: isDark ? colors.neutral[600] : COLORS.neutral[300],
                              color: isDark ? colors.neutral[100] : COLORS.neutral[900],
                            },
                          ]}
                          value={reviewRemarks}
                          onChangeText={setReviewRemarks}
                          placeholder={
                            showReturnBox
                              ? 'Specify what needs correction before re-endorsement...'
                              : 'Optional remarks for this endorsement or approval...'
                          }
                          placeholderTextColor={isDark ? colors.neutral[500] : COLORS.neutral[400]}
                          multiline
                          numberOfLines={2}
                        />
                      </View>
                    )}
                  </ScrollView>

                  {/* Actions Bar */}
                  <View style={[styles.actions, { flexWrap: 'wrap' }]}>
                    {issuanceAction.mode === 'direct' && (
                      <>
                        <Pressable
                          style={[
                            styles.cancelBtn,
                            { borderColor: isDark ? colors.neutral[600] : COLORS.neutral[300] },
                          ]}
                          onPress={onClose}
                          disabled={isSubmitting}
                        >
                          <Text
                            style={[
                              styles.cancelText,
                              { color: isDark ? colors.neutral[300] : COLORS.neutral[700] },
                            ]}
                          >
                            Cancel
                          </Text>
                        </Pressable>

                        <Pressable
                          style={[
                            styles.confirmBtn,
                            !canSubmit && styles.confirmBtnDisabled,
                            {
                              backgroundColor: canSubmit
                                ? (isDark ? '#166534' : '#15803D')
                                : (isDark ? colors.neutral[700] : COLORS.neutral[300]),
                            },
                          ]}
                          onPress={() => void handleConfirm(false)}
                          disabled={!canSubmit}
                        >
                          {isSubmitting ? (
                            <ActivityIndicator size="small" color={COLORS.neutral.white} />
                          ) : (
                            <>
                              <Lucide name="check-circle" size={16} color={COLORS.neutral.white} />
                              <Text style={styles.confirmText}>Sign &amp; Issue</Text>
                            </>
                          )}
                        </Pressable>

                        <Pressable
                          style={[
                            styles.confirmBtn,
                            !canSubmit && styles.confirmBtnDisabled,
                            {
                              backgroundColor: canSubmit
                                ? (isDark ? '#1E40AF' : '#1D4ED8')
                                : (isDark ? colors.neutral[700] : COLORS.neutral[300]),
                            },
                          ]}
                          onPress={() => void handleConfirm(true)}
                          disabled={!canSubmit}
                        >
                          {isSubmitting ? (
                            <ActivityIndicator size="small" color={COLORS.neutral.white} />
                          ) : (
                            <>
                              <Lucide name="printer" size={16} color={COLORS.neutral.white} />
                              <Text style={styles.confirmText}>Issue &amp; Print</Text>
                            </>
                          )}
                        </Pressable>
                      </>
                    )}

                    {issuanceAction.mode === 'prepare' && (
                      <>
                        <Pressable
                          style={[
                            styles.cancelBtn,
                            { borderColor: isDark ? colors.neutral[600] : COLORS.neutral[300] },
                          ]}
                          onPress={onClose}
                          disabled={isSubmitting}
                        >
                          <Text
                            style={[
                              styles.cancelText,
                              { color: isDark ? colors.neutral[300] : COLORS.neutral[700] },
                            ]}
                          >
                            Cancel
                          </Text>
                        </Pressable>

                        <Pressable
                          style={[
                            styles.confirmBtn,
                            !canSubmit && styles.confirmBtnDisabled,
                            {
                              backgroundColor: canSubmit
                                ? (isDark ? '#0369A1' : '#0284C7')
                                : (isDark ? colors.neutral[700] : COLORS.neutral[300]),
                            },
                          ]}
                          onPress={() => void handleSaveDraft(false)}
                          disabled={!canSubmit}
                        >
                          {isSubmitting ? (
                            <ActivityIndicator size="small" color={COLORS.neutral.white} />
                          ) : (
                            <>
                              <Lucide name="save" size={15} color={COLORS.neutral.white} />
                              <Text style={styles.confirmText}>Save Draft</Text>
                            </>
                          )}
                        </Pressable>

                        <Pressable
                          style={[
                            styles.confirmBtn,
                            !canSubmit && styles.confirmBtnDisabled,
                            {
                              backgroundColor: canSubmit
                                ? (isDark ? '#6D28D9' : '#7C3AED')
                                : (isDark ? colors.neutral[700] : COLORS.neutral[300]),
                            },
                          ]}
                          onPress={() => void handleSaveDraft(true)}
                          disabled={!canSubmit}
                        >
                          {isSubmitting ? (
                            <ActivityIndicator size="small" color={COLORS.neutral.white} />
                          ) : (
                            <>
                              <Lucide name="send" size={15} color={COLORS.neutral.white} />
                              <Text style={styles.confirmText}>Endorse to Chief</Text>
                            </>
                          )}
                        </Pressable>
                      </>
                    )}

                    {issuanceAction.mode === 'chief_review' && (
                      <>
                        <Pressable
                          style={[
                            styles.cancelBtn,
                            {
                              borderColor: showReturnBox ? '#DC2626' : (isDark ? '#EF4444' : '#FCA5A5'),
                              backgroundColor: showReturnBox ? '#DC2626' : 'transparent',
                            },
                          ]}
                          onPress={() => {
                            if (!showReturnBox) {
                              setShowReturnBox(true);
                            } else {
                              void handleTransitionApproval('ReturnForRevision', 'Evaluator');
                            }
                          }}
                          disabled={isSubmitting}
                        >
                          <Text
                            style={[
                              styles.cancelText,
                              { color: showReturnBox ? COLORS.neutral.white : '#DC2626' },
                            ]}
                          >
                            {showReturnBox ? 'Confirm Return' : 'Return'}
                          </Text>
                        </Pressable>

                        <Pressable
                          style={[
                            styles.confirmBtn,
                            { backgroundColor: isDark ? '#B45309' : '#D97706' },
                          ]}
                          onPress={() => void handleTransitionApproval('EndorseToRd')}
                          disabled={isSubmitting}
                        >
                          {isSubmitting ? (
                            <ActivityIndicator size="small" color={COLORS.neutral.white} />
                          ) : (
                            <>
                              <Lucide name="send" size={15} color={COLORS.neutral.white} />
                              <Text style={styles.confirmText}>Endorse to RD</Text>
                            </>
                          )}
                        </Pressable>
                      </>
                    )}

                    {issuanceAction.mode === 'rd_review' && (
                      <>
                        <Pressable
                          style={[
                            styles.cancelBtn,
                            {
                              borderColor: showReturnBox ? '#DC2626' : (isDark ? '#EF4444' : '#FCA5A5'),
                              backgroundColor: showReturnBox ? '#DC2626' : 'transparent',
                            },
                          ]}
                          onPress={() => {
                            if (!showReturnBox) {
                              setShowReturnBox(true);
                            } else {
                              void handleTransitionApproval('ReturnForRevision', returnTarget);
                            }
                          }}
                          disabled={isSubmitting}
                        >
                          <Text
                            style={[
                              styles.cancelText,
                              { color: showReturnBox ? COLORS.neutral.white : '#DC2626' },
                            ]}
                          >
                            {showReturnBox ? 'Confirm Return' : 'Return'}
                          </Text>
                        </Pressable>

                        <Pressable
                          style={[
                            styles.confirmBtn,
                            { backgroundColor: isDark ? '#166534' : '#15803D' },
                          ]}
                          onPress={() => void handleTransitionApproval('ApproveForRelease')}
                          disabled={isSubmitting}
                        >
                          {isSubmitting ? (
                            <ActivityIndicator size="small" color={COLORS.neutral.white} />
                          ) : (
                            <>
                              <Lucide name="check-circle" size={15} color={COLORS.neutral.white} />
                              <Text style={styles.confirmText}>Approve for Issuance</Text>
                            </>
                          )}
                        </Pressable>

                        {!returnToEvaluatorAfterRdApproval && (
                          <Pressable
                            style={[
                              styles.confirmBtn,
                              { backgroundColor: isDark ? '#1E40AF' : '#1D4ED8' },
                            ]}
                            onPress={() => void handleConfirm(true)}
                            disabled={isSubmitting || !canSubmit}
                          >
                            {isSubmitting ? (
                              <ActivityIndicator size="small" color={COLORS.neutral.white} />
                            ) : (
                              <>
                                <Lucide name="printer" size={15} color={COLORS.neutral.white} />
                                <Text style={styles.confirmText}>Approve &amp; Release</Text>
                              </>
                            )}
                          </Pressable>
                        )}
                      </>
                    )}

                    {issuanceAction.mode === 'final_release' && (
                      <>
                        <Pressable
                          style={[
                            styles.cancelBtn,
                            { borderColor: isDark ? colors.neutral[600] : COLORS.neutral[300] },
                          ]}
                          onPress={() => setShowPrintModal(true)}
                          disabled={isSubmitting}
                        >
                          <Text
                            style={[
                              styles.cancelText,
                              { color: isDark ? colors.neutral[200] : COLORS.neutral[800] },
                            ]}
                          >
                            Print Form
                          </Text>
                        </Pressable>

                        <Pressable
                          style={[
                            styles.confirmBtn,
                            !canSubmit && styles.confirmBtnDisabled,
                            {
                              backgroundColor: canSubmit
                                ? (isDark ? '#166534' : '#15803D')
                                : (isDark ? colors.neutral[700] : COLORS.neutral[300]),
                            },
                          ]}
                          onPress={() => void handleConfirm(false)}
                          disabled={!canSubmit}
                        >
                          {isSubmitting ? (
                            <ActivityIndicator size="small" color={COLORS.neutral.white} />
                          ) : (
                            <>
                              <Lucide name="check-circle" size={15} color={COLORS.neutral.white} />
                              <Text style={styles.confirmText}>Release to Client</Text>
                            </>
                          )}
                        </Pressable>

                        <Pressable
                          style={[
                            styles.confirmBtn,
                            !canSubmit && styles.confirmBtnDisabled,
                            {
                              backgroundColor: canSubmit
                                ? (isDark ? '#1E40AF' : '#1D4ED8')
                                : (isDark ? colors.neutral[700] : COLORS.neutral[300]),
                            },
                          ]}
                          onPress={() => void handleConfirm(true)}
                          disabled={!canSubmit}
                        >
                          {isSubmitting ? (
                            <ActivityIndicator size="small" color={COLORS.neutral.white} />
                          ) : (
                            <>
                              <Lucide name="printer" size={15} color={COLORS.neutral.white} />
                              <Text style={styles.confirmText}>Release &amp; Print</Text>
                            </>
                          )}
                        </Pressable>
                      </>
                    )}

                    {issuanceAction.mode === 'view_only' && (
                      <Pressable
                        style={[
                          styles.cancelBtn,
                          { borderColor: isDark ? colors.neutral[600] : COLORS.neutral[300] },
                        ]}
                        onPress={onClose}
                      >
                        <Text
                          style={[
                            styles.cancelText,
                            { color: isDark ? colors.neutral[300] : COLORS.neutral[700] },
                          ]}
                        >
                          Close
                        </Text>
                      </Pressable>
                    )}
                  </View>
                </View>
              )}

              {/* Live Preview Column */}
              {(isDesktop || mobileTab === 'preview') && (
                <View
                  style={[
                    styles.previewColumn,
                    {
                      backgroundColor: isDark ? colors.neutral[900] : colors.neutral[50],
                      borderColor: isDark ? colors.neutral[700] : colors.neutral[200],
                    },
                    isDesktop && { flex: 1.15, minWidth: 0 },
                  ]}
                >
                  {/* Preview Toolbar */}
                  <View
                    style={[
                      styles.previewToolbar,
                      { borderBottomColor: isDark ? colors.neutral[800] : colors.neutral[200] },
                    ]}
                  >
                    <View style={styles.previewToolbarLeft}>
                      <View
                        style={[
                          styles.templatePill,
                          {
                            backgroundColor: isDark
                              ? 'rgba(217, 119, 6, 0.15)'
                              : '#FEF3C7',
                            borderColor: isDark ? '#B45309' : '#F59E0B',
                          },
                        ]}
                      >
                        <Lucide name="file-text" size={12} color={isDark ? '#FBBF24' : '#D97706'} />
                        <Text
                          style={[
                            styles.templatePillText,
                            { color: isDark ? '#FBBF24' : '#B45309' },
                          ]}
                          numberOfLines={1}
                        >
                          {activeTemplate.code} • {activeTemplate.title}
                        </Text>
                      </View>
                    </View>

                    {/* Preview Type Segmented Buttons */}
                    <View style={styles.previewFormatSwitcher}>
                      <TouchableOpacity
                        onPress={() => setPreviewFormat('accountable')}
                        style={[
                          styles.formatBtn,
                          previewFormat === 'accountable' && styles.formatBtnActive,
                          {
                            backgroundColor:
                              previewFormat === 'accountable'
                                ? colors.brand[600]
                                : isDark
                                  ? colors.neutral[800]
                                  : colors.neutral[200],
                          },
                        ]}
                        activeOpacity={0.7}
                      >
                        <Lucide
                          name="layers"
                          size={12}
                          color={
                            previewFormat === 'accountable'
                              ? COLORS.neutral.white
                              : isDark
                                ? colors.neutral[400]
                                : colors.neutral[600]
                          }
                        />
                        <Text
                          style={[
                            styles.formatBtnText,
                            {
                              color:
                                previewFormat === 'accountable'
                                  ? COLORS.neutral.white
                                  : isDark
                                    ? colors.neutral[300]
                                    : colors.neutral[700],
                            },
                          ]}
                        >
                          Accountable Form
                        </Text>
                      </TouchableOpacity>

                      <TouchableOpacity
                        onPress={() => setPreviewFormat('pdf')}
                        style={[
                          styles.formatBtn,
                          previewFormat === 'pdf' && styles.formatBtnActive,
                          {
                            backgroundColor:
                              previewFormat === 'pdf'
                                ? colors.brand[600]
                                : isDark
                                  ? colors.neutral[800]
                                  : colors.neutral[200],
                          },
                        ]}
                        activeOpacity={0.7}
                      >
                        <Lucide
                          name="file"
                          size={12}
                          color={
                            previewFormat === 'pdf'
                              ? COLORS.neutral.white
                              : isDark
                                ? colors.neutral[400]
                                : colors.neutral[600]
                          }
                        />
                        <Text
                          style={[
                            styles.formatBtnText,
                            {
                              color:
                                previewFormat === 'pdf'
                                  ? COLORS.neutral.white
                                  : isDark
                                    ? colors.neutral[300]
                                    : colors.neutral[700],
                            },
                          ]}
                        >
                          Document PDF
                        </Text>
                      </TouchableOpacity>

                      <TouchableOpacity
                        onPress={() => setShowPrintModal(true)}
                        style={[
                          styles.formatBtn,
                          styles.traySetupBtn,
                          {
                            backgroundColor: isDark
                              ? colors.neutral[800]
                              : colors.neutral[200],
                          },
                        ]}
                        activeOpacity={0.7}
                      >
                        <Lucide
                          name="sliders"
                          size={12}
                          color={isDark ? colors.neutral[300] : colors.neutral[700]}
                        />
                        <Text
                          style={[
                            styles.formatBtnText,
                            { color: isDark ? colors.neutral[300] : colors.neutral[700] },
                          ]}
                        >
                          Calibration
                        </Text>
                      </TouchableOpacity>
                    </View>
                  </View>

                  {/* Preview Render Area */}
                  <View style={styles.previewFrameArea}>
                    {previewFormat === 'accountable' ? (
                      Platform.OS === 'web' ? (
                        React.createElement('iframe', {
                          srcDoc: accountableOverlayHtml,
                          style: {
                            width: '100%',
                            height: '100%',
                            minHeight: isDesktop ? '480px' : '400px',
                            border: 'none',
                            borderRadius: '6px',
                            backgroundColor: '#FFFFFF',
                          },
                          title: 'Accountable Form Live Overlay Preview',
                        })
                      ) : (
                        <View style={styles.previewFallback}>
                          <Text style={styles.previewFallbackText}>
                            Accountable form overlay preview is available on web.
                          </Text>
                        </View>
                      )
                    ) : isLoadingPdf ? (
                      <View
                        style={[
                          styles.previewLoadingCard,
                          {
                            backgroundColor: isDark ? colors.neutral[900] : '#FFFFFF',
                            borderColor: isDark ? colors.neutral[800] : colors.neutral[200],
                          },
                        ]}
                      >
                        <View style={styles.loadingInnerContent}>
                          <EdgeCircleSpinner />
                          <Text
                            style={[
                              styles.loadingTitle,
                              { color: isDark ? colors.neutral[100] : colors.neutral[900] },
                            ]}
                          >
                            Loading {activeTemplate.title}...
                          </Text>
                        </View>
                      </View>
                    ) : pdfError !== null ? (
                      <View
                        style={[
                          styles.previewFallback,
                          {
                            padding: SPACING[20],
                            gap: 10,
                            alignItems: 'center',
                            justifyContent: 'center',
                          },
                        ]}
                      >
                        <Lucide name="alert-triangle" size={28} color="#EF4444" />
                        <Text
                          style={{
                            fontFamily: TYPOGRAPHY.fonts.primary,
                            fontSize: 14,
                            fontWeight: '700',
                            color: isDark ? colors.neutral[100] : COLORS.neutral[900],
                            textAlign: 'center',
                          }}
                        >
                          Unable to Load Document Preview
                        </Text>
                        <Text
                          style={{
                            fontFamily: TYPOGRAPHY.fonts.primary,
                            fontSize: 12.5,
                            color: isDark ? colors.neutral[400] : COLORS.neutral[600],
                            textAlign: 'center',
                            maxWidth: 360,
                          }}
                        >
                          {pdfError}
                        </Text>
                        <View style={{ flexDirection: 'row', gap: 8, marginTop: 4 }}>
                          <TouchableOpacity
                            onPress={() => setReloadKey((k) => k + 1)}
                            activeOpacity={0.8}
                            style={{
                              flexDirection: 'row',
                              alignItems: 'center',
                              gap: 6,
                              paddingHorizontal: 12,
                              paddingVertical: 8,
                              borderRadius: RADIUS.sm,
                              backgroundColor: colors.brand[600],
                            }}
                          >
                            <Lucide name="refresh-cw" size={13} color={COLORS.neutral.white} />
                            <Text style={{ color: COLORS.neutral.white, fontSize: 12, fontWeight: '600' }}>
                              Retry
                            </Text>
                          </TouchableOpacity>
                          <TouchableOpacity
                            onPress={() => setPreviewFormat('accountable')}
                            activeOpacity={0.8}
                            style={{
                              flexDirection: 'row',
                              alignItems: 'center',
                              gap: 6,
                              paddingHorizontal: 12,
                              paddingVertical: 8,
                              borderRadius: RADIUS.sm,
                              borderWidth: 1,
                              borderColor: isDark ? colors.neutral[600] : COLORS.neutral[300],
                            }}
                          >
                            <Lucide name="layers" size={13} color={isDark ? colors.neutral[200] : COLORS.neutral[700]} />
                            <Text style={{ color: isDark ? colors.neutral[200] : COLORS.neutral[700], fontSize: 12, fontWeight: '600' }}>
                              Accountable Form
                            </Text>
                          </TouchableOpacity>
                        </View>
                      </View>
                    ) : pdfBlobUrl && Platform.OS === 'web' ? (
                      React.createElement('iframe', {
                        src: `${pdfBlobUrl}#toolbar=0&navpanes=0`,
                        style: {
                          width: '100%',
                          height: '100%',
                          minHeight: isDesktop ? '480px' : '400px',
                          border: 'none',
                          borderRadius: '6px',
                          backgroundColor: isDark ? '#1e293b' : '#525659',
                        },
                        title: 'Official Statutory Document PDF',
                      })
                    ) : Platform.OS === 'web' ? (
                      React.createElement('iframe', {
                        srcDoc: statutoryHtml,
                        style: {
                          width: '100%',
                          height: '100%',
                          minHeight: isDesktop ? '480px' : '400px',
                          border: 'none',
                          borderRadius: '6px',
                          backgroundColor: '#FFFFFF',
                        },
                        title: 'Statutory Document Preview',
                      })
                    ) : (
                      <View style={styles.previewFallback}>
                        <Text style={styles.previewFallbackText}>
                          Statutory document preview is available on web.
                        </Text>
                      </View>
                    )}
                  </View>
                </View>
              )}
            </View>
          )}
        </View>
      </View>

      {/* Interactive Full Print & Physical Tray Calibration Modal */}
      {showPrintModal && (
        <IssuedDocumentPrintModal
          visible={showPrintModal}
          app={app}
          initialOptions={printModalInitialOptions}
          onClose={() => {
            setShowPrintModal(false);
          }}
        />
      )}
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.65)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: SPACING[16],
  },
  container: {
    borderRadius: RADIUS.dialog,
    padding: SPACING[20],
    width: '100%',
    maxHeight: '94%',
    ...SHADOWS.modal,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginBottom: SPACING[12],
  },
  headerTitleRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: SPACING[12],
    flex: 1,
    minWidth: 0,
  },
  closeButton: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: SPACING[12],
  },
  iconWrapper: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  headerText: {
    flex: 1,
    minWidth: 0,
  },
  title: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 18,
    fontWeight: TYPOGRAPHY.weights.bold,
    marginBottom: 3,
  },
  subtitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    lineHeight: 18,
  },
  highlightName: {
    fontWeight: TYPOGRAPHY.weights.semibold,
  },
  alternateBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: SPACING[8],
    padding: SPACING[10],
    borderRadius: RADIUS.input,
    borderWidth: 1,
    marginBottom: SPACING[12],
  },
  alternateBannerText: {
    flex: 1,
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    lineHeight: 16,
  },
  mobileTabsWrap: {
    flexDirection: 'row',
    borderRadius: RADIUS.sm,
    padding: 4,
    gap: 4,
    marginBottom: SPACING[12],
  },
  mobileTabBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 7,
    borderRadius: RADIUS.sm,
    gap: 6,
  },
  mobileTabBtnText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12.5,
  },
  mainLayout: {
    flexDirection: 'column',
    gap: SPACING[16],
    flexShrink: 1,
    minHeight: 0,
  },
  desktopLayout: {
    flexDirection: 'row',
    alignItems: 'stretch',
  },
  bulkSidebar: {
    borderRadius: RADIUS.card,
    borderWidth: 1,
    padding: SPACING[12],
    flexDirection: 'column',
  },
  bulkSidebarHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: SPACING[10],
  },
  bulkSidebarTitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    fontWeight: '700',
  },
  bulkCountBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
    borderWidth: 1,
  },
  bulkApplicantCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 9,
    paddingHorizontal: 10,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
    marginBottom: 6,
  },
  bulkApplicantIndex: {
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  formColumn: {
    flexDirection: 'column',
  },
  scrollArea: {
    maxHeight: 460,
    marginBottom: SPACING[12],
  },
  fields: {
    gap: SPACING[12],
  },
  appTypeCard: {
    borderRadius: RADIUS.sm,
    borderWidth: 1,
    paddingHorizontal: SPACING[12],
    paddingVertical: SPACING[10],
  },
  appTypeHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: SPACING[10],
  },
  appTypeIconWrap: {
    width: 32,
    height: 32,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  appTypeLabel: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.5,
    marginBottom: 2,
  },
  appTypeTitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 14,
    fontWeight: TYPOGRAPHY.weights.bold,
  },
  variantBadge: {
    paddingHorizontal: SPACING[8],
    paddingVertical: 3,
    borderRadius: RADIUS.circle,
    borderWidth: 1,
  },
  variantBadgeText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    fontWeight: '600',
  },
  receiptBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[8],
    paddingHorizontal: SPACING[10],
    paddingVertical: SPACING[6],
    borderRadius: RADIUS.sm,
    borderWidth: 1,
    alignSelf: 'flex-start',
  },
  receiptBadgeText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11.5,
  },
  row: {
    flexDirection: 'row',
    gap: SPACING[12],
  },
  rowStacked: {
    flexDirection: 'column',
  },
  fieldGroup: {
    gap: SPACING[4],
  },
  label: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    fontWeight: TYPOGRAPHY.weights.semibold,
  },
  required: {
    color: COLORS.semantic.error,
  },
  input: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    borderWidth: 1,
    borderRadius: RADIUS.input,
    paddingHorizontal: SPACING[12],
    paddingVertical: SPACING[8],
  },
  monoInput: {
    fontFamily: Platform.select({ ios: 'Menlo', default: 'monospace' }),
    fontWeight: '600',
  },
  textArea: {
    minHeight: 50,
    textAlignVertical: 'top',
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING[10],
    marginTop: SPACING[4],
  },
  cancelBtn: {
    flex: 1,
    minWidth: 96,
    paddingHorizontal: SPACING[12],
    paddingVertical: SPACING[10],
    borderRadius: RADIUS.button,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13.5,
    fontWeight: TYPOGRAPHY.weights.semibold,
  },
  confirmBtn: {
    flex: 1.8,
    minWidth: 130,
    paddingHorizontal: SPACING[12],
    paddingVertical: SPACING[10],
    borderRadius: RADIUS.button,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING[6],
  },
  confirmBtnDisabled: {
    opacity: 0.5,
  },
  confirmText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13.5,
    fontWeight: TYPOGRAPHY.weights.semibold,
    color: COLORS.neutral.white,
  },
  previewColumn: {
    borderRadius: RADIUS.card,
    borderWidth: 1,
    padding: SPACING[12],
    flexDirection: 'column',
    minWidth: 0,
    overflow: 'hidden',
  },
  previewToolbar: {
    flexDirection: 'column',
    alignItems: 'stretch',
    paddingBottom: SPACING[10],
    borderBottomWidth: 1,
    marginBottom: SPACING[10],
    gap: SPACING[8],
  },
  previewToolbarLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[8],
    minWidth: 0,
    maxWidth: '100%',
    overflow: 'hidden',
  },
  templatePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: SPACING[8],
    paddingVertical: 4,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
    maxWidth: '100%',
    alignSelf: 'flex-start',
    overflow: 'hidden',
  },
  templatePillText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    fontWeight: '700',
    flexShrink: 1,
  },
  previewFormatSwitcher: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
  },
  formatBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: SPACING[10],
    paddingVertical: 5,
    borderRadius: RADIUS.sm,
  },
  formatBtnActive: {},
  traySetupBtn: {
    borderWidth: 1,
    borderColor: 'transparent',
  },
  formatBtnText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11.5,
    fontWeight: '600',
  },
  previewFrameArea: {
    flex: 1,
    minHeight: 460,
    borderRadius: RADIUS.sm,
    overflow: 'hidden',
  },
  previewFallback: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: SPACING[24],
  },
  previewFallbackText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    color: COLORS.neutral[500],
    textAlign: 'center',
  },
  previewLoadingCard: {
    flex: 1,
    minHeight: 420,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: RADIUS.card,
    borderWidth: 1,
    padding: SPACING[24],
  },
  loadingCard: {
    minHeight: 300,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: RADIUS.card,
    borderWidth: 1,
    padding: SPACING[24],
    marginVertical: SPACING[8],
  },
  loadingInnerContent: {
    width: '100%',
    maxWidth: 420,
    alignItems: 'center',
    gap: SPACING[16],
  },
  loadingTitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 15,
    fontWeight: '700',
    textAlign: 'center',
  },
});
