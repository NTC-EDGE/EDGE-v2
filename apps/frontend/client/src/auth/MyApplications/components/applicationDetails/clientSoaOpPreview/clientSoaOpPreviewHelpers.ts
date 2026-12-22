import { Platform, Linking } from 'react-native';
import { applicationService, buildAuthenticatedPrintUrl, extractOrNumbers, ReportLogoConfig } from '@edge/api';
import { toast } from '@edge/ui';
import { Application, isApplicationPaymentSubmitted } from '../../../data/applicationsData';
import {
  generateSoaPrintableHtml,
  generateOpPrintableHtml,
  generateOrPrintableHtml,
  openPrintableDocumentWindow,
  formatAddress,
  numberToWords,
  getEffectiveApplicantName,
  getEffectiveLineItems,
  getEffectiveTotalAmount,
} from '../../../utils/clientSoaReportGenerator';
import { detectCanonicalForm } from '../../../../../shared/formPreview';
import { triggerBrowserBlobDownload } from '../../../helpers/applicationDocumentActions';
import { extractApplicantFullName } from '../applicationDetailsHelpers';
import {
  BulkApplicantOption,
  ClientReportTab,
  OrTemplateOrientation,
} from './clientSoaOpPreviewTypes';
import {
  isAccountantApprovedForBilling,
  isApplicationUnderAccountantReview,
} from './billingVisibilityGuard';

export { isAccountantApprovedForBilling, isApplicationUnderAccountantReview };

export function isBillingReportTab(tab: ClientReportTab): boolean {
  return tab === 'soa' || tab === 'op' || tab === 'or';
}

