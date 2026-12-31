import React from 'react';
import { View, Text, TouchableOpacity, TextInput } from 'react-native';
import { Icon, TYPOGRAPHY } from '@edge/ui';
import {
  Application,
  ApplicationDocument,
  BulkApplicant,
  RawRequirement,
  getStatusLabel,
  getStatusColor,
  getStatusBgColor,
} from '../../data/applicationsData';
import {
  safeGetStatusLabel,
  safeGetStatusColor,
  safeGetStatusBgColor,
} from './applicationDetailsTypes';
import { styles } from './applicationDetailsStyles';
import { BulkMetricsGrid } from './BulkMetricsGrid';
import { SingleApplicantSection } from './SingleApplicantSection';
import {
  FormFieldValue,
  resolvePreviewVariant,
  resolvePreviewApplicationType,
  resolvePreviewElements,
} from '../../../../shared/formPreview';
import { extractApplicantFullName, resolveBirthDate, resolveCivilStatus } from './applicationDetailsHelpers';
import { RawApplicantDetails } from './applicationDetailsTypes';

import { DocumentPreviewFile } from '../../../../shared/components/DocumentPreviewModal';

interface BulkApplicantsSectionProps {
  app: Application;
  appApplicants: BulkApplicant[];
  totalSubmitted: number;
  approvedCount: number;
  declinedCount: number;
  pendingCount: number;
  tableSearch: string;
  setTableSearch: (val: string) => void;
  tablePage: number;
  setTablePage: React.Dispatch<React.SetStateAction<number>>;
  totalPages: number;
  pagedApplicants: BulkApplicant[];
  selectedApplicant: BulkApplicant | null;
  onSelectApplicant: (applicant: BulkApplicant) => void;
  selectedApplicantFormFields: FormFieldValue[];
  selectedApplicantDocs: ApplicationDocument[];
  isExamService: boolean;
  scheduleSummaryText: string | null;
  variantLabel: string;
  isDesktop: boolean;
  onPreviewFile: (uri: string, name: string) => void;
  onPreviewDoc: (doc: ApplicationDocument) => void;
  onPreviewCustomDoc: (doc: DocumentPreviewFile) => void;
  onDownloadDoc?: (doc: ApplicationDocument) => void;
  previewLoadingId?: string | null;
  setPreviewLoadingId: (id: string | null) => void;
  canEditRequirements?: boolean;
  uploadingDocId?: string | null;
  deletingAttachmentId?: string | null;
  onUploadRequirement?: (doc: ApplicationDocument, matchedReq?: RawRequirement, replaceSubmittedRequirementId?: string) => void;
  onAddRequirementFiles?: (doc: ApplicationDocument, matchedReq?: RawRequirement) => void;
  onDeleteRequirementAttachment?: (doc: ApplicationDocument, submittedRequirementId: string) => void;
  canApplyForModification?: boolean;
  selectedModificationIds?: string[];
  eligibleModificationIds?: string[];
  onToggleModificationId?: (applicantId: string) => void;
  onToggleSelectAllModification?: () => void;
  onApplyBulkModification?: () => void;
  isApplyingModification?: boolean;
}

const TABLE_PAGE_SIZE = 6;

