import React, { useState, useRef, useEffect, useMemo, useCallback } from "react";
import {
  StyleSheet,
  View,
  Text,
  Pressable,
  ScrollView,
  Alert,
  Platform,
  Animated,
  ActivityIndicator,
  useWindowDimensions,
} from "react-native";
import {
  useTheme,
  COLORS,
  SPACING,
  RADIUS,
  TYPOGRAPHY,
  Icon as Lucide,
  toast,
  EditedImageResult,
} from "@edge/ui";
import { ApplicationData, ApplicationStatus } from "../../../types/application";
import { useRole } from "../../shell/context/RoleContext";
import { usePermissions } from "../../shell/context/PermissionContext";
import { useAuthContext } from "../../auth/context/AuthContext";
import {
  applicationService,
  buildAuthenticatedPrintUrl,
  storageService,
  useAdminApplicationDetails,
  useTenantConfig,
  mutateApplications,
  useNextAvailableOrNumber,
  PendingPaymentDto,
  BulkPaymentOpItemDto,
  OfficialReceiptDto,
  ReturnTargetDto,
  parsePaymentBreakdown,
  resolveIssuanceProfile,
} from "@edge/api";
import { mapApplicationDtoToUI, isEvaluatorOrSupervisorRole } from "../data/applicationMapper";
import {
  getIssuanceStageBadge,
  isChiefEodRole,
  isRegionalDirectorRole,
  resolveIssuanceAction,
  resolveIssuanceApprovalStage,
} from "../utils/issuanceApprovalHelpers";
import { hasClientSubmittedPayment } from "../data/paymentSubmissionHelpers";
import { ApproveModal } from "../components/modals/ApproveModal";
import { DeclineModal, DeclineReturnTargetOption } from "../components/modals/DeclineModal";
import { EndorseModal, EndorsementSubmission } from "../components/modals/EndorseModal";
import { ReleaseApplicationModal } from "../components/modals/ReleaseApplicationModal";
import { IssueReceiptModal } from "../../receipts/components/IssueReceiptModal";
import { IssueDocumentModal } from "../components/modals/IssueDocumentModal";
import { PreviousOfficerNoteBanner } from "../components/review/PreviousOfficerNoteBanner";
import { GenerateSoaModal } from "../components/modals/GenerateSoaModal";
import { SoaReportPreviewModal, ReportDocumentType } from "../components/modals/SoaReportPreviewModal";
import {
  generateSoaPrintableHtml,
  generateOpPrintableHtml,
  openPrintableDocumentWindow,
} from "../utils/soaReportGenerator";
import { UserRole } from "../../shell/context/RoleContext";
import { CustomDocPreviewModal } from "../../../shared/components/CustomDocPreviewModal";
import { DocumentPreviewFile } from "../../../shared/components/DocumentPreviewModal";
import { IssuedDocumentPrintModal } from "../components/modals/IssuedDocumentPrintModal";
import { LicenseVerificationModal } from "../../verification/components/LicenseVerificationModal";
import type { LicenseVerificationCompareContext } from "../../verification/schemas/licenseVerificationSchema";
import { DocumentPrintOptions } from "../types/documentPrintTypes";
import { ApplicationFormAttachment } from "../../../types/application";
import { ApplicationReviewSkeleton } from "../components/review/ApplicationReviewSkeleton";
import { ApplicationDetailsTab } from "../components/review/ApplicationDetailsTab";
import { ApplicantRecordTab } from "../components/review/ApplicantRecordTab";
import { SoaPaymentTab } from "../components/review/SoaPaymentTab";
import { InnerTab, INNER_TABS } from "../components/review/reviewTypes";
import {
  resolveUserIdentifiers,
  matchesUserIdentifier,
  computeOfficerEvaluationState,
  getApprovingEvaluator,
  canEvaluatorEditAttachment,
} from "../utils/officerEvaluationHelper";
import {
  canSelfTakeEvaluation,
  isComplaintOrRequestApp,
  isRoleEndorsementOnlyForEvaluation,
} from "../utils/evaluationTakePolicy";

export interface ApplicationReviewScreenProps {
  applicationId?: string | null;
  onClose: () => void;
  onCollapse?: () => void;
  isCollapsed?: boolean;
}