export function getPreviewApplicationMetadata(app: Application) {
  const refNum = app.referenceNumber || (app.id ? app.id.slice(0, 8).toUpperCase() : 'NTC-REF');
  const soaNum = app.soaNumber || `SOA-${refNum}`;
  const opNum = app.opNumber || `OP-${refNum}`;
  const orNum = app.officialReceiptNumber || app.op?.officialReceiptNumber || null;
  const isPaid = Boolean(orNum && orNum.trim().length > 0);
  const orList = extractOrNumbers(orNum);

  const isAssessmentOnly = Boolean(app.isAssessmentOnly || app.intent === 'AssessmentOnly');
  const rawStatusUpper = (typeof app.rawStatus === 'string' ? app.rawStatus : '').toUpperCase();
  const statusUpper = (typeof app.status === 'string' ? app.status : '').toUpperCase();
  const soaStatusUpper = (app.soa && typeof app.soa.status === 'string' ? app.soa.status : '').toUpperCase();

  const isAssessmentApproved =
    isAssessmentOnly &&
    (rawStatusUpper === 'COMPLETED' ||
      rawStatusUpper === 'APPROVED' ||
      statusUpper === 'APPROVED' ||
      statusUpper === 'COMPLETED' ||
      soaStatusUpper === 'APPROVED' ||
      Boolean(app.assessedAt));

  const isPaymentSubmitted = isApplicationPaymentSubmitted(app);

  const hasOpRecord = Boolean(
    (typeof app.opNumber === 'string' && app.opNumber.trim().length > 0) ||
      (app.op && typeof app.op.opNumber === 'string' && app.op.opNumber.trim().length > 0)
  );

  const isUnderAccountantReview = isApplicationUnderAccountantReview(app);
  const isAccountantApproved = isAccountantApprovedForBilling(app);

  const lineItems = getEffectiveLineItems(app);
  const totalAmount = getEffectiveTotalAmount(app);

  const hasBackendSoaRecord = Boolean(
    (typeof app.soaNumber === 'string' && app.soaNumber.trim().length > 0) ||
      (app.soa && typeof app.soa.soaNumber === 'string' && app.soa.soaNumber.trim().length > 0) ||
      hasOpRecord ||
      isPaid ||
      lineItems.length > 0 ||
      totalAmount > 0
  );

  const hasBillingSection = isAccountantApproved && hasBackendSoaRecord;

  const hasForm = typeof app.id === 'string' && app.id.trim().length > 0;
  const hasSoa = hasBillingSection;
  const hasOp = hasBillingSection && !isAssessmentOnly && !isUnderAccountantReview && (hasOpRecord || isPaid);

  const isCompletedOrApproved =
    !isAssessmentOnly &&
    (rawStatusUpper === 'COMPLETED' ||
      rawStatusUpper === 'APPROVED' ||
      statusUpper === 'APPROVED' ||
      statusUpper === 'COMPLETED');

  const issuedDocs = Array.isArray(app.issuedDocumentDetails) ? app.issuedDocumentDetails : [];
  const hasReleasedIssuedDoc = issuedDocs.some(
    (doc) => doc.approvalStage === undefined || doc.approvalStage === 'Released'
  );
  const isForIssuancePending =
    rawStatusUpper === 'FORISSUANCE' ||
    rawStatusUpper === 'FOR_ISSUANCE' ||
    statusUpper === 'FOR_APPROVAL';
  const hasIssuedDoc =
    hasForm &&
    !isAssessmentOnly &&
    !isForIssuancePending &&
    (isCompletedOrApproved || hasReleasedIssuedDoc);

  const canPay =
    hasBillingSection &&
    !isPaid &&
    !isAssessmentOnly &&
    !isUnderAccountantReview &&
    !isPaymentSubmitted &&
    hasOp;

  const isExamService =
    (app.serviceCategory || '').toLowerCase().includes('exam') ||
    (app.serviceName || '').toLowerCase().includes('exam') ||
    (app.serviceName || '').toLowerCase().includes('admission') ||
    (app.serviceName || '').toLowerCase().includes('operator examination');

  const canonicalForm = detectCanonicalForm(
    {
      id: app.serviceId,
      title: app.serviceName,
      category: app.serviceCategory,
    },
    app.serviceVariantName || app.variant || app.element || undefined
  );

  const canonicalFormNumber = canonicalForm ? canonicalForm.formNumber : 'Official Form';
  const canonicalFormCode = canonicalForm ? canonicalForm.code : 'NTC_Application_Form';
  const canonicalFormTitle = canonicalForm
    ? canonicalForm.title
    : app.serviceName || 'Official Application Form';

  const firstIssuedDoc = issuedDocs.length > 0 ? issuedDocs[0] : undefined;
  const issuedDocLabel = isExamService ? 'Admission Slip' : 'Issued Permit / License';
  const issuedDocBadge =
    (firstIssuedDoc && typeof firstIssuedDoc.licenseNumber === 'string' && firstIssuedDoc.licenseNumber.trim().length > 0
      ? firstIssuedDoc.licenseNumber.trim()
      : firstIssuedDoc && typeof firstIssuedDoc.formNumber === 'string' && firstIssuedDoc.formNumber.trim().length > 0
        ? firstIssuedDoc.formNumber.trim()
        : 'ISSUED');

  const rawApplicants = app.applicants || app.Applicants || [];
  const primaryApplicantId =
    rawApplicants.length > 0 && typeof rawApplicants[0].id === 'string' && rawApplicants[0].id.trim().length > 0
      ? rawApplicants[0].id.trim()
      : null;

  const isBulk = (app.mode || '').toString().toUpperCase() === 'BULK';
  const bulkApplicants: BulkApplicantOption[] =
    isBulk && rawApplicants.length > 1
      ? rawApplicants
          .filter((ap) => typeof ap.id === 'string' && ap.id.trim().length > 0)
          .map((ap, idx) => ({
            id: ap.id.trim(),
            name: extractApplicantFullName(app, ap.details || ap, ap) || `Applicant ${idx + 1}`,
          }))
      : [];

  const availableTabs: ClientReportTab[] = [];
  if (hasForm) availableTabs.push('form');
  if (hasSoa) availableTabs.push('soa');
  if (hasOp) availableTabs.push('op');
  if (isPaid) availableTabs.push('or');
  if (hasIssuedDoc) availableTabs.push('issued');

  const defaultReportTab: ClientReportTab = hasIssuedDoc
    ? 'issued'
    : isPaid
      ? 'or'
      : hasOp
        ? 'op'
        : hasSoa
          ? 'soa'
          : 'form';

  const applicantName = getEffectiveApplicantName(app);
  const applicantType = isBulk ? 'Corporate / Bulk Entity' : 'Individual';
  const contactNum = app.mobileNumber || 'N/A';
  const emailAddr = app.email || 'N/A';
  const formattedAddr = formatAddress(app);
  const wordsTotal = numberToWords(totalAmount);
  const officeName = app.office || 'National Telecommunications Commission';
  const serviceName = app.serviceName || 'Application Services';
  const categoryName = app.serviceCategory || 'General';
  const filingMode = isBulk ? 'Bulk Application' : 'Single Application';
  const dueDateFormatted = app.dueDate
    ? new Date(app.dueDate).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })
    : '30 days from issuance';

  const paidDateFormatted = (app.paidAt || app.op?.paidAt)
    ? new Date(app.paidAt || app.op?.paidAt || '').toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })
    : dueDateFormatted;

  const paidAmount = app.amountPaid !== undefined && app.amountPaid !== null
    ? app.amountPaid
    : (app.op?.amountReceived !== undefined && app.op.amountReceived > 0
        ? app.op.amountReceived
        : totalAmount);
  const wordsPaid = numberToWords(paidAmount);

  return {
    refNum,
    soaNum,
    opNum,
    orNum,
    isPaid,
    orList,
    isAssessmentOnly,
    isAssessmentApproved,
    isPaymentSubmitted,
    isUnderAccountantReview,
    hasBillingSection,
    hasForm,
    hasSoa,
    hasOp,
    hasIssuedDoc,
    canPay,
    availableTabs,
    defaultReportTab,
    canonicalFormNumber,
    canonicalFormCode,
    canonicalFormTitle,
    issuedDocLabel,
    issuedDocBadge,
    primaryApplicantId,
    bulkApplicants,
    applicantName,
    applicantType,
    contactNum,
    emailAddr,
    formattedAddr,
    lineItems,
    totalAmount,
    wordsTotal,
    officeName,
    serviceName,
    categoryName,
    filingMode,
    dueDateFormatted,
    paidDateFormatted,
    paidAmount,
    wordsPaid,
  };
}