export function BulkApplicantsSection({
  app,
  appApplicants,
  totalSubmitted,
  approvedCount,
  declinedCount,
  pendingCount,
  tableSearch,
  setTableSearch,
  tablePage,
  setTablePage,
  totalPages,
  pagedApplicants,
  selectedApplicant,
  onSelectApplicant,
  selectedApplicantFormFields,
  selectedApplicantDocs,
  isExamService,
  scheduleSummaryText,
  variantLabel,
  isDesktop,
  onPreviewFile,
  onPreviewDoc,
  onPreviewCustomDoc,
  onDownloadDoc,
  previewLoadingId,
  setPreviewLoadingId,
  canEditRequirements,
  uploadingDocId,
  deletingAttachmentId,
  onUploadRequirement,
  onAddRequirementFiles,
  onDeleteRequirementAttachment,
  canApplyForModification = false,
  selectedModificationIds = [],
  eligibleModificationIds = [],
  onToggleModificationId,
  onToggleSelectAllModification,
  onApplyBulkModification,
  isApplyingModification = false,
}: BulkApplicantsSectionProps) {
  const activeApplicant = selectedApplicant || (appApplicants.length > 0 ? appApplicants[0] : null);
  const eligibleSet = new Set(eligibleModificationIds);
  const selectedModSet = new Set(selectedModificationIds);
  const showModificationCheckboxes =
    canApplyForModification && eligibleModificationIds.length > 0 && Boolean(onToggleModificationId);
  const allEligibleSelected =
    eligibleModificationIds.length > 0 &&
    eligibleModificationIds.every((id) => selectedModSet.has(id));
  const issuedDocByApplicantId = new Map<string, string>();
  if (Array.isArray(app.issuedDocumentDetails)) {
    app.issuedDocumentDetails.forEach((doc) => {
      if (doc.applicantId && doc.licenseNumber && !issuedDocByApplicantId.has(doc.applicantId)) {
        issuedDocByApplicantId.set(doc.applicantId, doc.licenseNumber);
      }
    });
  }

  return (
    <>
      <BulkMetricsGrid
        totalSubmitted={totalSubmitted}
        approvedCount={approvedCount}
        declinedCount={declinedCount}
        pendingCount={pendingCount}
      />

      {/* Alert Warning / Info Banner */}
      <View style={styles.alertBanner}>
        <Icon name="alert-circle" size={16} color="#B45309" />
        <Text style={styles.alertBannerText}>
          {approvedCount > 0 || declinedCount > 0
            ? `${approvedCount} applicant(s) complete and ${declinedCount} declined. Select any applicant on the left to review their complete application details and attached documents.`
            : `This bulk application contains ${totalSubmitted} submitted applicant(s). Select an applicant on the left to inspect their full details on the right.`}
        </Text>
      </View>

      {/* 2-Column Responsive Layout: Left List | Right Details Preview */}
      <View
        style={[
          styles.bulkTwoColumnContainer,
          { flexDirection: isDesktop ? 'row' : 'column' },
        ]}
      >
        {/* Left Column: Applicants Cohort List */}
        <View style={[styles.bulkLeftSidebar, { width: isDesktop ? 360 : '100%' }]}>
          <View style={styles.tableHeaderTitleRow}>
            <Icon name="users" size={18} color="#1D4ED8" />
            <Text style={styles.tableSectionTitle}>Applicants List</Text>
            <View style={styles.tableCountBadge}>
              <Text style={styles.tableCountBadgeText}>{appApplicants.length}</Text>
            </View>
          </View>

          {/* Search Box */}
          <View style={[styles.tableSearchBox, { width: '100%' }]}>
            <Icon name="search" size={14} color="#94A3B8" />
            <TextInput
              style={styles.tableSearchInput}
              placeholder="Search applicants..."
              placeholderTextColor="#94A3B8"
              value={tableSearch}
              onChangeText={(text) => {
                setTableSearch(text);
                setTablePage(1);
              }}
            />
            {tableSearch.length > 0 && (
              <TouchableOpacity onPress={() => setTableSearch('')}>
                <Icon name="x" size={14} color="#94A3B8" />
              </TouchableOpacity>
            )}
          </View>

          {/* Bulk Modification Selection Bar */}
          {showModificationCheckboxes ? (
            <View
              style={{
                backgroundColor: '#EFF6FF',
                borderWidth: 1,
                borderColor: '#BFDBFE',
                borderRadius: 10,
                padding: 10,
                gap: 8,
                marginBottom: 8,
              }}
            >
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                }}
              >
                <TouchableOpacity
                  onPress={() => onToggleSelectAllModification?.()}
                  activeOpacity={0.7}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}
                >
                  <View
                    style={{
                      width: 18,
                      height: 18,
                      borderRadius: 4,
                      borderWidth: 1.5,
                      borderColor: allEligibleSelected ? '#1D4ED8' : '#64748B',
                      backgroundColor: allEligibleSelected ? '#1D4ED8' : '#FFFFFF',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    {allEligibleSelected ? <Icon name="check" size={12} color="#FFFFFF" /> : null}
                  </View>
                  <Text
                    style={{
                      fontFamily: TYPOGRAPHY.fonts.primary,
                      fontSize: 12,
                      fontWeight: TYPOGRAPHY.weights.semibold,
                      color: '#1E3A8A',
                    }}
                  >
                    Select All Completed ({selectedModificationIds.length}/{eligibleModificationIds.length})
                  </Text>
                </TouchableOpacity>
              </View>

              <TouchableOpacity
                onPress={() => onApplyBulkModification?.()}
                disabled={selectedModificationIds.length === 0 || isApplyingModification}
                activeOpacity={0.8}
                style={{
                  backgroundColor:
                    selectedModificationIds.length === 0 || isApplyingModification
                      ? '#94A3B8'
                      : '#1D4ED8',
                  paddingVertical: 8,
                  paddingHorizontal: 12,
                  borderRadius: 8,
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                }}
              >
                <Icon name="edit-3" size={14} color="#FFFFFF" />
                <Text
                  style={{
                    fontFamily: TYPOGRAPHY.fonts.primary,
                    fontSize: 12,
                    fontWeight: TYPOGRAPHY.weights.bold,
                    color: '#FFFFFF',
                  }}
                >
                  {isApplyingModification
                    ? 'Preparing...'
                    : selectedModificationIds.length > 0
                    ? `Apply for Modification (${selectedModificationIds.length})`
                    : 'Select Items to Modify'}
                </Text>
              </TouchableOpacity>
            </View>
          ) : null}

          {/* Selectable Applicant Cards */}
          <View style={{ gap: 8 }}>
            {pagedApplicants.length === 0 ? (
              <View style={styles.emptyTableState}>
                <Text style={styles.emptyTableText}>No applicants match "{tableSearch}"</Text>
              </View>
            ) : (
              pagedApplicants.map((applicant, idx) => {
                const absoluteIndex = (tablePage - 1) * TABLE_PAGE_SIZE + idx + 1;
                const isSelected = activeApplicant?.id === applicant.id;
                const isModEligible = Boolean(applicant.id) && eligibleSet.has(applicant.id);
                const isModChecked = Boolean(applicant.id) && selectedModSet.has(applicant.id);
                const licenseNo = applicant.id ? issuedDocByApplicantId.get(applicant.id) : undefined;

                return (
                  <TouchableOpacity
                    key={applicant.id || `app-${idx}`}
                    onPress={() => onSelectApplicant(applicant)}
                    style={[
                      styles.applicantListCard,
                      isSelected && styles.applicantListCardActive,
                    ]}
                    activeOpacity={0.7}
                  >
                    <View style={styles.applicantCardTop}>
                      {showModificationCheckboxes && isModEligible ? (
                        <TouchableOpacity
                          onPress={(e) => {
                            e.stopPropagation();
                            if (applicant.id) {
                              onToggleModificationId?.(applicant.id);
                            }
                          }}
                          accessibilityRole="checkbox"
                          accessibilityState={{ checked: isModChecked }}
                          accessibilityLabel={`Select ${applicant.name} for modification`}
                          hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                          style={{
                            width: 20,
                            height: 20,
                            borderRadius: 5,
                            borderWidth: 1.5,
                            borderColor: isModChecked ? '#1D4ED8' : '#94A3B8',
                            backgroundColor: isModChecked ? '#1D4ED8' : '#FFFFFF',
                            alignItems: 'center',
                            justifyContent: 'center',
                            marginRight: 2,
                          }}
                        >
                          {isModChecked ? <Icon name="check" size={13} color="#FFFFFF" /> : null}
                        </TouchableOpacity>
                      ) : null}
                      <View
                        style={[
                          styles.applicantIndexBadge,
                          isSelected && styles.applicantIndexBadgeActive,
                        ]}
                      >
                        <Text
                          style={[
                            styles.applicantIndexText,
                            isSelected && styles.applicantIndexTextActive,
                          ]}
                        >
                          {absoluteIndex}
                        </Text>
                      </View>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text
                          style={[
                            styles.applicantCardName,
                            isSelected && styles.applicantCardNameActive,
                          ]}
                          numberOfLines={1}
                        >
                          {applicant.name}
                        </Text>
                        <Text style={styles.applicantCardType} numberOfLines={1}>
                          {licenseNo
                            ? `License #${licenseNo}`
                            : applicant.combinationLabel || applicant.serviceVariantName || applicant.applicationType}
                        </Text>
                      </View>
                      <Icon
                        name="chevron-right"
                        size={16}
                        color={isSelected ? '#1D4ED8' : '#94A3B8'}
                      />
                    </View>

                    <View style={styles.applicantCardFooter}>
                      <View
                        style={[
                          styles.tableStatusChip,
                          {
                            backgroundColor: safeGetStatusBgColor(
                              applicant.status,
                              getStatusBgColor
                            ),
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.tableStatusChipText,
                            {
                              color: safeGetStatusColor(applicant.status, getStatusColor),
                            },
                          ]}
                        >
                          {safeGetStatusLabel(applicant.status, getStatusLabel)}
                        </Text>
                      </View>

                      {isSelected ? (
                        <View style={styles.activeIndicatorBadge}>
                          <Icon name="check" size={10} color="#1D4ED8" />
                          <Text style={styles.activeIndicatorText}>Active</Text>
                        </View>
                      ) : applicant.includedInSOA ? (
                        <View style={styles.soaBadge}>
                          <Text style={styles.soaBadgeText}>SOA Included</Text>
                        </View>
                      ) : null}
                    </View>
                  </TouchableOpacity>
                );
              })
            )}
          </View>

          {/* Pagination Controls */}
          {totalPages > 1 && (
            <View style={styles.tablePaginationBar}>
              <Text style={styles.tablePaginationSummary}>
                Page {tablePage} of {totalPages}
              </Text>
              <View style={styles.tablePaginationBtns}>
                <TouchableOpacity
                  onPress={() => setTablePage((p) => Math.max(1, p - 1))}
                  disabled={tablePage === 1}
                  style={[
                    styles.tablePageNavBtn,
                    tablePage === 1 && styles.tablePageNavBtnDisabled,
                  ]}
                >
                  <Icon
                    name="chevron-left"
                    size={14}
                    color={tablePage === 1 ? '#CBD5E1' : '#334155'}
                  />
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={() => setTablePage((p) => Math.min(totalPages, p + 1))}
                  disabled={tablePage === totalPages}
                  style={[
                    styles.tablePageNavBtn,
                    tablePage === totalPages && styles.tablePageNavBtnDisabled,
                  ]}
                >
                  <Icon
                    name="chevron-right"
                    size={14}
                    color={tablePage === totalPages ? '#CBD5E1' : '#334155'}
                  />
                </TouchableOpacity>
              </View>
            </View>
          )}
        </View>

        {/* Right Column: Full Unified Application Preview Summary */}
        <View style={[styles.bulkRightContent, !isDesktop && { width: '100%', flex: undefined }]}>
          {activeApplicant ? (() => {
            const activeDetails = (activeApplicant.details || activeApplicant) as RawApplicantDetails;
            const findSelectedField = (predicate: (l: string, id: string) => boolean) =>
              selectedApplicantFormFields.find((fv) =>
                predicate((fv.fieldLabel || '').toLowerCase(), (fv.fieldId || '').toLowerCase())
              )?.value;

            const resolvedApplicantType =
              activeApplicant.applicantType ||
              (activeApplicant.applicationType?.toLowerCase() === 'company' ? 'Company' : 'Individual');

            return (
              <SingleApplicantSection
                app={app}
                singleApplicant={{
                  id: activeApplicant.id,
                  serviceId: activeApplicant.serviceId || app.serviceId,
                  serviceVariantId: activeApplicant.serviceVariantId || app.serviceVariantId,
                  serviceVariantName: activeApplicant.serviceVariantName || app.serviceVariantName,
                  secondaryServiceVariantId: activeApplicant.secondaryServiceVariantId ?? app.secondaryServiceVariantId ?? null,
                  secondaryServiceVariantName: activeApplicant.secondaryServiceVariantName ?? app.secondaryServiceVariantName ?? null,
                  includeModification: Boolean(activeApplicant.includeModification ?? app.includeModification),
                  includeDuplicate: Boolean(activeApplicant.includeDuplicate ?? app.includeDuplicate),
                  combinationLabel: activeApplicant.combinationLabel ?? app.combinationLabel ?? null,
                  applicantName: extractApplicantFullName(app, activeApplicant.details, activeApplicant),
                  applicantType: resolvedApplicantType,
                  sex: activeApplicant.sex || activeApplicant.details?.sex || findSelectedField((l) => l === 'sex' || l === 'gender' || l.includes('sex / gender')) || '',
                  nationality: activeApplicant.nationality || activeApplicant.details?.nationality || findSelectedField((l) => l.includes('nationality') || l.includes('citizenship')) || '',
                  streetAddress: activeApplicant.streetAddress || activeApplicant.details?.streetAddress || activeApplicant.details?.address || findSelectedField((l) => (l.includes('street') || l === 'address') && !l.includes('email') && !l.includes('station') && !l.includes('seller')) || 'N/A',
                  barangay: activeApplicant.barangay || activeApplicant.details?.barangay || findSelectedField((l) => l.includes('barangay')) || '',
                  cityMunicipality: activeApplicant.cityMunicipality || activeApplicant.details?.cityMunicipality || findSelectedField((l) => l.includes('city') || l.includes('municipality')) || 'N/A',
                  province: activeApplicant.province || activeApplicant.details?.province || findSelectedField((l) => l.includes('province')) || 'N/A',
                  region: activeApplicant.region || activeApplicant.details?.region || findSelectedField((l) => l.includes('region')) || 'N/A',
                  zipCode: activeApplicant.zipCode || activeApplicant.details?.zipCode || findSelectedField((l) => l.includes('zip') || l.includes('postal')) || '',
                  mobileNumber: activeApplicant.mobileNumber || activeApplicant.details?.mobileNumber || activeApplicant.details?.contactNumber || findSelectedField((l) => l.includes('contact') || l.includes('mobile') || l.includes('phone')) || 'N/A',
                  email: activeApplicant.email || activeApplicant.details?.email || activeApplicant.details?.emailAddress || findSelectedField((l) => l.includes('email')) || 'N/A',
                  examineeType: activeApplicant.applicationType || activeApplicant.details?.examineeType || 'New',
                  birthDate: activeApplicant.birthDate || resolveBirthDate(activeDetails, selectedApplicantFormFields) || null,
                  civilStatus: activeApplicant.civilStatus || resolveCivilStatus(activeDetails, selectedApplicantFormFields) || null,
                  companyName: activeApplicant.companyName || activeApplicant.details?.companyName || app.companyName || null,
                  representativeName: activeApplicant.representativeName || activeApplicant.details?.representativeName || app.representativeName || null,
                  notes: activeApplicant.notes || activeApplicant.details?.notes || null,
                  schoolAttended: activeApplicant.schoolAttended || activeApplicant.details?.schoolAttended || activeApplicant.schoolName || activeApplicant.details?.schoolName || findSelectedField((l) => l.includes('school') || l.includes('university')) || null,
                  schoolName: activeApplicant.schoolName || activeApplicant.details?.schoolName || activeApplicant.schoolAttended || activeApplicant.details?.schoolAttended || findSelectedField((l) => l.includes('school') || l.includes('university')) || null,
                  courseTaken: activeApplicant.courseTaken || activeApplicant.details?.courseTaken || activeApplicant.courseDegree || activeApplicant.details?.courseDegree || findSelectedField((l) => l.includes('course') || l.includes('degree') || l.includes('program')) || null,
                  courseDegree: activeApplicant.courseDegree || activeApplicant.details?.courseDegree || activeApplicant.courseTaken || activeApplicant.details?.courseTaken || findSelectedField((l) => l.includes('course') || l.includes('degree') || l.includes('program')) || null,
                  yearGraduated: activeApplicant.yearGraduated || activeApplicant.details?.yearGraduated || findSelectedField((l) => l.includes('graduat')) || null,
                  specialOrderNo: activeApplicant.specialOrderNo || activeApplicant.details?.specialOrderNo || findSelectedField((l) => l.includes('special order') || l.includes('so number')) || null,
                  signatureUrl: activeApplicant.signatureUrl || activeApplicant.eSignature || activeApplicant.details?.signatureUrl || activeApplicant.details?.eSignature || findSelectedField((l) => l.includes('signature')) || null,
                  eSignature: activeApplicant.eSignature || activeApplicant.signatureUrl || activeApplicant.details?.eSignature || activeApplicant.details?.signatureUrl || findSelectedField((l) => l.includes('signature')) || null,
                }}
                primaryName={extractApplicantFullName(app, activeApplicant.details, activeApplicant)}
                formFieldValues={selectedApplicantFormFields}
                isExamService={isExamService}
                scheduleSummaryText={
                  activeApplicant.schedule
                    ? `${activeApplicant.schedule.date} • ${activeApplicant.schedule.time} (${activeApplicant.schedule.venue})`
                    : scheduleSummaryText
                }
                variantLabel={resolvePreviewVariant({
                  serviceVariantName: activeApplicant.serviceVariantName || activeApplicant.applicationType || variantLabel,
                  variant: app.variant,
                  element: activeApplicant.element || app.element,
                  examineeType: activeApplicant.details?.examineeType,
                  formFieldValues: selectedApplicantFormFields,
                  fallback: variantLabel,
                })}
                applicationType={resolvePreviewApplicationType({
                  applicationType: activeApplicant.applicationType,
                  examineeType: activeApplicant.details?.examineeType,
                  element: activeApplicant.element || app.element,
                  formFieldValues: selectedApplicantFormFields,
                })}
                elements={resolvePreviewElements({
                  element: activeApplicant.element || app.element,
                  formFieldValues: selectedApplicantFormFields,
                })}
                isDesktop={isDesktop}
                docs={selectedApplicantDocs}
                onPreviewFile={onPreviewFile}
                onPreviewDoc={onPreviewDoc}
                onPreviewCustomDoc={onPreviewCustomDoc}
                onDownloadDoc={onDownloadDoc}
                previewLoadingId={previewLoadingId}
                setPreviewLoadingId={setPreviewLoadingId}
                canEditRequirements={canEditRequirements}
                uploadingDocId={uploadingDocId}
                deletingAttachmentId={deletingAttachmentId}
                onUploadRequirement={onUploadRequirement}
                onAddRequirementFiles={onAddRequirementFiles}
                onDeleteRequirementAttachment={onDeleteRequirementAttachment}
              />
            );
          })() : (
            <View style={styles.emptyTableState}>
              <Icon name="user" size={32} color="#94A3B8" />
              <Text style={[styles.emptyTableText, { marginTop: 8 }]}>
                Select an applicant from the list to inspect their preview details.
              </Text>
            </View>
          )}
        </View>
      </View>
    </>
  );
}