export function ApplicationReviewScreenContent({
  applicationId: propApplicationId,
  onClose,
  onCollapse,
  isCollapsed,
}: ApplicationReviewScreenProps) {
  const { colors, isDark } = useTheme();
  const { width } = useWindowDimensions();
  const isNarrow = width < 900;
  const { applicationDto, isLoading: isDetailsLoading, refetch } = useAdminApplicationDetails(propApplicationId);
  const { user, clerkUser } = useAuthContext();
  const { currentRole } = useRole();
  const { canEvaluate, canApprove, canDecline, canEndorse, canForwardToAccountant, canApproveAsAccountant, canVerifyCashier, canIssueDocument } = usePermissions();
  const isAdmin = currentRole === 'Admin';
  const { config: tenantConfig } = useTenantConfig(applicationDto?.tenantId ?? user?.tenantId);
  const isEndorsementOnlyRole = useMemo(
    () =>
      isRoleEndorsementOnlyForEvaluation({
        currentRole,
        userRoles: user?.roles,
        userRoleKeys: user?.roleKeys,
        configuredRoles: tenantConfig.endorsementOnlyEvaluationRoles,
        isAdmin,
      }),
    [currentRole, user?.roles, user?.roleKeys, tenantConfig.endorsementOnlyEvaluationRoles, isAdmin]
  );
  const rawUserName = user?.name?.trim();
  const nonGenericUserName = rawUserName && rawUserName.toLowerCase() !== 'user' ? rawUserName : '';
  const officerName = (
    nonGenericUserName ||
    [user?.firstName, user?.lastName].filter(Boolean).join(' ').trim() ||
    clerkUser?.fullName?.trim() ||
    user?.username?.trim() ||
    clerkUser?.username?.trim() ||
    user?.email?.trim() ||
    clerkUser?.primaryEmailAddress?.emailAddress?.trim() ||
    'Authorized Officer'
  );

  const currentUserIdentifiers = useMemo(
    () => resolveUserIdentifiers(user, clerkUser, officerName),
    [user, clerkUser, officerName]
  );

  const matchesCurrentUser = useCallback(
    (target?: string | null): boolean => matchesUserIdentifier(target, currentUserIdentifiers),
    [currentUserIdentifiers]
  );

  const workflowCapabilities = useMemo(
    () => ({
      canEvaluate,
      canAccountant: canApproveAsAccountant,
      canCashier: canVerifyCashier,
      canIssue: canIssueDocument,
    }),
    [canEvaluate, canApproveAsAccountant, canVerifyCashier, canIssueDocument]
  );

  const selectedApplication = useMemo(() => {
    return applicationDto ? mapApplicationDtoToUI(applicationDto, currentRole, workflowCapabilities) : null;
  }, [applicationDto, currentRole, workflowCapabilities]);

  const updateApplication = useCallback(async (id: string, patch: Partial<ApplicationData>) => {
    try {
      if (typeof patch.status === 'string' && patch.status.length > 0) {
        const [, err] = await applicationService.updateStatus(id, {
          status: patch.status,
          action: `Status updated to ${patch.status}`,
          remarks: typeof patch.note === 'string' ? patch.note : undefined,
          staffName: officerName,
          staffRole: currentRole || 'Officer',
        });
        if (err !== null) {
          const errMsg = typeof err === 'object' && err !== null && Reflect.has(err, 'message')
            ? String(Reflect.get(err, 'message'))
            : 'Please try again.';
          toast.error(`Status update failed: ${errMsg}`);
          return;
        }
      } else {
        const payload: Record<string, unknown> = {};
        if (patch.referenceNumber !== undefined) payload.referenceNumber = patch.referenceNumber;
        if (patch.applicationNumber !== undefined) payload.permitNumber = patch.applicationNumber;
        if (patch.office !== undefined) payload.office = patch.office;
        if (patch.applicant !== undefined) payload.applicant = patch.applicant;
        if (patch.applicantType !== undefined) payload.applicantType = patch.applicantType;
        if (patch.note !== undefined) payload.note = patch.note;
        if (patch.contactDetails !== undefined) payload.contactDetails = patch.contactDetails;
        if (patch.address !== undefined) payload.address = patch.address;
        if (patch.companyDetails !== undefined) payload.companyDetails = patch.companyDetails;
        if (patch.basicInfo !== undefined) payload.basicInfo = patch.basicInfo;
        if (patch.applicantsList !== undefined) payload.applicantsList = patch.applicantsList;

        if (Object.keys(payload).length === 0) {
          await mutateApplications(id);
          return;
        }

        const [, err] = await applicationService.adminUpdateApplication(id, payload);
        if (err !== null) {
          const errMsg = typeof err === 'object' && err !== null && Reflect.has(err, 'message')
            ? String(Reflect.get(err, 'message'))
            : 'Please try again.';
          toast.error(`Update failed: ${errMsg}`);
          return;
        }
        if (patch.note !== undefined && Object.keys(payload).length === 1) {
          toast.success("Evaluation note saved successfully.");
        } else {
          toast.success("Application updated successfully.");
        }
      }
      await mutateApplications(id);
      await refetch();
    } catch {
      toast.error("Failed to update application data.");
    }
  }, [officerName, refetch]);

  const [innerTab, setInnerTab] = useState<InnerTab>("details");
  const [selectedApplicantIndex, setSelectedApplicantIndex] = useState(0);
  const [showApprove, setShowApprove] = useState(false);
  const [showDecline, setShowDecline] = useState(false);
  const [showEndorse, setShowEndorse] = useState(false);
  const [showReleaseModal, setShowReleaseModal] = useState(false);
  const [showCashier, setShowCashier] = useState(false);
  const [showIssueDoc, setShowIssueDoc] = useState(false);
  const [showGenerateSoa, setShowGenerateSoa] = useState(false);
  const [showReportPreview, setShowReportPreview] = useState(false);
  const [reportPreviewInitialDoc, setReportPreviewInitialDoc] = useState<ReportDocumentType>("soa");
  const [previewCustomDoc, setPreviewCustomDoc] = useState<DocumentPreviewFile | null>(null);
  const [showIssuedPrintModal, setShowIssuedPrintModal] = useState(false);
  const [showLicenseVerify, setShowLicenseVerify] = useState(false);
  const [issuedPrintInitialOptions, setIssuedPrintInitialOptions] = useState<Partial<DocumentPrintOptions> | undefined>(undefined);
  const [hasPreviewedOp, setHasPreviewedOp] = useState(false);
  const [isWorkflowBusy, setIsWorkflowBusy] = useState(false);
  const workflowBusyRef = useRef(false);

  const licenseVerifyContext = useMemo<{
    initialQuery: string;
    compareContext: LicenseVerificationCompareContext;
  }>(() => {
    const emptyCompare: LicenseVerificationCompareContext = {};
    if (!selectedApplication) {
      return { initialQuery: '', compareContext: emptyCompare };
    }

    let submittedLicense: string | undefined;
    let submittedPermit: string | undefined;
    let submittedCallSign: string | undefined;

    const activeApplicant =
      selectedApplication.applicantsList && selectedApplication.applicantsList.length > 0
        ? selectedApplication.applicantsList[selectedApplicantIndex] ?? selectedApplication.applicantsList[0]
        : undefined;

    const allFieldValues = [
      ...(activeApplicant?.formFieldValues ?? []),
      ...(selectedApplication.formFieldValues ?? []),
    ];

    for (const entry of allFieldValues) {
      const lbl = (entry.fieldLabel ?? '').toLowerCase();
      const val = typeof entry.value === 'string' ? entry.value.trim() : '';
      if (val.length === 0 || val === '—' || val.toLowerCase() === 'n/a') continue;

      if (
        submittedLicense === undefined &&
        (lbl.includes('license no') || lbl.includes('license number') || lbl.includes('rsl no') || lbl.includes('certificate no'))
      ) {
        submittedLicense = val;
      } else if (
        submittedPermit === undefined &&
        (lbl.includes('permit no') || lbl.includes('permit number') || lbl.includes('accreditation no') || lbl.includes('registration no') || lbl.includes('admission'))
      ) {
        submittedPermit = val;
      } else if (
        submittedCallSign === undefined &&
        lbl.includes('call sign') &&
        !lbl.includes('trustee')
      ) {
        submittedCallSign = val;
      }
    }

    const matchedIssued =
      selectedApplication.issuedDocumentDetails?.find(
        (d) => activeApplicant !== undefined && d.applicantId === activeApplicant.id
      ) ?? selectedApplication.issuedDocumentDetails?.[0];

    const priorLicenseNo = selectedApplication.priorLicenseSummary?.licenseNumber?.trim();
    const priorCallSign = selectedApplication.priorLicenseSummary?.callSign?.trim();

    const issuedLicense = matchedIssued?.licenseNumber?.trim();
    const issuedForm = matchedIssued?.formNumber?.trim();
    const issuedCallSign = matchedIssued?.callSign?.trim();

    const effectiveLicense =
      submittedLicense ??
      (priorLicenseNo && priorLicenseNo.length > 0 ? priorLicenseNo : undefined) ??
      (issuedLicense && issuedLicense.length > 0 ? issuedLicense : undefined);
    const effectivePermit =
      submittedPermit ??
      (issuedForm && issuedForm.length > 0 ? issuedForm : undefined);
    const effectiveCallSign =
      submittedCallSign ??
      (priorCallSign && priorCallSign.length > 0 ? priorCallSign : undefined) ??
      (issuedCallSign && issuedCallSign.length > 0 ? issuedCallSign : undefined);
    const applicantName = (activeApplicant?.name || selectedApplication.applicant || '').trim();

    const serviceName =
      selectedApplication.serviceName ||
      selectedApplication.permitTitle ||
      undefined;
    const issuanceProfile = resolveIssuanceProfile({
      serviceName,
      serviceCategory: selectedApplication.serviceCategory || selectedApplication.category,
      variantName: activeApplicant?.serviceVariantName || selectedApplication.serviceVariantName,
    });

    const initialQuery =
      effectiveLicense ||
      effectivePermit ||
      effectiveCallSign ||
      applicantName;

    return {
      initialQuery,
      compareContext: {
        applicantName: applicantName.length > 0 ? applicantName : null,
        licenseNumber: effectiveLicense ?? null,
        permitNumber: effectivePermit ?? null,
        callSign: effectiveCallSign ?? null,
        applicationReference: selectedApplication.referenceNumber || selectedApplication.applicationNumber || null,
        documentTypeLabel: issuanceProfile.canonicalDocumentType || 'Document',
        serviceName: serviceName ?? null,
      },
    };
  }, [selectedApplication, selectedApplicantIndex]);

  const fadeAnim = useRef(new Animated.Value(1)).current;
  const tabScrollRef = useRef<ScrollView>(null);

  const cashierTenantId = (selectedApplication?.tenantId || user?.tenantId || '');
  const { nextOr, mutate: mutateNextOr } = useNextAvailableOrNumber(
    showCashier || selectedApplication?.status === 'PendingPayment' ? cashierTenantId : null,
    user?.id ?? user?.email ?? null
  );

  const pendingPaymentPayload = useMemo<PendingPaymentDto | null>(() => {
    if (!selectedApplication) return null;
    const itemApp = selectedApplication;
    const lineItems = (itemApp.soaItems && itemApp.soaItems.length > 0)
      ? itemApp.soaItems.map((item) => ({
          feeCode: item.code || 'FEE',
          description: item.particular,
          amount: item.amount,
        }))
      : [{
          feeCode: 'FEE',
          description: itemApp.serviceName || itemApp.permitTitle || 'Permit / Licensing Fee',
          amount: itemApp.totalAmountDue || 0,
        }];

    const refOrId = (itemApp.referenceNumber && itemApp.referenceNumber.length > 0)
      ? itemApp.referenceNumber
      : itemApp.id.slice(0, 8).toUpperCase();

    const effectiveRemarks = itemApp.payment?.remarks || itemApp.note || null;
    const parsedBreakdown = parsePaymentBreakdown(effectiveRemarks);

    const selectedApplicant = itemApp.applicantsList?.[selectedApplicantIndex];
    const originalApplicantName =
      selectedApplicant?.name ||
      itemApp.applicant ||
      itemApp.companyDetails?.name ||
      'Applicant';

    const effectivePayorName =
      parsedBreakdown?.payorName ||
      itemApp.payment?.payorName ||
      itemApp.payment?.checkName ||
      undefined;

    const opsList = itemApp.opsList ?? [];
    const soasList = itemApp.soasList ?? [];
    const applicantsList = itemApp.applicantsList ?? [];
    const isBulkApp =
      itemApp.mode === 'Bulk' ||
      itemApp.applicationType === 'BULK' ||
      opsList.length > 1 ||
      applicantsList.length > 1;

    let bulkOpItems: BulkPaymentOpItemDto[] | undefined;
    if (opsList.length > 1) {
      bulkOpItems = opsList.map((opRec, idx) => {
        const matchedSoa = soasList.find((s) => s.id === opRec.statementOfAccountId);
        const targetApplicantId = opRec.applicantId ?? matchedSoa?.applicantId;
        const matchedApplicant = targetApplicantId
          ? applicantsList.find((a) => a.id === targetApplicantId)
          : applicantsList[idx];
        const opApplicantName =
          matchedSoa?.issuedToName ||
          matchedApplicant?.name ||
          `Applicant #${idx + 1}`;
        const opLineItems =
          matchedSoa?.items && matchedSoa.items.length > 0
            ? matchedSoa.items.map((it) => ({
                feeCode: it.code || 'FEE',
                description: it.particular,
                amount: it.amount,
              }))
            : lineItems;
        const rem = Math.max(0, (opRec.amountDue || 0) - (opRec.amountReceived || 0));

        return {
          orderOfPaymentId: opRec.id,
          statementOfAccountId: opRec.statementOfAccountId,
          applicantId: targetApplicantId,
          opNumber: opRec.opNumber || `OP-${idx + 1}`,
          soaNumber: matchedSoa?.soaNumber || `SOA-${refOrId}`,
          applicantName: opApplicantName,
          amountDue: opRec.amountDue || 0,
          amountReceived: opRec.amountReceived || 0,
          remainingBalance: rem,
          status: opRec.status || 'Billed',
          officialReceiptNumber: opRec.officialReceiptNumber,
          lineItems: opLineItems,
        };
      });
    } else if (isBulkApp && applicantsList.length > 1) {
      const count = applicantsList.length;
      const primaryOpId = itemApp.payment?.orderOfPaymentId || opsList[0]?.id || itemApp.id;
      const primaryOpNumber = itemApp.payment?.opNumber || opsList[0]?.opNumber || `OP-${refOrId}`;
      const totalDue = itemApp.totalAmountDue || itemApp.payment?.amountReceived || 0;
      const perApplicantDue = Math.round((totalDue / count) * 100) / 100;

      bulkOpItems = applicantsList.map((appEntry, idx) => {
        const entryDue =
          idx === count - 1
            ? Math.max(0, Math.round((totalDue - perApplicantDue * (count - 1)) * 100) / 100)
            : perApplicantDue;
        const entryLineItems = lineItems.map((li) => ({
          feeCode: li.feeCode,
          description: `${li.description} (${appEntry.name})`,
          amount: Math.round((li.amount / count) * 100) / 100,
        }));
        const isWholeOpPaid = opsList[0]?.status === 'Paid';

        return {
          orderOfPaymentId: primaryOpId,
          statementOfAccountId: itemApp.statementOfAccountId || itemApp.id,
          applicantId: appEntry.id,
          opNumber: `${primaryOpNumber} (#${idx + 1})`,
          soaNumber: itemApp.soaNumber || `SOA-${refOrId}`,
          applicantName: appEntry.name || `Applicant #${idx + 1}`,
          amountDue: entryDue,
          amountReceived: isWholeOpPaid ? entryDue : 0,
          remainingBalance: isWholeOpPaid ? 0 : entryDue,
          status: isWholeOpPaid ? 'Paid' : 'Billed',
          officialReceiptNumber: isWholeOpPaid ? opsList[0]?.officialReceiptNumber : undefined,
          lineItems: entryLineItems,
        };
      });
    }

    const matchedSelectedOp =
      opsList.length > 1 && selectedApplicant
        ? opsList.find((o) => {
            const matchedSoa = soasList.find((s) => s.id === o.statementOfAccountId);
            return (o.applicantId ?? matchedSoa?.applicantId) === selectedApplicant.id && o.status !== 'Paid';
          }) ?? opsList.find((o) => o.status !== 'Paid')
        : undefined;

    return {
      orderOfPaymentId: matchedSelectedOp?.id || itemApp.payment?.orderOfPaymentId || itemApp.id,
      applicationId: itemApp.id,
      statementOfAccountId: matchedSelectedOp?.statementOfAccountId || itemApp.id,
      tenantId: itemApp.tenantId || user?.tenantId || '',
      opNumber: matchedSelectedOp?.opNumber || itemApp.payment?.opNumber || `OP-${refOrId}`,
      soaNumber: itemApp.soaNumber || `SOA-${refOrId}`,
      applicationNumber: itemApp.applicationNumber || '',
      referenceNumber: itemApp.referenceNumber || '',
      applicantName: originalApplicantName,
      payorName: effectivePayorName,
      applicantType: itemApp.applicantType || 'Individual',
      serviceName: itemApp.serviceName || itemApp.permitTitle || itemApp.category || 'NTC Service',
      serviceCategory: itemApp.serviceCategory || itemApp.category || 'Licensing',
      amountDue: itemApp.totalAmountDue || itemApp.payment?.amountReceived || 0,
      billedAt: itemApp.createdAt || new Date().toISOString(),
      remarks: effectiveRemarks,
      lineItems,
      paymentMethod: itemApp.payment?.paymentMethod || (itemApp.payment?.method === 'check' ? 'Check' : 'Cash'),
      checkNumber: itemApp.payment?.checkNumber || undefined,
      checkBank: itemApp.payment?.checkBank || undefined,
      checkDate: itemApp.payment?.checkDate || undefined,
      isBulkApplication: isBulkApp,
      bulkOpItems,
      serviceVariantName: selectedApplicant?.serviceVariantName ?? itemApp.serviceVariantName ?? null,
      combinationLabel: selectedApplicant?.combinationLabel ?? itemApp.combinationLabel ?? null,
      includeModification: Boolean(selectedApplicant?.includeModification ?? itemApp.includeModification),
      includeDuplicate: Boolean(selectedApplicant?.includeDuplicate ?? itemApp.includeDuplicate),
      artaProcessingTier: selectedApplicant?.artaProcessingTier ?? itemApp.artaProcessingTier ?? null,
    };
  }, [selectedApplication, user?.tenantId, selectedApplicantIndex]);

  useEffect(() => {
    setSelectedApplicantIndex(0);
    setHasPreviewedOp(false);
  }, [selectedApplication?.id]);
  useEffect(() => {
    fadeAnim.setValue(0);
    Animated.timing(fadeAnim, { toValue: 1, duration: 200, useNativeDriver: true }).start();
  }, [selectedApplication?.id, fadeAnim]);

  const handlePreviewFile = useCallback((fileOrUri: DocumentPreviewFile | string, label?: string) => {
    if (typeof fileOrUri === 'string') {
      setPreviewCustomDoc({ uri: fileOrUri, name: (label ?? '').trim() || 'Attachment Document', category: label });
    } else if (fileOrUri !== null && typeof fileOrUri === 'object') {
      setPreviewCustomDoc(fileOrUri);
    }
  }, []);

  const handleClosePreviewDoc = useCallback(() => {
    setPreviewCustomDoc((prev) => {
      if (prev?.uri && typeof prev.uri === 'string' && prev.uri.startsWith('blob:') && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
        try { URL.revokeObjectURL(prev.uri); } catch { /* ignore */ }
      }
      return null;
    });
  }, []);

  useEffect(() => {
    return () => {
      if (previewCustomDoc?.uri && typeof previewCustomDoc.uri === 'string' && previewCustomDoc.uri.startsWith('blob:') && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
        try { URL.revokeObjectURL(previewCustomDoc.uri); } catch { /* cleanup */ }
      }
    };
  }, [previewCustomDoc?.uri]);

  const handleSaveEditedPreviewDoc = useCallback(async (result: EditedImageResult) => {
    const currentDoc = previewCustomDoc;
    const blobToUpload = result.file ?? result.blob;
    const appId = selectedApplication?.id;
    const tenantId = selectedApplication?.tenantId || user?.tenantId;

    if (
      currentDoc !== null &&
      typeof appId === 'string' &&
      appId.trim() !== '' &&
      typeof tenantId === 'string' &&
      tenantId.trim() !== '' &&
      typeof currentDoc.applicantId === 'string' &&
      currentDoc.applicantId.trim() !== '' &&
      (typeof currentDoc.requirementId === 'string' || typeof currentDoc.serviceVariantRequirementId === 'string') &&
      blobToUpload instanceof Blob
    ) {
      const [uploadRes, uploadErr] = await storageService.uploadFile(
        blobToUpload,
        result.name || currentDoc.name || 'edited_document.jpg',
        'requirements',
        tenantId
      );
      if (uploadErr !== null || !uploadRes?.data?.id) {
        toast.error('Failed to upload cropped image to storage.');
        return;
      }

      const [linkRes, linkErr] = await applicationService.uploadApplicantRequirement(
        appId,
        currentDoc.applicantId,
        {
          requirementId: currentDoc.requirementId,
          serviceVariantRequirementId: currentDoc.serviceVariantRequirementId ?? undefined,
          storedFileId: uploadRes.data.id,
          replaceExisting: currentDoc.isIdPhoto === true ? true : undefined,
          replaceSubmittedRequirementId:
            typeof currentDoc.submittedRequirementId === 'string' && currentDoc.submittedRequirementId.trim() !== ''
              ? currentDoc.submittedRequirementId
              : undefined,
        }
      );

      if (linkErr !== null || !linkRes?.succeeded) {
        toast.error('Failed to save cropped attachment to application.');
        return;
      }

      setPreviewCustomDoc((prev) => {
        if (prev === null) return null;
        return {
          ...prev,
          uri: result.uri,
          name: result.name,
        };
      });
      void mutateApplications(appId);
      toast.success('Attachment saved with cropped image.');
      return;
    }

    setPreviewCustomDoc((prev) => {
      if (prev === null) return null;
      return {
        ...prev,
        uri: result.uri,
        name: result.name,
      };
    });
    toast.success('Document preview updated.');
  }, [previewCustomDoc, selectedApplication?.id, selectedApplication?.tenantId, user?.tenantId]);

  const handlePrintSoa = useCallback(() => {
    if (selectedApplication !== null) {
      if (Platform.OS === 'web' && typeof window !== 'undefined') {
        void (async () => {
          const [pdfBlob, pdfErr] = await applicationService.previewSoaPdf(selectedApplication.id);
          if (pdfBlob !== null && pdfErr === null && typeof URL !== 'undefined') {
            const blobUrl = URL.createObjectURL(new Blob([pdfBlob], { type: 'application/pdf' }));
            const printWin = window.open(blobUrl, '_blank');
            if (printWin !== null) {
              printWin.focus();
              setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
              return;
            }
          }
          const url = await buildAuthenticatedPrintUrl(applicationService.getSoaPrintUrl(selectedApplication.id));
          const printWin = window.open(url, '_blank');
          if (printWin !== null) {
            printWin.focus();
            return;
          }
          openPrintableDocumentWindow(generateSoaPrintableHtml(selectedApplication));
        })();
        return;
      }
      openPrintableDocumentWindow(generateSoaPrintableHtml(selectedApplication));
    }
  }, [selectedApplication]);

  const handlePrintOp = useCallback(() => {
    if (selectedApplication !== null) {
      if (Platform.OS === 'web' && typeof window !== 'undefined') {
        void (async () => {
          const [pdfBlob, pdfErr] = await applicationService.previewOpPdf(selectedApplication.id);
          if (pdfBlob !== null && pdfErr === null && typeof URL !== 'undefined') {
            const blobUrl = URL.createObjectURL(new Blob([pdfBlob], { type: 'application/pdf' }));
            const printWin = window.open(blobUrl, '_blank');
            if (printWin !== null) {
              printWin.focus();
              setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
              return;
            }
          }
          const url = await buildAuthenticatedPrintUrl(applicationService.getOpPrintUrl(selectedApplication.id));
          const printWin = window.open(url, '_blank');
          if (printWin !== null) {
            printWin.focus();
            return;
          }
          openPrintableDocumentWindow(generateOpPrintableHtml(selectedApplication));
        })();
        return;
      }
      openPrintableDocumentWindow(generateOpPrintableHtml(selectedApplication));
    }
  }, [selectedApplication]);

  const handlePreviewReport = useCallback((docType: ReportDocumentType) => {
    if (docType === 'op') {
      setHasPreviewedOp(true);
    }
    setReportPreviewInitialDoc(docType);
    setShowReportPreview(true);
  }, []);

  const handlePrintAccountableForm = useCallback((form?: ApplicationFormAttachment) => {
    let templateId: string | undefined;
    if (form?.name) {
      const nameLower = form.name.toLowerCase();
      if (nameLower.includes('admission') || nameLower.includes('exam') || nameLower.includes('1-01')) {
        templateId = 'NTC-FORM-ADMISSION';
      } else if (nameLower.includes('101') || nameLower.includes('radio station') || nameLower.includes('rsl')) {
        templateId = 'NTC-FORM-101';
      } else if (nameLower.includes('301') || nameLower.includes('permit') || nameLower.includes('registration')) {
        templateId = 'NTC-FORM-301';
      } else if (nameLower.includes('102') || nameLower.includes('operator') || nameLower.includes('amateur')) {
        templateId = 'NTC-FORM-102';
      } else if (nameLower.includes('51') || nameLower.includes('receipt') || nameLower.includes('official receipt')) {
        templateId = 'AF-51';
      }
    }
    const latestIssued = selectedApplication?.issuedDocumentDetails?.[0];
    setIssuedPrintInitialOptions({
      outputMode: form?.section === 'ACCOUNTABLE FORM' ? 'accountable_form' : 'plain_paper',
      selectedTemplateId: templateId,
      issuedDocumentType: latestIssued?.documentType,
      formNumber: latestIssued?.formNumber,
      licenseNumber: latestIssued?.licenseNumber,
      callSign: latestIssued?.callSign,
      stationClass: latestIssued?.stationClass,
      frequencyBand: latestIssued?.frequencyBand,
      issueDate: latestIssued?.issueDate,
      expiryDate: latestIssued?.expiryDate,
      officialReceiptNumber: latestIssued?.officialReceiptNumber,
      signatoryName: latestIssued?.issuedByStaffName,
      remarks: latestIssued?.remarks,
      qrCodeValue: latestIssued?.qrVerificationCode,
    });
    setShowIssuedPrintModal(true);
  }, [selectedApplication?.issuedDocumentDetails]);

  const handleCloseAnimated = () => {
    Animated.timing(fadeAnim, { toValue: 0, duration: 180, useNativeDriver: true }).start(() => {
      onClose();
      fadeAnim.setValue(1);
    });
  };

  if (isDetailsLoading && selectedApplication === null) return <ApplicationReviewSkeleton onClose={onClose} />;

  if (selectedApplication === null) {
    return (
      <ScrollView style={[sc.emptyScroll, { backgroundColor: isDark ? colors.neutral[900] : colors.neutral[50] }]} contentContainerStyle={sc.emptyContainer} showsVerticalScrollIndicator={false}>
        <View style={[sc.summaryCard, { backgroundColor: isDark ? colors.neutral[800] : COLORS.neutral.white }]}>
          <View style={[sc.summaryHeader, { borderBottomColor: isDark ? colors.neutral[800] : colors.neutral[100] }]}>
            <Lucide name="layout" size={20} color={isDark ? colors.brand[500] : COLORS.brand[700]} />
            <Text style={[sc.summaryTitle, { color: isDark ? colors.neutral[100] : colors.neutral[900] }]}>Work Queue Summary</Text>
          </View>
          <View style={[sc.guideBox, { backgroundColor: isDark ? colors.neutral[900] : colors.neutral[50] }]}>
            <Lucide name="info" size={16} color={isDark ? colors.neutral[500] : colors.neutral[400]} />
            <Text style={[sc.guideText, { color: isDark ? colors.neutral[300] : colors.neutral[600] }]}>Select an application from the left feed to start reviewing details, endorsing, or approving requests.</Text>
          </View>
        </View>
        <View style={sc.actionPrompt}>
          <Lucide name="mouse-pointer" size={32} color={isDark ? colors.neutral[600] : colors.neutral[300]} />
          <Text style={[sc.emptyTitle, { color: isDark ? colors.neutral[500] : colors.neutral[400] }]}>No Application Selected</Text>
          <Text style={[sc.emptySub, { color: isDark ? colors.neutral[600] : colors.neutral[300] }]}>Select an application from the queue to view full details and perform evaluation actions.</Text>
        </View>
      </ScrollView>
    );
  }

  const app = selectedApplication;

  const isSubmitted = app.status === "Submitted";
  const isReturnedToClient = app.status === "Returned";
  const isReturnedForEvaluation = app.status === "ReturnedForEvaluation";
  const isReturnedForOp = app.status === "ReturnedForOp";
  const isReturned = isReturnedToClient || isReturnedForEvaluation;
  const isForAccountant = app.status === "ForAccountant" || isReturnedForOp;
  const isPendingPayment = app.status === "PendingPayment";
  const isForIssuance = app.status === "ForIssuance";

  const isResubmittedToEvaluator = app.status === "Evaluating" && Boolean(
    app.history && app.history.some((h) => h.action.toLowerCase().includes("resubmitted by applicant"))
  );

  const evaluationState = computeOfficerEvaluationState({
    application: app,
    identifiers: currentUserIdentifiers,
    isAdmin,
  });

  const {
    isEvaluating,
    evaluatingOfficer,
    isEndorsed,
    isEndorsedToMe,
    isEndorsedAwayFromMe,
    isEvaluatedByMe,
    isEvaluatedByOther,
    currentStageOfficer,
    isStageClaimedByMe,
    isStageClaimedByOther,
    isStageUnclaimed,
  } = evaluationState;

  const isComplaintOrRequest = isComplaintOrRequestApp(app);
  const canActAsLegal = currentRole === 'Legal' || isAdmin;
  const canSelfTakeEval = canSelfTakeEvaluation({
    isEndorsementOnlyRole,
    isEndorsedToMe,
    isComplaintOrRequest,
    currentRole,
    userRoles: user?.roles,
    requestAndComplaintRouting: tenantConfig.requestAndComplaintRouting,
  });
  const canEvaluateApplication = canEvaluate || isEvaluatorOrSupervisorRole(currentRole) || (isComplaintOrRequest && canActAsLegal) || isAdmin;

  // An evaluator is actively evaluating (and allowed to edit details/SOA/requirements/crop attachments)
  // when they have claimed the application in Evaluating or when Accountant/Cashier returned it for Evaluation.
  const isActivelyEvaluating =
    canEvaluateApplication &&
    (isEvaluating || isReturnedForEvaluation) &&
    !isStageUnclaimed &&
    !isStageClaimedByOther &&
    !isEvaluatedByOther &&
    !isEndorsedAwayFromMe &&
    (isStageClaimedByMe || isEvaluatedByMe || isEndorsedToMe);
  const isEditable = isActivelyEvaluating && app.queueTab !== "history";

  const canEditAttachmentImage =
    isEditable &&
    canEvaluatorEditAttachment({
      application: app,
      evaluationState,
      currentRole,
      canEvaluateApplication,
    });

  // ── Workflow-aware action handlers ──────────────────────────────────────────

  /** Evaluator or Legal starts/resumes review -> changes status from Submitted/Returned to Evaluating */
  const handleStartEvaluation = async () => {
    if (workflowBusyRef.current) return;
    workflowBusyRef.current = true;
    setIsWorkflowBusy(true);
    try {
      const isReturning = isReturned;
      const [, err] = await applicationService.updateStatus(app.id, {
        status: 'Evaluating',
        action: isComplaintOrRequest
          ? (isReturning ? 'Legal Review Resumed' : 'Legal Review Started')
          : (isReturning ? 'Evaluation Resumed' : 'Evaluating'),
        staffName: officerName,
        staffRole: isComplaintOrRequest && canActAsLegal && !canEvaluate ? 'Legal Officer' : 'Evaluator',
        remarks: isComplaintOrRequest
          ? (isReturning ? `Legal review resumed by ${officerName}.` : `Legal review started by ${officerName}.`)
          : (isReturning ? `Evaluation resumed by ${officerName}.` : `Evaluation started by ${officerName}.`),
      });
      if (err !== null) {
        toast.error(isReturning ? 'Failed to resume review.' : 'Failed to start review.');
        return;
      }
      await mutateApplications(app.id);
      toast.success(
        isComplaintOrRequest
          ? (isReturning ? 'Review resumed. Application under legal review.' : 'Review started. Application under legal review.')
          : (isReturning ? 'Evaluation resumed. Application status changed to Evaluating.' : 'Evaluation started. Application status changed to Evaluating.')
      );
    } finally {
      workflowBusyRef.current = false;
      setIsWorkflowBusy(false);
    }
  };

  /** Officer claims exclusive authority over this application at the current stage */
  const handleClaimAuthority = async () => {
    if (isSubmitted || isReturned) {
      if (canEvaluateApplication) {
        await handleStartEvaluation();
      }
      return;
    }

    if (workflowBusyRef.current) return;
    workflowBusyRef.current = true;
    setIsWorkflowBusy(true);
    try {
      let actionTitle = 'Review Started';
      let roleLabel = currentRole || 'Evaluator';
      let remarks = `Application authority claimed by ${officerName}.`;

      if (isForAccountant) {
        actionTitle = 'Financial Review Started';
        roleLabel = 'Accountant';
        remarks = `Financial review started by ${officerName}. Authority claimed.`;
      } else if (isPendingPayment) {
        actionTitle = 'Payment Verification Started';
        roleLabel = 'Cashier';
        remarks = `Payment verification started by ${officerName}. Authority claimed.`;
      } else if (isForIssuance) {
        actionTitle = 'Document Issuance Started';
        roleLabel = currentRole || 'Evaluator';
        remarks = `Document release process started by ${officerName}. Authority claimed.`;
      }

      const [, err] = await applicationService.updateStatus(app.id, {
        status: app.status,
        action: actionTitle,
        staffName: officerName,
        staffRole: roleLabel,
        remarks,
      });
      if (err !== null) {
        const errMsg = typeof err === 'object' && err !== null && Reflect.has(err, 'message')
          ? String(Reflect.get(err, 'message'))
          : 'Failed to claim application authority.';
        toast.error(errMsg);
        return;
      }
      await mutateApplications(app.id);
      toast.success(`Application authority claimed by ${officerName}. Actions unlocked.`);
    } finally {
      workflowBusyRef.current = false;
      setIsWorkflowBusy(false);
    }
  };

  /** Officer (Accountant / Cashier / Evaluator / Admin) releases application back to the queue as unclaimed */
  const handleReleaseApplication = async () => {
    if (workflowBusyRef.current) return;
    workflowBusyRef.current = true;
    setIsWorkflowBusy(true);
    try {
      let actionTitle = 'Application Authority Released';
      let roleLabel = currentRole || 'Officer';
      let targetStatus = app.status;
      let remarks = `Application authority released by ${officerName}. Returned to queue.`;

      if (isForAccountant) {
        actionTitle = 'Financial Review Released';
        roleLabel = 'Accountant';
        remarks = `Financial review released by ${officerName}. Returned to accountant queue for reassignment.`;
        targetStatus = isReturnedForOp ? 'ReturnedForOp' : 'ForAccountant';
      } else if (isPendingPayment) {
        actionTitle = 'Payment Verification Released';
        roleLabel = 'Cashier';
        remarks = `Payment verification released by ${officerName}. Returned to cashier queue for reassignment.`;
        targetStatus = 'PendingPayment';
      } else if (isForIssuance) {
        actionTitle = 'Document Issuance Released';
        roleLabel = currentRole || 'Evaluator';
        remarks = `Document issuance released by ${officerName}. Returned to queue.`;
        targetStatus = 'ForIssuance';
      } else if (isEvaluating || isReturned) {
        actionTitle = 'Evaluation Released';
        roleLabel = 'Evaluator';
        remarks = `Evaluation released by ${officerName}. Returned to queue for reassignment.`;
        targetStatus = isReturnedForEvaluation ? 'ReturnedForEvaluation' : (isReturnedToClient ? 'Returned' : 'Submitted');
      }

      const [, err] = await applicationService.updateStatus(app.id, {
        status: targetStatus,
        action: actionTitle,
        staffName: officerName,
        staffRole: roleLabel,
        remarks,
      });

      if (err !== null) {
        const errMsg = typeof err === 'object' && err !== null && Reflect.has(err, 'message')
          ? String(Reflect.get(err, 'message'))
          : 'Failed to release application.';
        toast.error(errMsg);
        return;
      }

      await mutateApplications(app.id);
      setShowReleaseModal(false);
      toast.success('Application released back to queue.');
      onClose();
    } finally {
      workflowBusyRef.current = false;
      setIsWorkflowBusy(false);
    }
  };

  /** Legal / Evaluator → Resolves and completes Request & Complaint, bypassing financial processing */
  const handleCompleteComplaint = async (handoffRemarks?: string) => {
    if (workflowBusyRef.current) return;
    workflowBusyRef.current = true;
    setIsWorkflowBusy(true);
    try {
      const trimmedNote = (handoffRemarks ?? '').trim();
      const [, err] = await applicationService.updateStatus(app.id, {
        status: 'Completed',
        action: 'Request / Complaint Resolved & Completed',
        staffName: officerName,
        staffRole: currentRole || 'Legal Officer',
        remarks:
          trimmedNote.length > 0
            ? trimmedNote
            : `Request and Complaint successfully resolved and set to Completed by ${officerName}.`,
      });
      if (err !== null) {
        toast.error('Failed to complete application.');
        return;
      }
      await mutateApplications(app.id);
      setShowApprove(false);
      toast.success('Request / Complaint successfully resolved and completed.');
      onClose();
    } finally {
      workflowBusyRef.current = false;
      setIsWorkflowBusy(false);
    }
  };

  /** Evaluator → Approves Pre-Assessment and releases SOA directly to applicant, ending the application */
  const handleApproveAssessmentSoa = async (handoffRemarks?: string) => {
    const hasSoa = (app.soaItems && app.soaItems.length > 0) || (app.totalAmountDue !== undefined && app.totalAmountDue > 0);
    if (!hasSoa) {
      setShowApprove(false);
      toast.error('Generate Statement of Account (SOA) first before approving assessment.');
      setInnerTab('soa');
      setShowGenerateSoa(true);
      return;
    }
    if (workflowBusyRef.current) return;
    workflowBusyRef.current = true;
    setIsWorkflowBusy(true);
    try {
      const trimmedNote = (handoffRemarks ?? '').trim();
      const [, err] = await applicationService.updateStatus(app.id, {
        status: 'Completed',
        action: 'Assessment Approved & SOA Released to Client',
        staffName: officerName,
        staffRole: currentRole || 'Evaluator',
        remarks:
          trimmedNote.length > 0
            ? trimmedNote
            : 'Pre-Assessment completed by Evaluator. Statement of Account released to Applicant.',
      });
      if (err !== null) { toast.error('Failed to approve assessment.'); return; }
      await mutateApplications(app.id);
      setShowApprove(false);
      toast.success('Pre-Assessment approved. Statement of Account is now released to the client.');
      onClose();
    } finally {
      workflowBusyRef.current = false;
      setIsWorkflowBusy(false);
    }
  };

  /** Evaluator / Chief / Director → Approves evaluation, background advances to Accountant */
  const handleForwardToAccountant = async (handoffRemarks?: string) => {
    const hasSoa = (app.soaItems && app.soaItems.length > 0) || (app.totalAmountDue !== undefined && app.totalAmountDue > 0);
    if (!hasSoa) {
      setShowApprove(false);
      toast.error('Generate SOA first before approving evaluation.');
      setInnerTab('soa');
      setShowGenerateSoa(true);
      return;
    }
    if (workflowBusyRef.current) return;
    workflowBusyRef.current = true;
    setIsWorkflowBusy(true);
    try {
      const trimmedNote = (handoffRemarks ?? '').trim();
      const [, err] = await applicationService.updateStatus(app.id, {
        status: 'ForAccountant',
        action: isReturned ? 'Evaluation Re-submitted to Accountant' : 'Approved & Forwarded to Accountant',
        staffName: officerName,
        staffRole: currentRole || 'Evaluator',
        remarks:
          trimmedNote.length > 0
            ? trimmedNote
            : (isReturned ? 'Evaluation re-submitted. Forwarded to Accountant.' : 'Evaluation approved. Forwarded to Accountant.'),
      });
      if (err !== null) { toast.error('Failed to approve application.'); return; }
      await mutateApplications(app.id);
      setShowApprove(false);
      toast.success(isReturned ? 'Evaluation re-submitted and forwarded to Accountant.' : 'Evaluation approved (Requirements & SOA). Forwarded to Accountant.');
      onClose();
    } finally {
      workflowBusyRef.current = false;
      setIsWorkflowBusy(false);
    }
  };

  /** Accountant → Approves Application & SOA, background advances to PendingPayment and issues Order of Payment */
  const handleAccountantApprove = async (handoffRemarks?: string) => {
    if (workflowBusyRef.current) return;
    workflowBusyRef.current = true;
    setIsWorkflowBusy(true);
    try {
      const targetId = app.soaId || app.statementOfAccountId || app.id;
      const manualOpToPass =
        app.payment?.opNumber &&
        app.payment.opNumber.trim().length > 0 &&
        !app.payment.opNumber.toUpperCase().startsWith('PENDING')
          ? app.payment.opNumber.trim()
          : undefined;
      const trimmedNote = (handoffRemarks ?? '').trim();
      const [, soaErr] = await applicationService.approveSoa(
        targetId,
        trimmedNote.length > 0
          ? trimmedNote
          : 'Application and SOA approved by Accountant. Order of Payment generated.',
        manualOpToPass
      );
      if (soaErr !== null) {
        const errMsg = typeof soaErr === 'object' && soaErr !== null && Reflect.has(soaErr, 'message')
          ? String(Reflect.get(soaErr, 'message'))
          : 'Please try again.';
        toast.error(`Approval failed: ${errMsg}`);
        return;
      }
      await mutateApplications(app.id);
      setShowApprove(false);
      toast.success('Application and SOA approved. Order of Payment generated.');
      onClose();
    } finally {
      workflowBusyRef.current = false;
      setIsWorkflowBusy(false);
    }
  };

  /** Cashier → issues official receipt via IssueReceiptModal; backend advances to ForIssuance when all OPs are paid */
  const handleCashierReceiptSuccess = async (receipt?: OfficialReceiptDto) => {
    setShowCashier(false);
    const unpaidOpsBefore = (app.opsList ?? []).filter((o) => o.status !== 'Paid');
    const unpaidBulkItemsBefore = (pendingPaymentPayload?.bulkOpItems ?? []).filter((i) => i.status !== 'Paid');
    const totalUnpaidFromOps = unpaidOpsBefore.reduce(
      (sum, o) => sum + Math.max(0, (o.amountDue || 0) - (o.amountReceived || 0)),
      0
    );
    const totalUnpaidFromBulkItems = unpaidBulkItemsBefore.reduce(
      (sum, i) => sum + Math.max(0, i.remainingBalance || i.amountDue || 0),
      0
    );
    const fallbackUnpaid = Math.max(0, (app.totalAmountDue || 0) - (app.payment?.amountReceived || 0));
    const totalUnpaidAmount =
      totalUnpaidFromOps > 0
        ? totalUnpaidFromOps
        : totalUnpaidFromBulkItems > 0
          ? totalUnpaidFromBulkItems
          : fallbackUnpaid;

    const isPartialBulkPayment =
      receipt !== undefined &&
      receipt.amount > 0 &&
      totalUnpaidAmount > 0 &&
      receipt.amount < totalUnpaidAmount - 0.01;

    await mutateApplications(app.id);
    await mutateNextOr();
    await refetch();

    if (isPartialBulkPayment) {
      toast.success(
        `Official Receipt #${receipt?.officialReceiptNumber || ''} issued. Remaining Orders of Payment are still open for collection.`
      );
      return;
    }

    toast.success('Official Receipt issued successfully. Application forwarded for document issuance.');
    onClose();
  };

  /** Return / decline — multi-tier return in background based on workflow stage or endorsement */
  const handleDecline = async (notice: string, selectedReturnTarget?: ReturnTargetDto) => {
    const trimmedNotice = notice.trim();
    if (!trimmedNotice || trimmedNotice.length < 5) {
      toast.error('A return reason must be provided (minimum 5 characters).');
      return;
    }

    if (!canDeclineAction) {
      toast.warning('You do not have authority to return this application at this stage.');
      return;
    }
    if (workflowBusyRef.current) return;
    workflowBusyRef.current = true;
    setIsWorkflowBusy(true);
    try {
      let targetStatus: ApplicationStatus = 'Returned';
      let successMessage = 'Application returned to client with notice.';
      let auditRemarks = `Notice of Discrepancy: ${trimmedNotice}`;
      let actionTitle = 'Returned to Client';

      if (app.status === 'ForIssuance' && tenantConfig.requireIssuanceApprovalChain === true) {
        const [res, err] = await applicationService.transitionIssuanceApproval(app.id, {
          action: 'ReturnForRevision',
          remarks: trimmedNotice,
        });
        if (err !== null) {
          const errMsg = typeof err === 'string' && err.trim().length > 0
            ? err.trim()
            : 'Please try again.';
          toast.error(`Failed to return issuance draft: ${errMsg}`);
          return;
        }
        await mutateApplications(app.id);
        setShowDecline(false);
        toast.success(res?.message || 'Issuance draft returned for revision.');
        onClose();
        return;
      }

      if (isEndorsedToMe && app.endorsedBy) {
        targetStatus = isForIssuance
          ? 'ForIssuance'
          : isPendingPayment
            ? 'PendingPayment'
            : isForAccountant
              ? (isReturnedForOp ? 'ReturnedForOp' : 'ForAccountant')
              : 'Evaluating';
        successMessage = `Application returned to ${app.endorsedBy}.`;
        auditRemarks = `Returned by ${officerName} to ${app.endorsedBy}: ${trimmedNotice}`;
        actionTitle = `Returned to ${app.endorsedBy}`;
      } else if (app.status === 'ForIssuance') {
        targetStatus = 'ReturnedForEvaluation';
        successMessage = 'Application returned for evaluation.';
        auditRemarks = `Returned by Issuance Officer to Evaluator: ${trimmedNotice}`;
        actionTitle = 'Returned for Evaluation';
      } else if (app.status === 'PendingPayment') {
        const chosenTarget: ReturnTargetDto = selectedReturnTarget ?? 'Accountant';
        const activeOpId =
          app.opsList?.find((o) => o.status === 'Billed' || o.status === 'Processing')?.id ||
          app.payment?.orderOfPaymentId ||
          app.opsList?.[0]?.id;

        if (activeOpId) {
          const [, opErr] = await applicationService.returnOp(activeOpId, {
            remarks: trimmedNotice,
            returnTo: chosenTarget,
          });
          if (opErr !== null) {
            const errMsg = typeof opErr === 'object' && opErr !== null && Reflect.has(opErr, 'message')
              ? String(Reflect.get(opErr, 'message'))
              : 'Please try again.';
            toast.error(`Failed to return Order of Payment: ${errMsg}`);
            return;
          }
          await mutateApplications(app.id);
          setShowDecline(false);
          toast.success(
            chosenTarget === 'Evaluator'
              ? 'Application returned for evaluation.'
              : 'Application returned for OP.'
          );
          onClose();
          return;
        }

        if (chosenTarget === 'Evaluator') {
          targetStatus = 'ReturnedForEvaluation';
          successMessage = 'Application returned for evaluation.';
          auditRemarks = `Order of Payment returned by Cashier to Evaluator: ${trimmedNotice}`;
          actionTitle = 'OP Returned to Evaluator';
        } else {
          targetStatus = 'ReturnedForOp';
          successMessage = 'Application returned for OP.';
          auditRemarks = `Order of Payment returned by Cashier to Accountant: ${trimmedNotice}`;
          actionTitle = 'OP Returned to Accountant';
        }
      } else if (isForAccountant) {
        const prevEvaluator = getApprovingEvaluator(app);
        targetStatus = 'ReturnedForEvaluation';
        successMessage = prevEvaluator
          ? `Application returned for evaluation (${prevEvaluator}).`
          : 'Application returned for evaluation.';
        auditRemarks = prevEvaluator
          ? `Returned by Accountant to ${prevEvaluator}: ${trimmedNotice}`
          : `Returned by Accountant to Evaluator: ${trimmedNotice}`;
        actionTitle = prevEvaluator
          ? `SOA Returned to ${prevEvaluator}`
          : 'SOA Returned to Evaluator';
      } else {
        targetStatus = 'Returned';
        successMessage = 'Application returned to client with notice.';
        auditRemarks = `Notice of Discrepancy: ${trimmedNotice}`;
        actionTitle = 'Returned to Client';
      }

      const targetSoaId = app.soaId || app.statementOfAccountId;
      if (isForAccountant && targetSoaId) {
        const [, soaErr] = await applicationService.returnSoa(targetSoaId, trimmedNotice);
        if (soaErr !== null) {
          const errMsg = typeof soaErr === 'object' && soaErr !== null && Reflect.has(soaErr, 'message')
            ? String(Reflect.get(soaErr, 'message'))
            : 'Please try again.';
          toast.error(`Failed to return SOA: ${errMsg}`);
          return;
        }
      } else {
        const [, err] = await applicationService.updateStatus(app.id, {
          status: targetStatus,
          action: actionTitle,
          staffName: officerName,
          staffRole: currentRole || 'Officer',
          remarks: auditRemarks,
        });
        if (err !== null) {
          const errMsg = typeof err === 'object' && err !== null && Reflect.has(err, 'message')
            ? String(Reflect.get(err, 'message'))
            : 'Please try again.';
          toast.error(`Failed to return application: ${errMsg}`);
          return;
        }
      }

      await mutateApplications(app.id);
      setShowDecline(false);
      toast.success(successMessage);
      onClose();
    } finally {
      workflowBusyRef.current = false;
      setIsWorkflowBusy(false);
    }
  };

  /** Endorse to a specific person/officer for review */
  const handleEndorse = async (submission: EndorsementSubmission) => {
    if (workflowBusyRef.current) return;
    workflowBusyRef.current = true;
    setIsWorkflowBusy(true);
    try {
      const { person, notes } = submission;
      const notesSuffix = notes && notes.trim().length > 0 ? ` Instructions: ${notes.trim()}` : '';
      const roleLabel = person.position || person.role || (isPendingPayment ? 'Cashier' : 'Evaluator');
      const remarks = `Application endorsed to ${person.name} (${roleLabel}) by ${officerName}.${notesSuffix}`;

      const targetStatus = isForIssuance
        ? 'ForIssuance'
        : isPendingPayment
          ? 'PendingPayment'
          : isForAccountant
            ? 'ForAccountant'
            : 'Evaluating';

      const [, err] = await applicationService.updateStatus(app.id, {
        status: targetStatus,
        action: `Endorsed to ${person.name}`,
        staffName: officerName,
        staffRole: currentRole || (isPendingPayment ? 'Cashier' : 'Evaluating Officer'),
        remarks,
      });
      if (err !== null) {
        toast.error('Failed to endorse application.');
        return;
      }
      await mutateApplications(app.id);
      setShowEndorse(false);
      toast.success(`Application endorsed to ${person.name}.`);
      onClose();
    } finally {
      workflowBusyRef.current = false;
      setIsWorkflowBusy(false);
    }
  };

  /** Admin-only direct approve (bypasses normal cycle) */
  const handleAdminDirectApprove = async (handoffRemarks?: string) => {
    if (workflowBusyRef.current) return;
    workflowBusyRef.current = true;
    setIsWorkflowBusy(true);
    try {
      const trimmedNote = (handoffRemarks ?? '').trim();
      const [, err] = await applicationService.updateStatus(app.id, {
        status: 'Approved',
        action: 'Directly Approved by Administrator',
        staffName: officerName,
        staffRole: 'Admin',
        remarks:
          trimmedNote.length > 0
            ? trimmedNote
            : 'Application directly approved by administrator.',
      });
      if (err !== null) { toast.error('Failed to approve application.'); return; }
      await mutateApplications(app.id);
      setShowApprove(false);
      toast.success('Application approved directly by administrator.');
      onClose();
    } finally {
      workflowBusyRef.current = false;
      setIsWorkflowBusy(false);
    }
  };

  // ── Contextual action bar state ─────────────────────────────────────────────
  const isBulkApp = (app.mode || '').toUpperCase() === 'BULK' || (app.applicantsList && app.applicantsList.length > 1);
  const uncompletedApplicantsCount = app.applicantsList?.filter(a => a.status === 'Incomplete').length ?? 0;
  const endorsementApplicantsCount = app.applicantsList?.filter(a => a.status === 'ForEndorsement').length ?? 0;
  const eligibleApplicantsCount = app.applicantsList && app.applicantsList.length > 0
    ? app.applicantsList.filter(a => a.status !== 'Incomplete' && a.status !== 'ForEndorsement').length
    : 1;
  const hasIncompleteApplicants = isBulkApp
    ? uncompletedApplicantsCount > 0 || endorsementApplicantsCount > 0
    : false;
  const allApplicantsIncomplete = isBulkApp
    ? eligibleApplicantsCount === 0
    : false;

  /** Start evaluation button for Submitted applications */
  const showStartEvalBtn = isSubmitted && !isEndorsedAwayFromMe && canEvaluateApplication && canSelfTakeEval;
  const isPaymentSubmitted = hasClientSubmittedPayment(app);
  const canActAsAccountant = currentRole === 'Accountant' || canApproveAsAccountant || isAdmin;
  const canActAsCashier = currentRole === 'Cashier' || canVerifyCashier || isAdmin;
  const canActAsReleasing = canIssueDocument || isEvaluatorOrSupervisorRole(currentRole) || isAdmin;
  const requireIssuanceApprovalChain = tenantConfig.requireIssuanceApprovalChain === true;
  const returnToEvaluatorAfterRdApproval = tenantConfig.returnToEvaluatorAfterRdApproval !== false;
  const isIssuanceChainActive = isForIssuance && requireIssuanceApprovalChain;
  const currentIssuanceStage = resolveIssuanceApprovalStage(app);
  const issuanceStageBadge = getIssuanceStageBadge(currentIssuanceStage);
  const canActAsIssuanceParticipant =
    canActAsReleasing ||
    isChiefEodRole(currentRole, user?.roles) ||
    isRegionalDirectorRole(currentRole, user?.roles) ||
    canApprove ||
    isAdmin;
  const issuanceAction = resolveIssuanceAction({
    requireChain: requireIssuanceApprovalChain,
    stage: currentIssuanceStage,
    role: currentRole,
    userRoles: user?.roles,
    isAdmin,
    canIssueOrEvaluate: canActAsReleasing,
    canApproveApplication: canApprove,
  });

  /** Claim button for unclaimed stages */
  const showClaimBtn = !isEndorsedAwayFromMe && !isStageClaimedByOther && (
    showStartEvalBtn ||
    ((isEvaluating || isReturned) && isStageUnclaimed && canEvaluateApplication && canSelfTakeEval) ||
    (isForAccountant && isStageUnclaimed && canActAsAccountant) ||
    (isPendingPayment && isStageUnclaimed && canActAsCashier)
  );

  /** Show Cashier-specific payment verify button */
  const showCashierBtn = isPendingPayment && !isEndorsedAwayFromMe && canActAsCashier && isStageClaimedByMe;
  /** Show Accountant-specific SOA approve button */
  const showAccountantBtn = isForAccountant && !isEndorsedAwayFromMe && canActAsAccountant && isStageClaimedByMe;
  /** Show Issuing Officer document issue button (Available to all regional Evaluators, Chief of EOD, Regional Director, and Admin) */
  const showIssueBtn = isIssuanceChainActive
    ? canActAsIssuanceParticipant
    : (isForIssuance && !isEndorsedAwayFromMe && canActAsReleasing);
  /** Show Legal/Evaluator complete button for Requests and Complaints (non-revenue statutory cases) */
  const showLegalResolveBtn = (isEvaluating || isReturnedForEvaluation) && isStageClaimedByMe && !isEndorsedAwayFromMe && isComplaintOrRequest && (canActAsLegal || isEvaluatorOrSupervisorRole(currentRole) || isAdmin);
  /** Show Evaluator forward-to-accountant button (Only if actively evaluating or returned for evaluation, not while waiting on client resubmission) */
  const showForwardBtn = (isEvaluating || isReturnedForEvaluation) && isStageClaimedByMe && !isEndorsedAwayFromMe && !isComplaintOrRequest;
  const isAssessmentOnly = Boolean(app.isAssessmentOnly || app.intent === 'AssessmentOnly');

  const hasSoa = (app.soaItems && app.soaItems.length > 0) || (app.totalAmountDue !== undefined && app.totalAmountDue > 0);

  let approveButtonLabel = 'Approve';
  let approveButtonIcon: 'check-circle' | 'credit-card' | 'play-circle' = 'check-circle';

  if (showClaimBtn) {
    approveButtonLabel = showStartEvalBtn
      ? (isComplaintOrRequest ? 'Start Review' : 'Start Evaluation')
      : isReturned
        ? (isComplaintOrRequest ? 'Resume Review' : 'Resume Evaluation')
        : 'Take Application';
    approveButtonIcon = 'play-circle';
  } else if (showLegalResolveBtn) {
    approveButtonLabel = 'Resolve & Complete';
    approveButtonIcon = 'check-circle';
  } else if (showCashierBtn) {
    approveButtonLabel = isPaymentSubmitted ? 'Verify & Issue OR' : 'Issue Official Receipt';
    approveButtonIcon = 'credit-card';
  } else if (showAccountantBtn) {
    if (!hasPreviewedOp) {
      approveButtonLabel = 'Preview OP';
      approveButtonIcon = 'play-circle';
    } else {
      approveButtonLabel = 'Approve & Issue OP';
      approveButtonIcon = 'check-circle';
    }
  } else if (showIssueBtn) {
    approveButtonLabel = issuanceAction.label;
    approveButtonIcon = 'check-circle';
  } else if (showForwardBtn) {
    if (!hasSoa) {
      approveButtonLabel = isAssessmentOnly ? 'Generate Assessment SOA' : 'Generate SOA';
      approveButtonIcon = 'play-circle';
    } else {
      approveButtonLabel = isAssessmentOnly ? 'Approve & Release SOA' : 'Approve & Forward';
      approveButtonIcon = 'check-circle';
    }
  }

  // Primary action button (Approve / Start Evaluation / Take Application / Verify Payment / Approve SOA / Issue Document / Resolve Complaint)
  const canApproveAction =
    (isIssuanceChainActive && showIssueBtn && issuanceAction.canAct) ||
    (!isIssuanceChainActive && !isEndorsedAwayFromMe && (
      (isForIssuance && canActAsReleasing) ||
      (!isStageClaimedByOther && (showClaimBtn || showLegalResolveBtn || showCashierBtn || showAccountantBtn || showForwardBtn || showIssueBtn))
    ));

  // Return button: Enabled for authorized officers reviewing an application across workflow stages.
  // Enforces the rule: "No one can transact an application without taking/claiming it first".
  // The Return button is ONLY enabled once the officer has claimed authority (or started evaluation).
  // On unclaimed applications (showClaimBtn is true), only Start Evaluation / Take Application is enabled.
  const canReturnIssuanceInChain =
    isIssuanceChainActive &&
    (issuanceAction.mode === 'chief_review' || issuanceAction.mode === 'rd_review');

  const canDeclineAction = isIssuanceChainActive
    ? canReturnIssuanceInChain
    : (!isEndorsedAwayFromMe && !isReturnedToClient && (
        (isForIssuance && canActAsReleasing) ||
        (!isStageClaimedByOther && !showClaimBtn && (
          ((isEvaluating || isReturnedForEvaluation) && isStageClaimedByMe) ||
          (isForAccountant && canActAsAccountant && isStageClaimedByMe) ||
          (isPendingPayment && canActAsCashier && isStageClaimedByMe)
        ))
      ));

  const showReturnBtn = isIssuanceChainActive
    ? canReturnIssuanceInChain && app.queueTab !== "history"
    : (canDecline &&
       !isEndorsedAwayFromMe &&
       app.queueTab !== "history" &&
       (canDeclineAction || showClaimBtn) &&
       ((isForIssuance && canActAsReleasing) || !isStageClaimedByOther));
  const isReturnDisabled = !canDeclineAction;

  // Endorse button: Available when actively evaluating, or when Cashier is reviewing in PendingPayment
  const canEndorseAction =
    canEndorse &&
    !isEndorsedAwayFromMe &&
    !isStageClaimedByOther &&
    (
      isActivelyEvaluating ||
      (isPendingPayment && canActAsCashier && isStageClaimedByMe)
    );

  // Release button: Enabled when application is claimed by current user, or for admin
  const canReleaseApplication = !isEndorsedAwayFromMe && app.queueTab !== "history" && (
    (isForAccountant && canActAsAccountant && isStageClaimedByMe) ||
    (isPendingPayment && canActAsCashier && isStageClaimedByMe) ||
    ((isEvaluating || isReturned) && canEvaluateApplication && isStageClaimedByMe) ||
    (isAdmin && (isStageClaimedByMe || isStageClaimedByOther))
  );

  const stageLabel = isForAccountant
    ? 'financial review'
    : isPendingPayment
      ? 'payment verification'
      : isForIssuance
        ? 'document issuance'
        : 'evaluation';

  const handlePrimaryAction = () => {
    if (showClaimBtn) {
      void handleClaimAuthority();
    } else if (showLegalResolveBtn) {
      setShowApprove(true);
    } else if (showCashierBtn) {
      setShowCashier(true);
    } else if (showIssueBtn) {
      setShowIssueDoc(true);
    } else if (showForwardBtn) {
      if (!hasSoa) {
        toast.info("Please generate SOA to approve evaluation.");
        setInnerTab("soa");
        setShowGenerateSoa(true);
        return;
      }
      setShowApprove(true);
    } else if (showAccountantBtn) {
      if (!hasPreviewedOp) {
        toast.info("Please preview Order of Payment first before approving.");
        setHasPreviewedOp(true);
        handlePreviewReport('op');
        return;
      }
      setShowApprove(true);
    } else {
      setShowApprove(true);
    }
  };

  return (
    <Animated.View style={[sc.panel, { backgroundColor: isDark ? colors.neutral[800] : COLORS.neutral.white, opacity: fadeAnim }]}>
      {/* Tab Bar */}
      <View style={[sc.tabBarWrapper, { borderBottomColor: isDark ? colors.neutral[700] : colors.neutral[200], backgroundColor: isDark ? colors.neutral[800] : COLORS.neutral.white }]}>
        {isNarrow ? (
          <>
            <ScrollView ref={tabScrollRef} horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={sc.tabScrollContent} style={sc.tabScroll}>
              {INNER_TABS.map((tab) => {
                const isActive = innerTab === tab.key;
                return (
                  <Pressable key={tab.key} style={sc.tabItem} onPress={() => setInnerTab(tab.key)}>
                    <Lucide name={tab.icon} size={13} color={isActive ? (isDark ? colors.brand[500] : COLORS.brand[700]) : (isDark ? colors.neutral[500] : COLORS.neutral[400])} />
                    <Text style={[sc.tabText, { color: isActive ? (isDark ? colors.brand[500] : COLORS.brand[700]) : (isDark ? colors.neutral[400] : COLORS.neutral[500]) }]}>{tab.label}</Text>
                    {isActive && <View style={[sc.tabUnderline, { backgroundColor: isDark ? colors.brand[500] : colors.brand[700] }]} />}
                  </Pressable>
                );
              })}
            </ScrollView>
            <View style={[sc.tabActionsRow, { borderTopColor: isDark ? colors.neutral[700] : colors.neutral[100] }]}>
              <Pressable
                style={[sc.iconBtn, Platform.select({ web: { cursor: "pointer" } })]}
                onPress={() => setShowLicenseVerify(true)}
                accessibilityLabel="Verify License or Permit"
              >
                <Lucide name="shield" size={14} color={isDark ? colors.brand[400] : colors.brand.primary} />
              </Pressable>
              <Pressable
                style={[sc.iconBtn, Platform.select({ web: { cursor: "pointer" } as object })]}
                onPress={() => handlePrintAccountableForm()}
                accessibilityLabel="Print Document or Accountable Form"
              >
                <Lucide name="printer" size={14} color={isDark ? colors.neutral[400] : colors.neutral[500]} />
              </Pressable>
              <View style={sc.tabSpacer} />
              {onCollapse !== undefined && (
                <Pressable style={[sc.iconBtn, Platform.select({ web: { cursor: "pointer" } as object })]} onPress={onCollapse}>
                  <Lucide name={isCollapsed ? "minimize-2" : "maximize-2"} size={14} color={isDark ? colors.neutral[400] : colors.neutral[500]} />
                </Pressable>
              )}
              <Pressable style={[sc.iconBtn, Platform.select({ web: { cursor: "pointer" } as object })]} onPress={handleCloseAnimated}>
                <Lucide name="x" size={16} color={isDark ? colors.neutral[400] : colors.neutral[500]} />
              </Pressable>
            </View>
          </>
        ) : (
          <View style={sc.tabBar}>
            {INNER_TABS.map((tab) => {
              const isActive = innerTab === tab.key;
              return (
                <Pressable key={tab.key} style={sc.tabItem} onPress={() => setInnerTab(tab.key)}>
                  <Lucide name={tab.icon} size={13} color={isActive ? (isDark ? colors.brand[500] : COLORS.brand[700]) : (isDark ? colors.neutral[500] : COLORS.neutral[400])} />
                  <Text style={[sc.tabText, { color: isActive ? (isDark ? colors.brand[500] : COLORS.brand[700]) : (isDark ? colors.neutral[400] : COLORS.neutral[500]) }]}>{tab.label}</Text>
                  {isActive && <View style={[sc.tabUnderline, { backgroundColor: isDark ? colors.brand[500] : colors.brand[700] }]} />}
                </Pressable>
              );
            })}
            <View style={sc.tabSpacer} />
            <Pressable
              style={[sc.iconBtn, { marginRight: 4 }, Platform.select({ web: { cursor: "pointer" } })]}
              onPress={() => setShowLicenseVerify(true)}
              accessibilityLabel="Verify License or Permit"
            >
              <Lucide name="shield" size={14} color={isDark ? colors.brand[400] : colors.brand.primary} />
            </Pressable>
            <Pressable
              style={[sc.iconBtn, { marginRight: 4 }, Platform.select({ web: { cursor: "pointer" } as object })]}
              onPress={() => handlePrintAccountableForm()}
              accessibilityLabel="Print Document or Accountable Form"
            >
              <Lucide name="printer" size={14} color={isDark ? colors.neutral[400] : colors.neutral[500]} />
            </Pressable>
            {onCollapse !== undefined && (
              <Pressable style={[sc.iconBtn, Platform.select({ web: { cursor: "pointer" } as object })]} onPress={onCollapse}>
                <Lucide name={isCollapsed ? "minimize-2" : "maximize-2"} size={14} color={isDark ? colors.neutral[400] : colors.neutral[500]} />
              </Pressable>
            )}
            <Pressable style={[sc.iconBtn, Platform.select({ web: { cursor: "pointer" } as object })]} onPress={handleCloseAnimated}>
              <Lucide name="x" size={16} color={isDark ? colors.neutral[400] : colors.neutral[500]} />
            </Pressable>
          </View>
        )}
      </View>

      {/* Endorsed away banner */}
      {isEndorsedAwayFromMe && !isIssuanceChainActive && (
        <View style={[sc.endorsedBanner, { backgroundColor: isDark ? '#1E1B4B' : '#EEF2FF', borderBottomColor: isDark ? '#4338CA' : '#C7D2FE' }]}>
          <Lucide name="share-2" size={14} color={isDark ? '#A5B4FC' : '#4F46E5'} />
          <Text style={[sc.endorsedText, { color: isDark ? '#E0E7FF' : '#3730A3' }]}>
            Endorsed to <Text style={{ fontWeight: '700' }}>{app.endorsedTo}</Text>{app.endorsedBy ? ` by ${app.endorsedBy}` : ''}.
          </Text>
        </View>
      )}

      {/* Endorsed to me banner */}
      {isEndorsedToMe && !isIssuanceChainActive && (
        <View style={[sc.endorsedBanner, { backgroundColor: isDark ? '#14532D' : '#F0FDF4', borderBottomColor: isDark ? '#15803D' : '#BBF7D0' }]}>
          <Lucide name="share-2" size={14} color={isDark ? '#4ADE80' : '#16A34A'} />
          <Text style={[sc.endorsedText, { color: isDark ? '#DCFCE7' : '#14532D' }]}>
            Endorsed to you{app.endorsedBy ? ` by ${app.endorsedBy}` : ''}{isPendingPayment ? ' for payment verification.' : ' for evaluation.'}
          </Text>
        </View>
      )}

      {/* Ready for document release / Post-payment issuance approval banner for ForIssuance */}
      {isIssuanceChainActive ? (
        <View
          style={[
            sc.endorsedBanner,
            {
              backgroundColor: isDark ? '#0F172A' : '#EFF6FF',
              borderBottomColor: isDark ? '#334155' : '#BFDBFE',
              flexDirection: 'row',
              flexWrap: 'wrap',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
            },
          ]}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1, minWidth: 200 }}>
            <View
              style={{
                paddingHorizontal: 8,
                paddingVertical: 2,
                borderRadius: 999,
                backgroundColor: issuanceStageBadge.bg,
              }}
            >
              <Text style={{ fontSize: 10.5, fontWeight: '700', color: issuanceStageBadge.text }}>
                {issuanceStageBadge.shortLabel}
              </Text>
            </View>
            <Text style={[sc.endorsedText, { color: isDark ? '#E2E8F0' : '#1E3A8A', flex: 1 }]}>
              {issuanceStageBadge.label}
              {app.issuanceEndorsedToName ? ` • ${app.issuanceEndorsedToName}` : ''}
              {app.issuanceReturnRemarks ? ` • Returned: ${app.issuanceReturnRemarks}` : ''}
            </Text>
          </View>
          {canActAsIssuanceParticipant && !issuanceAction.canAct && (
            <Pressable
              onPress={() => setShowIssueDoc(true)}
              style={{
                paddingHorizontal: 10,
                paddingVertical: 4,
                borderRadius: RADIUS.button,
                borderWidth: 1,
                borderColor: isDark ? '#60A5FA' : '#2563EB',
              }}
            >
              <Text style={{ fontSize: 11.5, fontWeight: '600', color: isDark ? '#93C5FD' : '#1D4ED8' }}>
                View Draft
              </Text>
            </Pressable>
          )}
        </View>
      ) : (
        !isEndorsedAwayFromMe && isForIssuance && canActAsReleasing && (
          <View style={[sc.endorsedBanner, { backgroundColor: isDark ? '#064E3B' : '#ECFDF5', borderBottomColor: isDark ? '#047857' : '#A7F3D0' }]}>
            <Lucide name="award" size={14} color={isDark ? '#6EE7B7' : '#059669'} />
            <Text style={[sc.endorsedText, { color: isDark ? '#D1FAE5' : '#065F46' }]}>
              Application is verified and awaiting release. Click <Text style={{ fontWeight: '700' }}>"Release Document"</Text> to generate control numbers and issue document.
            </Text>
          </View>
        )
      )}

      {/* Under Review by another officer banner */}
      {!isEndorsedAwayFromMe && !isEndorsedToMe && !isForIssuance && (isEvaluatedByOther || isStageClaimedByOther) && (
        <View style={[sc.lockedBanner, { backgroundColor: isDark ? '#3E2415' : '#FEF3C7', borderBottomColor: isDark ? '#B45309' : '#F59E0B', flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center' }]}>
          <Lucide name="user-check" size={14} color={isDark ? '#FBBF24' : '#D97706'} />
          <Text style={[sc.lockedText, { color: isDark ? '#FDE68A' : '#92400E', flex: 1, minWidth: 160 }]}>
            Under {isForAccountant ? 'financial review' : isPendingPayment ? 'payment processing' : 'evaluation'} by{' '}
            <Text style={{ fontWeight: '700' }}>{currentStageOfficer || evaluatingOfficer || 'another officer'}</Text>.
          </Text>
          {isAdmin && (
            <Pressable
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 4,
                paddingHorizontal: 10,
                paddingVertical: 5,
                borderRadius: RADIUS.button,
                backgroundColor: isDark ? '#78350F' : '#FEF3C7',
                borderWidth: 1,
                borderColor: isDark ? '#D97706' : '#F59E0B',
              }}
              onPress={() => setShowReleaseModal(true)}
            >
              <Lucide name="unlock" size={12} color={isDark ? '#FDE68A' : '#92400E'} />
              <Text style={{ fontSize: 12, fontWeight: '600', color: isDark ? '#FDE68A' : '#92400E' }}>
                Admin Release
              </Text>
            </Pressable>
          )}
        </View>
      )}

      {/* Claimed by me banner */}
      {!isEndorsedAwayFromMe && isStageClaimedByMe && !isForIssuance && app.queueTab !== 'history' && (
        <View style={[sc.endorsedBanner, { backgroundColor: isDark ? '#064E3B' : '#ECFDF5', borderBottomColor: isDark ? '#047857' : '#A7F3D0', flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center' }]}>
          <Lucide name="check-circle" size={14} color={isDark ? '#6EE7B7' : '#059669'} />
          <Text style={[sc.endorsedText, { color: isDark ? '#D1FAE5' : '#065F46', flex: 1, minWidth: 160 }]}>
            You have claimed authority for {isForAccountant ? 'financial review' : isPendingPayment ? 'payment verification' : 'evaluation'}.
          </Text>
        </View>
      )}

      {/* Awaiting evaluation or authority claim banner for applications in queue */}
      {!isEndorsedAwayFromMe && isStageUnclaimed && !isForIssuance && (showClaimBtn || !isEndorsementOnlyRole) && (
        <View style={[sc.endorsedBanner, { backgroundColor: isDark ? '#1E293B' : '#EFF6FF', borderBottomColor: isDark ? '#334155' : '#BFDBFE' }]}>
          <Lucide name="play-circle" size={14} color={isDark ? '#93C5FD' : '#2563EB'} />
          <Text style={[sc.endorsedText, { color: isDark ? '#DBEAFE' : '#1E40AF' }]}>
            {showClaimBtn ? (
              <>
                Application is in queue. Click <Text style={{ fontWeight: '700' }}>{showStartEvalBtn ? '"Start Evaluation"' : '"Take Application"'}</Text> to claim authority and begin {isForAccountant ? 'financial review' : isPendingPayment ? 'payment verification' : 'evaluation'}.
              </>
            ) : (
              <>
                Application is in queue awaiting {isForAccountant ? 'financial review by Accountant' : isPendingPayment ? 'payment verification by Cashier' : 'evaluation by an Evaluator'}.
              </>
            )}
          </Text>
        </View>
      )}

      {/* Read-only banner */}
      {!isEndorsementOnlyRole && !isEditable && !isEndorsedAwayFromMe && !isStageUnclaimed && !isEvaluatedByOther && !isStageClaimedByOther && app.queueTab === 'history' && (
        <View style={[sc.readOnlyBanner, { backgroundColor: colors.brand.yellowLight }]}>
          <Lucide name="lock" size={12} color={isDark ? colors.neutral[400] : colors.neutral[500]} />
          <Text style={[sc.readOnlyText, { color: COLORS.semantic.warningText }]}>
            Read-only (Processed / History)
          </Text>
        </View>
      )}

      {/* Returned application notice banner */}
      {isReturnedToClient && (
        <View style={[sc.lockedBanner, { backgroundColor: isDark ? '#3F1A1A' : '#FEF2F2', borderBottomColor: isDark ? '#991B1B' : '#F87171' }]}>
          <Lucide name="rotate-ccw" size={14} color={isDark ? '#F87171' : '#DC2626'} />
          <Text style={[sc.lockedText, { color: isDark ? '#FECACA' : '#991B1B' }]}>
            Returned to Client: <Text style={{ fontWeight: '700' }}>{app.note || 'Awaiting applicant update and resubmission.'}</Text>
          </Text>
        </View>
      )}
      {isReturnedForEvaluation && (
        <View style={[sc.lockedBanner, { backgroundColor: isDark ? '#451A03' : '#FFFBEB', borderBottomColor: isDark ? '#B45309' : '#F59E0B' }]}>
          <Lucide name="rotate-ccw" size={14} color={isDark ? '#FBBF24' : '#D97706'} />
          <Text style={[sc.lockedText, { color: isDark ? '#FDE68A' : '#92400E' }]}>
            Returned for Evaluation: <Text style={{ fontWeight: '700' }}>{app.note || 'Returned for re-evaluation and SOA revision.'}</Text>
          </Text>
        </View>
      )}
      {isReturnedForOp && (
        <View style={[sc.lockedBanner, { backgroundColor: isDark ? '#2E1065' : '#F5F3FF', borderBottomColor: isDark ? '#7C3AED' : '#C4B5FD' }]}>
          <Lucide name="rotate-ccw" size={14} color={isDark ? '#C4B5FD' : '#7C3AED'} />
          <Text style={[sc.lockedText, { color: isDark ? '#EDE9FE' : '#5B21B6' }]}>
            Returned for OP: <Text style={{ fontWeight: '700' }}>{app.note || 'Returned by Cashier for Order of Payment revision.'}</Text>
          </Text>
        </View>
      )}

      {/* Applicant resubmitted updated application banner */}
      {isResubmittedToEvaluator && (
        <View style={[sc.endorsedBanner, { backgroundColor: isDark ? '#1E3A8A' : '#EFF6FF', borderBottomColor: isDark ? '#3B82F6' : '#93C5FD' }]}>
          <Lucide name="refresh-cw" size={14} color={isDark ? '#93C5FD' : '#2563EB'} />
          <Text style={[sc.endorsedText, { color: isDark ? '#DBEAFE' : '#1E40AF' }]}>
            <Text style={{ fontWeight: '700' }}>Applicant Resubmitted Updated Application:</Text> The applicant has updated the form/requirements. Your evaluation ownership is retained — you may continue your evaluation directly.
          </Text>
        </View>
      )}

      {/* Previous Officer Handoff Note Banner (internal staff only) */}
      {!isReturnedToClient &&
        app.latestOfficerHandoff !== null &&
        app.latestOfficerHandoff !== undefined &&
        !((isReturnedForEvaluation || isReturnedForOp) &&
          (app.latestOfficerHandoff.remarks ?? '').trim() === (app.note ?? '').trim()) && (
          <PreviousOfficerNoteBanner handoff={app.latestOfficerHandoff} />
        )}

      {/* Tab Content */}
      {innerTab === "details" && (
        <ApplicationDetailsTab
          key={app.id}
          app={app}
          isEditable={isEditable}
          canAmendServiceNotes={
            isAdmin ||
            /chief|director|\brd\b|super\s*admin/i.test(currentRole || '')
          }
          updateApplication={updateApplication}
          selectedApplicantIndex={selectedApplicantIndex}
          onSelectApplicantIndex={(idx) => setSelectedApplicantIndex(idx)}
          onInspectApplicant={(idx) => { setSelectedApplicantIndex(idx); setInnerTab("applicant-record"); }}
          onPreviewFile={handlePreviewFile}
          onPrintAccountableForm={handlePrintAccountableForm}
        />
      )}
      {innerTab === "applicant-record" && (
        <ApplicantRecordTab
          key={app.id}
          app={app}
          selectedApplicantIndex={selectedApplicantIndex}
          onSelectApplicantIndex={(idx) => setSelectedApplicantIndex(idx)}
          updateApplication={updateApplication}
          isEditable={isEditable}
          onPreviewFile={handlePreviewFile}
        />
      )}
      {innerTab === "soa" && (
        <SoaPaymentTab
          key={app.id}
          app={app}
          isEditable={isEditable}
          updateApplication={updateApplication}
          onOpenGenerateSoa={() => setShowGenerateSoa(true)}
          onPreviewReport={handlePreviewReport}
        />
      )}

      {/* ── Bottom Action Bar ── */}
      <WorkflowActionBar
        isEditable={isEditable}
        isDark={isDark}
        colors={colors}
        canApprove={canApproveAction}
        canDecline={showReturnBtn}
        canEndorse={canEndorseAction}
        canRelease={canReleaseApplication}
        isApproveDisabled={
          (showForwardBtn && (!hasSoa ? allApplicantsIncomplete : hasIncompleteApplicants))
        }
        isReturnDisabled={isReturnDisabled}
        isLoading={isWorkflowBusy}
        approveLabel={approveButtonLabel}
        approveIcon={approveButtonIcon}
        isCompleted={app.status === 'Completed' || app.status === 'Approved' || app.queueTab === 'history'}
        onApprove={handlePrimaryAction}
        onReturn={() => setShowDecline(true)}
        onEndorse={() => setShowEndorse(true)}
        onRelease={() => setShowReleaseModal(true)}
        onPrintAccountableForm={() => handlePrintAccountableForm()}
        onPrintSoa={() => handlePreviewReport('soa')}
        onPreviewOp={(isForAccountant || showAccountantBtn) && (hasPreviewedOp || !showAccountantBtn) ? () => handlePreviewReport('op') : undefined}
        onPreviewOr={(isPendingPayment || showCashierBtn) ? () => handlePreviewReport('or') : undefined}
      />

      {/* ── Modals ── */}
      <CustomDocPreviewModal
        previewCustomDoc={previewCustomDoc}
        onClose={handleClosePreviewDoc}
        onSaveEditedImage={canEditAttachmentImage && !showClaimBtn ? handleSaveEditedPreviewDoc : undefined}
        allowEditImage={canEditAttachmentImage && !showClaimBtn}
      />

      {/* ApproveModal is reused for evaluation and accountant approval */}
      <ApproveModal
        visible={showApprove}
        applicantName={app.applicant}
        title={
          showAccountantBtn
            ? "Approve Application & Issue Order of Payment"
            : showLegalResolveBtn
              ? "Resolve & Complete Application"
              : showForwardBtn
                ? (isAssessmentOnly ? "Approve Assessment & Release Statement of Account" : "Approve Evaluation & Forward to Accountant")
                : "Approve Application"
        }
        confirmText={
          showAccountantBtn
            ? "Approve & Issue OP"
            : showLegalResolveBtn
              ? "Complete Application"
              : showForwardBtn
                ? (isAssessmentOnly ? "Approve & Release SOA" : "Approve & Forward")
                : "Approve"
        }
        subtitleText={
          showAccountantBtn
            ? `Confirm financial review and issue official Order of Payment for ${app.applicant}.`
            : showLegalResolveBtn
              ? `Mark application/complaint for ${app.applicant} as officially resolved and completed? Non-revenue statutory applications do not require accountant or cashier processing.`
              : showForwardBtn
                ? (isAssessmentOnly
                    ? `Confirm fee assessment for ${app.applicant} and release official Statement of Account (SOA). This completes the assessment process.`
                    : `Approve application requirements and SOA fee calculations for ${app.applicant}, then forward to Accountant.`)
                : undefined
        }
        isLoading={isWorkflowBusy}
        onConfirm={
          showCashierBtn ? () => { /* handled by CashierModal */ } :
          showAccountantBtn ? handleAccountantApprove :
          showLegalResolveBtn ? handleCompleteComplaint :
          showForwardBtn ? (isAssessmentOnly ? handleApproveAssessmentSoa : handleForwardToAccountant) :
          isAdmin ? handleAdminDirectApprove :
          (isAssessmentOnly ? handleApproveAssessmentSoa : handleForwardToAccountant)
        }
        onCancel={() => { if (!isWorkflowBusy) setShowApprove(false); }}
      />
      <DeclineModal
        visible={showDecline}
        applicantName={app.applicant}
        title={
          isEndorsedToMe && app.endorsedBy
            ? `Return to ${app.endorsedBy}`
            : app.status === 'PendingPayment'
              ? 'Return Order of Payment'
              : isForAccountant
                ? 'Return for Evaluation'
                : 'Return to Client'
        }
        confirmText="Confirm Return"
        reasonLabel={
          isEndorsedToMe && app.endorsedBy
            ? `Reason`
            : app.status === 'PendingPayment'
              ? 'Reason'
              : isForAccountant
                ? 'Reason'
                : 'Notice of Discrepancy'
        }
        placeholder={
          isEndorsedToMe && app.endorsedBy
            ? `Describe findings or remarks for ${app.endorsedBy}...`
            : app.status === 'PendingPayment'
              ? 'Describe the OP or fee discrepancy...'
              : isForAccountant
                ? 'Describe findings or SOA corrections needed...'
                : 'Describe the discrepancy for the applicant...'
        }
        returnTargetOptions={
          !isEndorsedToMe && app.status === 'PendingPayment'
            ? ([
                { value: 'Accountant', label: 'Accountant', statusLabel: 'Returned for OP' },
                { value: 'Evaluator', label: 'Evaluator', statusLabel: 'Returned for Evaluation' },
              ] satisfies DeclineReturnTargetOption[])
            : undefined
        }
        defaultReturnTarget="Accountant"
        onConfirm={handleDecline}
        onCancel={() => setShowDecline(false)}
      />
      <EndorseModal
        visible={showEndorse}
        applicantName={app.applicant}
        tenantId={app.tenantId}
        appliedFieldOffice={app.office || (app.assignedTo?.toLowerCase().includes('office') ? app.assignedTo : undefined)}
        onConfirm={handleEndorse}
        onCancel={() => setShowEndorse(false)}
      />
      <IssueReceiptModal
        visible={showCashier}
        tenantId={app.tenantId || user?.tenantId || ''}
        nextOr={nextOr}
        pendingPayment={pendingPaymentPayload}
        onClose={() => setShowCashier(false)}
        onSuccess={handleCashierReceiptSuccess}
      />
      {showIssueDoc && (
        <IssueDocumentModal
          visible={showIssueDoc}
          app={app}
          currentOfficerName={officerName}
          requireIssuanceApprovalChain={requireIssuanceApprovalChain}
          returnToEvaluatorAfterRdApproval={returnToEvaluatorAfterRdApproval}
          currentRole={currentRole}
          currentUserRoles={user?.roles}
          isAdmin={isAdmin}
          canApproveApplication={canApprove}
          onClose={() => setShowIssueDoc(false)}
          onSuccess={async (keepOpenForPrint?: boolean) => {
            await mutateApplications(app.id);
            if (!keepOpenForPrint) {
              setShowIssueDoc(false);
              onClose();
            }
          }}
        />
      )}
      {showLicenseVerify && (
        <LicenseVerificationModal
          visible={showLicenseVerify}
          initialQuery={licenseVerifyContext.initialQuery}
          compareContext={licenseVerifyContext.compareContext}
          onClose={() => setShowLicenseVerify(false)}
        />
      )}
      {showGenerateSoa && (
        <GenerateSoaModal
          visible={showGenerateSoa}
          app={app}
          onClose={() => setShowGenerateSoa(false)}
          onSuccess={() => {
            setInnerTab("soa");
          }}
        />
      )}
      {showReportPreview && (
        <SoaReportPreviewModal
          visible={showReportPreview}
          app={app}
          initialDocType={reportPreviewInitialDoc}
          onClose={() => setShowReportPreview(false)}
          onOpenGenerateSoa={() => setShowGenerateSoa(true)}
          updateApplication={updateApplication}
          onApproveOp={showAccountantBtn ? () => {
            setHasPreviewedOp(true);
            setShowApprove(true);
          } : undefined}
        />
      )}
      {showIssuedPrintModal && (
        <IssuedDocumentPrintModal
          visible={showIssuedPrintModal}
          app={app}
          initialOptions={issuedPrintInitialOptions}
          onClose={() => setShowIssuedPrintModal(false)}
        />
      )}
      <ReleaseApplicationModal
        visible={showReleaseModal}
        applicationNumber={app.applicationNumber || app.referenceNumber || app.id.slice(0, 8).toUpperCase()}
        stageLabel={stageLabel}
        isOtherOfficer={isStageClaimedByOther && isAdmin}
        officerName={currentStageOfficer || evaluatingOfficer}
        isLoading={isWorkflowBusy}
        onConfirm={handleReleaseApplication}
        onCancel={() => { if (!isWorkflowBusy) setShowReleaseModal(false); }}
      />
    </Animated.View>
  );
}

// ── Unified WorkflowActionBar sub-component ───────────────────────────────────

interface WorkflowActionBarProps {
  isEditable: boolean;
  isDark: boolean;
  colors: ReturnType<typeof import('@edge/ui').useTheme>['colors'];
  canApprove: boolean;
  canDecline: boolean;
  canEndorse: boolean;
  canRelease?: boolean;
  isApproveDisabled: boolean;
  isReturnDisabled?: boolean;
  isLoading?: boolean;
  approveLabel: string;
  approveIcon: 'check-circle' | 'credit-card' | 'play-circle';
  isCompleted?: boolean;
  onApprove: () => void;
  onReturn: () => void;
  onEndorse: () => void;
  onRelease?: () => void;
  onPrintAccountableForm?: () => void;
  onPrintSoa?: () => void;
  onPreviewOp?: () => void;
  onPreviewOr?: () => void;
}

function WorkflowActionBar({
  isEditable,
  isDark,
  colors,
  canApprove,
  canDecline,
  canEndorse,
  canRelease = false,
  isApproveDisabled,
  isReturnDisabled = false,
  isLoading = false,
  approveLabel,
  approveIcon,
  isCompleted = false,
  onApprove,
  onReturn,
  onEndorse,
  onRelease,
  onPrintAccountableForm,
  onPrintSoa,
  onPreviewOp,
  onPreviewOr,
}: WorkflowActionBarProps) {
  const { width } = useWindowDimensions();
  const isCompactMobile = width < 520;
  const primaryGreen = isDark ? '#166534' : '#15803D';
  const primaryBlue = isDark ? colors.brand[600] : colors.brand[700];
  const primaryColor = approveIcon === 'credit-card' ? primaryBlue : primaryGreen;
  const disabledBg = isDark ? '#1E293B' : '#E2E8F0';
  const disabledText = isDark ? '#64748B' : '#94A3B8';
  const disabledBorder = isDark ? '#334155' : '#CBD5E1';
  const outlineBg = isDark ? colors.neutral[800] : COLORS.neutral.white;
  const outlineText = isDark ? colors.neutral[100] : COLORS.neutral[900];
  const outlineBorder = isDark ? colors.neutral[300] : COLORS.neutral[900];

  const isClaimOrSpecial =
    approveIcon === 'play-circle' ||
    approveLabel.includes('Start') ||
    approveLabel.includes('Take') ||
    approveLabel.includes('Verify') ||
    approveLabel.includes('Issue') ||
    approveLabel.includes('Issuance') ||
    approveLabel.includes('Prepare') ||
    approveLabel.includes('Review') ||
    approveLabel.includes('Approve') ||
    approveLabel.includes('Release') ||
    approveLabel.includes('Resolve') ||
    approveLabel.includes('Complete');
  const approveEnabled = !isLoading && canApprove && !isApproveDisabled && (isEditable || isClaimOrSpecial);
  const returnEnabled = !isLoading && canDecline && !isReturnDisabled;
  const endorseEnabled = canEndorse;
  const actionUnlocked = !isLoading;

  if (!canApprove && !canDecline && !endorseEnabled) {
    if (isCompleted) {
      return (
        <View
          style={[
            sc.actionBar,
            isCompactMobile && sc.actionBarMobile,
            {
              borderTopColor: isDark ? colors.neutral[700] : colors.neutral[200],
              backgroundColor: isDark ? colors.neutral[800] : COLORS.neutral.white,
            },
          ]}
        >
          {onPrintSoa !== undefined && (
            <Pressable
              style={[
                sc.actionBtnOutline,
                isCompactMobile && sc.actionBtnCompact,
                {
                  backgroundColor: outlineBg,
                  borderColor: isDark ? colors.neutral[600] : colors.neutral[300],
                  borderWidth: 1.5,
                },
                Platform.select({ web: { cursor: 'pointer' } }),
              ]}
              onPress={onPrintSoa}
            >
              <Lucide name="file-text" size={14} color={isDark ? colors.neutral[300] : colors.neutral[700]} />
              <Text style={[sc.actionBtnOutlineText, isCompactMobile && sc.actionBtnTextCompact, { color: isDark ? colors.neutral[300] : colors.neutral[700] }]}>
                View Application Reports
              </Text>
            </Pressable>
          )}

          {onPrintAccountableForm !== undefined && (
            <Pressable
              style={[
                sc.actionBtnPrimary,
                isCompactMobile && sc.actionBtnCompact,
                {
                  backgroundColor: isDark ? colors.brand[600] : colors.brand[700],
                  borderColor: 'transparent',
                  borderWidth: 1,
                },
                Platform.select({ web: { cursor: 'pointer' } }),
              ]}
              onPress={onPrintAccountableForm}
            >
              <Lucide name="printer" size={15} color={COLORS.neutral.white} />
              <Text style={[sc.actionBtnPrimaryText, isCompactMobile && sc.actionBtnTextCompact, { color: COLORS.neutral.white }]}>
                Re-print Accountable Form
              </Text>
            </Pressable>
          )}
        </View>
      );
    }
    return null;
  }

  return (
    <View
      style={[
        sc.actionBar,
        isCompactMobile && sc.actionBarMobile,
        {
          borderTopColor: isDark ? colors.neutral[700] : colors.neutral[200],
          backgroundColor: isDark ? colors.neutral[800] : COLORS.neutral.white,
        },
      ]}
    >
      {/* ── Return Button ── */}
      {canDecline && (
        <Pressable
          style={[
            sc.actionBtnOutline,
            isCompactMobile && sc.actionBtnCompact,
            {
              backgroundColor: returnEnabled ? outlineBg : disabledBg,
              borderColor: returnEnabled ? outlineBorder : disabledBorder,
              borderWidth: 1.5,
              opacity: returnEnabled ? 1 : 0.5,
            },
            !returnEnabled && sc.actionBtnDisabled,
            Platform.select({ web: { cursor: returnEnabled ? 'pointer' : 'auto' } }),
          ]}
          onPress={returnEnabled ? onReturn : undefined}
          disabled={!returnEnabled}
        >
          <Lucide name="rotate-ccw" size={14} color={returnEnabled ? outlineText : disabledText} />
          <Text style={[sc.actionBtnOutlineText, isCompactMobile && sc.actionBtnTextCompact, { color: returnEnabled ? outlineText : disabledText }]}>Return</Text>
        </Pressable>
      )}

      {/* ── Release / Un-take Button ── */}
      {canRelease && onRelease !== undefined && (
        <Pressable
          style={[
            sc.actionBtnOutline,
            isCompactMobile && sc.actionBtnCompact,
            {
              backgroundColor: outlineBg,
              borderColor: isDark ? '#F59E0B' : '#D97706',
              borderWidth: 1.5,
            },
            Platform.select({ web: { cursor: 'pointer' } }),
          ]}
          onPress={actionUnlocked ? onRelease : undefined}
          disabled={!actionUnlocked}
        >
          <Lucide name="unlock" size={14} color={isDark ? '#FBBF24' : '#B45309'} />
          <Text
            style={[
              sc.actionBtnOutlineText,
              isCompactMobile && sc.actionBtnTextCompact,
              { color: isDark ? '#FBBF24' : '#B45309' },
            ]}
          >
            Release
          </Text>
        </Pressable>
      )}

      {/* ── Endorse Button ── */}
      {endorseEnabled && (
        <Pressable
          style={[
            sc.actionBtnOutline,
            isCompactMobile && sc.actionBtnCompact,
            {
              backgroundColor: outlineBg,
              borderColor: isDark ? colors.brand[400] : colors.brand[600],
              borderWidth: 1.5,
            },
            Platform.select({ web: { cursor: 'pointer' } }),
          ]}
          onPress={actionUnlocked ? onEndorse : undefined}
          disabled={!actionUnlocked}
        >
          <Lucide name="share-2" size={14} color={isDark ? colors.brand[400] : colors.brand[600]} />
          <Text
            style={[
              sc.actionBtnOutlineText,
              isCompactMobile && sc.actionBtnTextCompact,
              { color: isDark ? colors.brand[400] : colors.brand[600] },
            ]}
          >
            Endorse
          </Text>
        </Pressable>
      )}

      {/* ── Preview OP Button (for Accountant) ── */}
      {onPreviewOp !== undefined && (
        <Pressable
          style={[
            sc.actionBtnOutline,
            isCompactMobile && sc.actionBtnCompact,
            {
              backgroundColor: outlineBg,
              borderColor: isDark ? colors.brand[400] : colors.brand[600],
              borderWidth: 1.5,
            },
            Platform.select({ web: { cursor: 'pointer' } }),
          ]}
          onPress={onPreviewOp}
        >
          <Lucide name="file-text" size={14} color={isDark ? colors.brand[400] : colors.brand[600]} />
          <Text
            style={[
              sc.actionBtnOutlineText,
              isCompactMobile && sc.actionBtnTextCompact,
              { color: isDark ? colors.brand[400] : colors.brand[600] },
            ]}
          >
            Preview OP
          </Text>
        </Pressable>
      )}

      {/* ── Preview OR Button (for Cashier) ── */}
      {onPreviewOr !== undefined && (
        <Pressable
          style={[
            sc.actionBtnOutline,
            isCompactMobile && sc.actionBtnCompact,
            {
              backgroundColor: outlineBg,
              borderColor: isDark ? colors.brand[400] : colors.brand[600],
              borderWidth: 1.5,
            },
            Platform.select({ web: { cursor: 'pointer' } }),
          ]}
          onPress={onPreviewOr}
        >
          <Lucide name="printer" size={14} color={isDark ? colors.brand[400] : colors.brand[600]} />
          <Text
            style={[
              sc.actionBtnOutlineText,
              isCompactMobile && sc.actionBtnTextCompact,
              { color: isDark ? colors.brand[400] : colors.brand[600] },
            ]}
          >
            Preview OR
          </Text>
        </Pressable>
      )}

      {/* ── Approve Button (Primary) ── */}
      {canApprove && (
        <Pressable
          style={[
            sc.actionBtnPrimary,
            isCompactMobile && sc.actionBtnCompact,
            {
              backgroundColor: approveEnabled ? primaryColor : disabledBg,
              borderColor: approveEnabled ? 'transparent' : disabledBorder,
              borderWidth: 1,
            },
            !approveEnabled && sc.actionBtnDisabled,
            Platform.select({
              web: { cursor: approveEnabled ? 'pointer' : 'auto' },
            }),
          ]}
          onPress={onApprove}
          disabled={!approveEnabled}
        >
          {isLoading ? (
            <ActivityIndicator size="small" color={COLORS.neutral.white} />
          ) : (
            <Lucide
              name={approveIcon}
              size={15}
              color={approveEnabled ? COLORS.neutral.white : disabledText}
            />
          )}
          <Text
            style={[
              sc.actionBtnPrimaryText,
              isCompactMobile && sc.actionBtnTextCompact,
              { color: approveEnabled || isLoading ? COLORS.neutral.white : disabledText },
            ]}
          >
            {isLoading ? 'Processing...' : approveLabel}
          </Text>
        </Pressable>
      )}
    </View>
  );
}

const sc = StyleSheet.create({
  emptyScroll: { flex: 1 },
  emptyContainer: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: SPACING[16], paddingVertical: SPACING[24] },
  summaryCard: { borderRadius: RADIUS.card, padding: SPACING[16], width: '100%', maxWidth: 500, marginBottom: SPACING[24] },
  summaryHeader: { flexDirection: 'row', alignItems: 'center', gap: SPACING[10], marginBottom: SPACING[16], borderBottomWidth: 1, paddingBottom: SPACING[12] },
  summaryTitle: { flex: 1, fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 16, fontWeight: TYPOGRAPHY.weights.bold },
  guideBox: { flexDirection: 'row', alignItems: 'flex-start', gap: SPACING[10], padding: SPACING[12], borderRadius: RADIUS.input },
  guideText: { flex: 1, fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 13, lineHeight: 18 },
  actionPrompt: { alignItems: 'center', gap: SPACING[12] },
  emptyTitle: { fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 18, fontWeight: TYPOGRAPHY.weights.semibold, textAlign: 'center' },
  emptySub: { fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 14, textAlign: 'center', maxWidth: 280, lineHeight: 22 },
  panel: { flex: 1 },
  tabBarWrapper: { borderBottomWidth: 1 },
  tabBar: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: SPACING[16], height: 46 },
  tabScroll: { flexGrow: 0 },
  tabScrollContent: { flexDirection: 'row', paddingHorizontal: SPACING[16], alignItems: 'center', height: 46 },
  tabActionsRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: SPACING[16], paddingVertical: SPACING[6], borderTopWidth: 1 },
  tabItem: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: SPACING[12], paddingVertical: SPACING[8], position: 'relative', marginRight: SPACING[4] },
  tabText: { fontFamily: TYPOGRAPHY.fonts.primary, fontSize: TYPOGRAPHY.sizes.label, fontWeight: TYPOGRAPHY.weights.medium },
  tabUnderline: { position: 'absolute', bottom: 0, left: 0, right: 0, height: 2, borderRadius: 1 },
  tabSpacer: { flex: 1 },
  iconBtn: { padding: SPACING[8], borderRadius: RADIUS.button },
  endorsedBanner: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: SPACING[8], paddingHorizontal: SPACING[16], paddingVertical: SPACING[10], borderBottomWidth: 1 },
  endorsedText: { fontFamily: TYPOGRAPHY.fonts.primary, fontSize: TYPOGRAPHY.sizes.label, flex: 1, minWidth: 0 },
  lockedBanner: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: SPACING[8], paddingHorizontal: SPACING[16], paddingVertical: SPACING[10], borderBottomWidth: 1 },
  lockedText: { fontFamily: TYPOGRAPHY.fonts.primary, fontSize: TYPOGRAPHY.sizes.label, flex: 1, minWidth: 0 },
  readOnlyBanner: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: SPACING[8], paddingHorizontal: SPACING[16], paddingVertical: SPACING[8] },
  readOnlyText: { fontFamily: TYPOGRAPHY.fonts.primary, fontSize: TYPOGRAPHY.sizes.label, flex: 1, minWidth: 0 },
  actionBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: SPACING[8], paddingHorizontal: SPACING[16], paddingVertical: SPACING[12], borderTopWidth: 1, flexWrap: 'wrap' },
  actionBarMobile: { paddingHorizontal: SPACING[10], paddingVertical: SPACING[8], gap: SPACING[6] },
  actionBtnPrimary: { flexDirection: 'row', alignItems: 'center', gap: SPACING[6], paddingHorizontal: SPACING[16], paddingVertical: SPACING[8], borderRadius: RADIUS.button },
  actionBtnPrimaryText: { fontFamily: TYPOGRAPHY.fonts.primary, fontSize: TYPOGRAPHY.sizes.body, fontWeight: TYPOGRAPHY.weights.semibold },
  actionBtnOutline: { flexDirection: 'row', alignItems: 'center', gap: SPACING[6], paddingHorizontal: SPACING[16], paddingVertical: SPACING[8], borderRadius: RADIUS.button },
  actionBtnOutlineText: { fontFamily: TYPOGRAPHY.fonts.primary, fontSize: TYPOGRAPHY.sizes.body, fontWeight: TYPOGRAPHY.weights.semibold },
  actionBtnCompact: { paddingHorizontal: SPACING[10], paddingVertical: 6, gap: 4 },
  actionBtnTextCompact: { fontSize: 12 },
  actionBtnDisabled: { opacity: 0.5 },
});