export async function handlePrintDocument(
  app: Application,
  activeTab: ClientReportTab,
  effectiveSelectedOr: string | null,
  orTemplate: OrTemplateOrientation = 'landscape',
  applicantId?: string | null,
  reportLogos?: ReportLogoConfig
): Promise<void> {
  if (typeof app.id === 'string' && app.id.trim().length > 0) {
    const cleanAppId = app.id.trim();
    const cleanApplicantId =
      typeof applicantId === 'string' && applicantId.trim().length > 0 ? applicantId.trim() : undefined;

    try {
      const selectedOrParam = effectiveSelectedOr !== null ? effectiveSelectedOr : undefined;
      const [pdfBlob, err] =
        activeTab === 'form'
          ? await applicationService.previewApplicationFormPdf(cleanAppId, cleanApplicantId)
          : activeTab === 'issued'
            ? await applicationService.previewIssuedDocumentPdf(
                cleanAppId,
                cleanApplicantId ? { applicantId: cleanApplicantId } : undefined
              )
            : activeTab === 'soa'
              ? await applicationService.previewSoaPdf(cleanAppId, selectedOrParam)
              : activeTab === 'op'
                ? await applicationService.previewOpPdf(cleanAppId, selectedOrParam)
                : await applicationService.previewOrPdf(cleanAppId, selectedOrParam, orTemplate);

      if (pdfBlob !== null && err === null && Platform.OS === 'web' && typeof window !== 'undefined') {
        const typedBlob = new Blob([pdfBlob], { type: 'application/pdf' });
        const blobUrl = window.URL.createObjectURL(typedBlob);
        const printWindow = window.open(blobUrl, '_blank');
        if (printWindow !== null) {
          printWindow.focus();
          return;
        }
      }
    } catch (err: unknown) {
      console.warn('Direct blob fetch failed, falling back to direct URL open:', err);
    }

    // Note: form/print requires Bearer authorization, so avoid unauthenticated window.open on web
    if (activeTab === 'form') {
      if (Platform.OS === 'web') {
        toast.error('Unable to open printable Application Form PDF right now. Please try again.');
        return;
      }
      const formFallbackUrl = await buildAuthenticatedPrintUrl(
        applicationService.getApplicationFormPrintUrl(cleanAppId, cleanApplicantId)
      );
      void Linking.openURL(formFallbackUrl);
      return;
    }

    const selectedOrParam = effectiveSelectedOr !== null ? effectiveSelectedOr : undefined;
    const rawUrl =
      activeTab === 'issued'
        ? applicationService.getIssuedDocumentPrintUrl(cleanAppId, cleanApplicantId)
        : activeTab === 'soa'
          ? applicationService.getSoaPrintUrl(cleanAppId, selectedOrParam)
          : activeTab === 'op'
            ? applicationService.getOpPrintUrl(cleanAppId, selectedOrParam)
            : applicationService.getOrPrintUrl(cleanAppId, selectedOrParam, orTemplate);
    const url = await buildAuthenticatedPrintUrl(rawUrl);

    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      const printWin = window.open(url, '_blank');
      if (printWin !== null) {
        printWin.focus();
        return;
      }
    } else {
      void Linking.openURL(url);
      return;
    }
  }

  if (activeTab === 'soa') {
    const html = generateSoaPrintableHtml(
      app,
      app.office,
      app.soa?.preparedByName || app.evaluatingOfficer,
      app.soa?.approvedByName || app.issuingOfficer,
      effectiveSelectedOr !== null ? effectiveSelectedOr : undefined,
      reportLogos
    );
    openPrintableDocumentWindow(html);
  } else if (activeTab === 'op') {
    const html = generateOpPrintableHtml(
      app,
      app.office,
      undefined,
      effectiveSelectedOr !== null ? effectiveSelectedOr : undefined,
      reportLogos
    );
    openPrintableDocumentWindow(html);
  } else if (activeTab === 'or') {
    const html = generateOrPrintableHtml(app, reportLogos);
    openPrintableDocumentWindow(html);
  }
}

export async function handleDownloadSpecificDocument(
  app: Application,
  targetDoc: ClientReportTab,
  targetOrNumber?: string,
  effectiveSelectedOr?: string | null,
  orTemplate: OrTemplateOrientation = 'landscape',
  applicantId?: string | null
): Promise<void> {
  if (typeof app.id !== 'string' || app.id.trim().length === 0) return;

  const cleanAppId = app.id.trim();
  const cleanApplicantId =
    typeof applicantId === 'string' && applicantId.trim().length > 0 ? applicantId.trim() : undefined;
  const safeRef = (app.referenceNumber || cleanAppId.slice(0, 8)).replace(/[^a-zA-Z0-9_-]/g, '_');

  if (targetDoc === 'form') {
    const meta = getPreviewApplicationMetadata(app);
    const targetFileName = `${meta.canonicalFormCode}_${safeRef}.pdf`;
    const [blobData, blobErr] = await applicationService.downloadApplicationFormPdf(
      cleanAppId,
      cleanApplicantId
    );
    if (blobErr === null && blobData instanceof Blob && blobData.size > 0) {
      const typedBlob = new Blob([blobData], { type: 'application/pdf' });
      triggerBrowserBlobDownload(typedBlob, targetFileName);
      return;
    }

    if (Platform.OS === 'web') {
      const errMessage =
        typeof blobErr === 'string' && blobErr.trim().length > 0
          ? blobErr
          : 'Unable to download the Application Form PDF right now. Please try again.';
      toast.error(errMessage);
      return;
    }

    const fallbackUrl = await buildAuthenticatedPrintUrl(
      applicationService.getApplicationFormDownloadUrl(cleanAppId, cleanApplicantId)
    );
    void Linking.openURL(fallbackUrl);
    return;
  }

  if (targetDoc === 'issued') {
    const safeService = (app.serviceName || 'Statutory_Permit').replace(/[^a-zA-Z0-9_-]/g, '_');
    const targetFileName = `Official_${safeService}_${safeRef}.pdf`;
    const [blobData, blobErr] = await applicationService.downloadIssuedDocumentPdf(
      cleanAppId,
      cleanApplicantId ? { applicantId: cleanApplicantId } : undefined
    );
    if (blobErr === null && blobData instanceof Blob && blobData.size > 0) {
      const typedBlob = new Blob([blobData], { type: 'application/pdf' });
      triggerBrowserBlobDownload(typedBlob, targetFileName);
      return;
    }

    const fallbackUrl = await buildAuthenticatedPrintUrl(
      applicationService.getIssuedDocumentDownloadUrl(cleanAppId, cleanApplicantId)
    );
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      window.open(fallbackUrl, '_blank');
    } else {
      void Linking.openURL(fallbackUrl);
    }
    return;
  }

  const resolvedOr = (typeof targetOrNumber === 'string' && targetOrNumber.length > 0)
    ? targetOrNumber
    : (typeof effectiveSelectedOr === 'string' && effectiveSelectedOr.length > 0 ? effectiveSelectedOr : undefined);

  const [billingBlob, billingErr] =
    targetDoc === 'soa'
      ? await applicationService.downloadSoaPdf(cleanAppId, resolvedOr)
      : targetDoc === 'op'
        ? await applicationService.downloadOpPdf(cleanAppId, resolvedOr)
        : await applicationService.downloadOrPdf(cleanAppId, resolvedOr, orTemplate);

  if (billingErr === null && billingBlob instanceof Blob && billingBlob.size > 0) {
    const typedBlob = new Blob([billingBlob], { type: 'application/pdf' });
    triggerBrowserBlobDownload(typedBlob, `${targetDoc.toUpperCase()}_${safeRef}.pdf`);
    return;
  }

  const rawDownloadUrl = targetDoc === 'soa'
    ? applicationService.getSoaDownloadUrl(cleanAppId, resolvedOr)
    : targetDoc === 'op'
      ? applicationService.getOpDownloadUrl(cleanAppId, resolvedOr)
      : applicationService.getOrDownloadUrl(cleanAppId, resolvedOr, orTemplate);
  const url = await buildAuthenticatedPrintUrl(rawDownloadUrl);

  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    window.open(url, '_blank');
  } else {
    void Linking.openURL(url);
  }
}
