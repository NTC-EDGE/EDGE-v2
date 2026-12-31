import React, { useState, useEffect, useCallback } from "react";
import { View, Text, Pressable, Platform } from "react-native";
import { useTheme, Icon as Lucide, toast, ImageCropRotateModal, EditedImageResult, isIdPhotoRequirement } from "@edge/ui";
import {
  applicationService,
  storageService,
  ApplicantRequirementItemDto,
  ApplicantRequirementAttachmentDto,
  mutateApplications,
  resolveEffectiveTenantId,
} from "@edge/api";
import { DocumentPreviewFile } from "../../../../shared/components/DocumentPreviewModal";
import { ApplicantItem, ApplicationData } from "../../../../types/application";
import { isAllowedRequirementFileType } from "../../../../utils/fileValidation";
import { SectionHeader } from "./reviewComponents";
import { reviewStyles as styles } from "./reviewStyles";

const MAX_ATTACHMENTS_PER_REQUIREMENT = 15;

export interface ApplicantRequirementsSectionProps {
  app: ApplicationData;
  activeApplicant?: ApplicantItem;
  isEditable: boolean;
  onPreviewFile?: (file: DocumentPreviewFile | string, label?: string) => void;
}

function getNormalizedAttachments(reqItem: ApplicantRequirementItemDto): ApplicantRequirementAttachmentDto[] {
  if (Array.isArray(reqItem.attachments) && reqItem.attachments.length > 0) {
    return reqItem.attachments;
  }
  const hasFile = Boolean(
    (typeof reqItem.storedFileId === 'string' && reqItem.storedFileId.trim() !== '') ||
    (typeof reqItem.url === 'string' && reqItem.url.trim() !== '') ||
    (typeof reqItem.fileName === 'string' && reqItem.fileName.trim() !== '')
  );
  if (!hasFile) return [];

  return [
    {
      submittedRequirementId: reqItem.submittedRequirementId || reqItem.storedFileId || reqItem.requirementId,
      storedFileId: reqItem.storedFileId ?? null,
      fileName: reqItem.fileName ?? null,
      contentType: reqItem.contentType ?? null,
      fileSizeBytes: reqItem.fileSizeBytes ?? null,
      url: reqItem.url ?? null,
      isApproved: reqItem.isApproved,
      uploadedAt: reqItem.uploadedAt ?? null,
    },
  ];
}

export function ApplicantRequirementsSection({
  app,
  activeApplicant,
  isEditable,
  onPreviewFile,
}: ApplicantRequirementsSectionProps) {
  const { colors, isDark } = useTheme();
  const [requirements, setRequirements] = useState<ApplicantRequirementItemDto[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [uploadingReqId, setUploadingReqId] = useState<string | null>(null);
  const [deletingAttachmentId, setDeletingAttachmentId] = useState<string | null>(null);
  const [previewLoadingId, setPreviewLoadingId] = useState<string | null>(null);
  const [pendingIdCrop, setPendingIdCrop] = useState<{
    reqItem: ApplicantRequirementItemDto;
    uri: string;
    fileName: string;
    replaceSubmittedRequirementId?: string;
  } | null>(null);

  const closePendingIdCrop = useCallback(() => {
    setPendingIdCrop((prev) => {
      if (prev !== null && prev.uri.startsWith('blob:') && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
        URL.revokeObjectURL(prev.uri);
      }
      return null;
    });
  }, []);

  const fetchRequirements = useCallback(async (silent = false) => {
    if (!app?.id || !activeApplicant?.id) return;
    if (!silent) {
      setIsLoading(true);
    }
    const [res] = await applicationService.getApplicantRequirements(app.id, activeApplicant.id);
    if (!silent) {
      setIsLoading(false);
    }

    const isMultiApplicant = Array.isArray(app.applicantsList) && app.applicantsList.length > 1;
    const preloadedPool =
      Array.isArray(activeApplicant.requirements) && activeApplicant.requirements.length > 0
        ? activeApplicant.requirements
        : Array.isArray(app.requirements)
          ? (isMultiApplicant
              ? app.requirements.filter((ar) => !ar.applicantId || ar.applicantId === activeApplicant.id)
              : app.requirements)
          : [];

    if (res?.data && res.data.length > 0) {
      const merged = res.data.map((r) => {
        const existingAtts = getNormalizedAttachments(r);
        if (existingAtts.length === 0 && preloadedPool.length > 0) {
          const matchesInApp = preloadedPool.filter(
            (ar) =>
              (typeof ar.requirementId === 'string' && ar.requirementId === r.requirementId) ||
              (typeof ar.serviceVariantRequirementId === 'string' && ar.serviceVariantRequirementId === r.serviceVariantRequirementId) ||
              (typeof ar.label === 'string' && typeof r.requirementName === 'string' && ar.label.toLowerCase() === r.requirementName.toLowerCase()) ||
              (typeof ar.filename === 'string' && typeof r.fileName === 'string' && ar.filename.toLowerCase() === r.fileName.toLowerCase()) ||
              (typeof ar.url === 'string' && typeof r.url === 'string' && ar.url === r.url)
          );
          const validMatches = matchesInApp.filter(
            (ar) =>
              (typeof ar.storedFileId === 'string' && ar.storedFileId.trim() !== '') ||
              (typeof ar.url === 'string' && ar.url.trim() !== '')
          );
          if (validMatches.length > 0) {
            const first = validMatches[0];
            const mappedAttachments: ApplicantRequirementAttachmentDto[] = validMatches.map((m, idx) => ({
              submittedRequirementId: m.id || m.storedFileId || `${r.requirementId}-${idx}`,
              storedFileId: m.storedFileId ?? null,
              fileName: m.filename || r.fileName || 'Attached Document',
              contentType: m.contentType ?? null,
              fileSizeBytes: m.fileSizeBytes ?? null,
              url: m.url ?? null,
              isApproved: m.isApproved ?? r.isApproved,
              uploadedAt: r.uploadedAt ?? null,
            }));
            return {
              ...r,
              submittedRequirementId: first.id ?? r.submittedRequirementId,
              storedFileId: first.storedFileId ?? r.storedFileId,
              url: first.url ?? r.url,
              fileName: first.filename || r.fileName,
              contentType: first.contentType ?? r.contentType,
              fileSizeBytes: first.fileSizeBytes ?? r.fileSizeBytes,
              isApproved: first.isApproved ?? r.isApproved,
              attachments: mappedAttachments,
            };
          }
        }
        return r;
      });
      setRequirements(merged);
    } else if (preloadedPool.length > 0) {
      const groupedMap = new Map<string, ApplicantRequirementItemDto>();
      const fallbackList: ApplicantRequirementItemDto[] = [];

      preloadedPool.forEach((ar, idx) => {
        const groupKey = ar.requirementId || ar.serviceVariantRequirementId || ar.label || `fallback-req-${idx}`;
        const att: ApplicantRequirementAttachmentDto = {
          submittedRequirementId: ar.id || ar.storedFileId || `${groupKey}-${idx}`,
          storedFileId: ar.storedFileId ?? null,
          fileName: ar.filename || 'Attached Document',
          contentType: ar.contentType ?? null,
          fileSizeBytes: ar.fileSizeBytes ?? null,
          url: ar.url ?? null,
          isApproved: ar.isApproved ?? false,
          uploadedAt: null,
        };

        const existingGroup = groupedMap.get(groupKey);
        if (existingGroup !== undefined) {
          const nextAtts = Array.isArray(existingGroup.attachments) ? [...existingGroup.attachments, att] : [att];
          existingGroup.attachments = nextAtts;
          return;
        }

        const item: ApplicantRequirementItemDto = {
          requirementId: ar.requirementId || `fallback-req-${idx}`,
          serviceVariantRequirementId: ar.serviceVariantRequirementId ?? null,
          requirementName: ar.label || ar.filename || `Requirement Document ${idx + 1}`,
          description: ar.note || '',
          isRequired: true,
          submittedRequirementId: ar.id ?? null,
          storedFileId: ar.storedFileId ?? null,
          fileName: ar.filename || 'Attached Document',
          contentType: ar.contentType ?? null,
          fileSizeBytes: ar.fileSizeBytes ?? null,
          url: ar.url,
          isApproved: ar.isApproved ?? false,
          attachments: [att],
        };
        groupedMap.set(groupKey, item);
        fallbackList.push(item);
      });
      setRequirements(fallbackList);
    }
  }, [app?.id, activeApplicant?.id]);

  useEffect(() => {
    void fetchRequirements(false);
  }, [fetchRequirements]);

  const uploadAndAttach = async (
    fileData: Blob | File,
    fileName: string,
    reqItem: ApplicantRequirementItemDto,
    options?: {
      replaceExisting?: boolean;
      replaceSubmittedRequirementId?: string;
      skipRefresh?: boolean;
      skipToast?: boolean;
    }
  ): Promise<boolean> => {
    if (!app?.id || !activeApplicant?.id) return false;
    const tenantId = app.tenantId;
    if (!tenantId?.trim()) {
      toast.error('Tenant ID is missing on current application context.');
      return false;
    }

    setUploadingReqId(reqItem.requirementId);
    try {
      const [storageRes, storageErr] = await storageService.uploadFile(
        fileData,
        fileName,
        'requirements',
        tenantId
      );

      if (storageErr !== null || !storageRes?.data) {
        toast.error('Failed to upload document to storage.');
        return false;
      }

      const storedFileId = storageRes.data.id;
      const [reqRes, reqErr] = await applicationService.uploadApplicantRequirement(
        app.id,
        activeApplicant.id,
        {
          requirementId: reqItem.requirementId,
          serviceVariantRequirementId: reqItem.serviceVariantRequirementId ?? undefined,
          storedFileId,
          replaceExisting: options?.replaceExisting,
          replaceSubmittedRequirementId: options?.replaceSubmittedRequirementId,
        }
      );

      if (reqErr !== null || !reqRes?.succeeded) {
        toast.error(reqRes?.message || 'Failed to save requirement attachment.');
        return false;
      }

      if (options?.skipToast !== true) {
        toast.success(`"${reqItem.requirementName}" attachment updated successfully.`);
      }
      if (options?.skipRefresh !== true) {
        await fetchRequirements(true);
        if (typeof app.id === 'string') {
          void mutateApplications(app.id);
        }
      }
      return true;
    } catch {
      toast.error('An error occurred during file upload.');
      return false;
    } finally {
      setUploadingReqId(null);
    }
  };

  const handleUploadOrReplace = (
    reqItem: ApplicantRequirementItemDto,
    mode: 'add' | 'replace',
    replaceSubmittedRequirementId?: string
  ) => {
    if (!app?.id || !activeApplicant?.id) return;

    const isIdPhoto = isIdPhotoRequirement(
      reqItem.requirementId,
      reqItem.requirementName,
      reqItem.description
    );

    if (Platform.OS === 'web') {
      const input = document.createElement('input');
      input.type = 'file';
      input.multiple = !isIdPhoto && mode === 'add';
      input.style.display = 'none';
      input.accept = isIdPhoto
        ? 'image/jpeg,image/jpg,image/png,image/webp'
        : 'image/jpeg,image/jpg,image/png,image/webp,image/gif,image/bmp,application/pdf';

      input.onchange = async (e: Event) => {
        try {
          const target = e.target;
          if (!(target instanceof HTMLInputElement)) return;
          const files = target.files;
          if (!files || files.length === 0) return;

          if (isIdPhoto) {
            const selectedFile = files[0];
            if (!selectedFile) return;
            const ext = (selectedFile.name || '').toLowerCase().split('.').pop() || '';
            const isImg =
              (typeof selectedFile.type === 'string' && selectedFile.type.startsWith('image/')) ||
              ['jpg', 'jpeg', 'png', 'webp'].includes(ext);
            if (!isImg) {
              toast.error('Please select an image file (JPEG, PNG, or WEBP) for a 1×1 ID photo.');
              return;
            }
            const blobUrl =
              typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function'
                ? URL.createObjectURL(selectedFile)
                : '';
            if (blobUrl !== '') {
              setPendingIdCrop({
                reqItem,
                uri: blobUrl,
                fileName: selectedFile.name || 'id_photo.jpg',
                replaceSubmittedRequirementId,
              });
              return;
            }
          }

          const selectedList = mode === 'replace' ? [files[0]] : Array.from(files);
          const existingCount = getNormalizedAttachments(reqItem).length;
          const allowedCount =
            mode === 'replace'
              ? 1
              : Math.max(0, MAX_ATTACHMENTS_PER_REQUIREMENT - existingCount);

          if (mode === 'add' && allowedCount <= 0) {
            toast.error(`Maximum of ${MAX_ATTACHMENTS_PER_REQUIREMENT} files per requirement reached.`);
            return;
          }

          const toUpload = selectedList.slice(0, allowedCount);
          let uploadedCount = 0;
          for (const selectedFile of toUpload) {
            if (!selectedFile) continue;
            if (!isAllowedRequirementFileType(selectedFile.name, selectedFile.type)) {
              toast.error(`Skipped unsupported file "${selectedFile.name}". Only images and PDFs are allowed.`);
              continue;
            }
            const ok = await uploadAndAttach(selectedFile, selectedFile.name || 'attachment', reqItem, {
              replaceSubmittedRequirementId: mode === 'replace' ? replaceSubmittedRequirementId : undefined,
              skipRefresh: true,
              skipToast: true,
            });
            if (ok) {
              uploadedCount += 1;
            }
          }

          if (uploadedCount > 0) {
            toast.success(
              mode === 'replace'
                ? `"${reqItem.requirementName}" attachment replaced.`
                : `${uploadedCount} file${uploadedCount === 1 ? '' : 's'} attached to "${reqItem.requirementName}".`
            );
            await fetchRequirements(true);
            if (typeof app.id === 'string') {
              void mutateApplications(app.id);
            }
          }
        } finally {
          if (typeof document !== 'undefined' && document.body && document.body.contains(input)) {
            document.body.removeChild(input);
          }
        }
      };

      if (typeof document !== 'undefined' && document.body) {
        document.body.appendChild(input);
      }
      input.click();
    }
  };

  const handleDeleteAttachment = async (
    reqItem: ApplicantRequirementItemDto,
    att: ApplicantRequirementAttachmentDto
  ) => {
    if (!app?.id || !activeApplicant?.id || !att.submittedRequirementId) return;
    if (deletingAttachmentId !== null) return;

    setDeletingAttachmentId(att.submittedRequirementId);
    try {
      const [delRes, delErr] = await applicationService.deleteApplicantRequirement(
        app.id,
        activeApplicant.id,
        att.submittedRequirementId
      );
      if (delErr !== null || !delRes?.succeeded) {
        toast.error(delRes?.message || 'Failed to remove attachment.');
        return;
      }
      toast.success(`Removed "${att.fileName || reqItem.requirementName}".`);
      await fetchRequirements(true);
      if (typeof app.id === 'string') {
        void mutateApplications(app.id);
      }
    } catch {
      toast.error('An error occurred while removing the attachment.');
    } finally {
      setDeletingAttachmentId(null);
    }
  };

  const handleApplyPendingIdCrop = async (result: EditedImageResult) => {
    if (pendingIdCrop === null) return;
    const { reqItem, uri, replaceSubmittedRequirementId } = pendingIdCrop;
    setPendingIdCrop(null);
    if (uri.startsWith('blob:') && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
      URL.revokeObjectURL(uri);
    }
    const blobToUpload = result.file ?? result.blob;
    if (blobToUpload instanceof Blob) {
      await uploadAndAttach(blobToUpload, result.name || 'id_photo_1x1.jpg', reqItem, {
        replaceExisting: true,
        replaceSubmittedRequirementId,
      });
    }
  };

  const handlePreviewAttachment = async (
    reqItem: ApplicantRequirementItemDto,
    att: ApplicantRequirementAttachmentDto,
    pageIndex: number,
    totalCount: number
  ) => {
    const tenantId = resolveEffectiveTenantId(app.tenantId, app.address?.region) || undefined;

    let fileUrl = '';
    if (typeof att.storedFileId === 'string' && att.storedFileId.trim() !== '' && att.storedFileId !== 'null') {
      fileUrl = storageService.getFileDownloadUrl(att.storedFileId, tenantId);
    } else if (typeof att.url === 'string' && att.url.trim() !== '' && att.url !== 'null') {
      fileUrl = att.url.trim();
    }

    const fileName = att.fileName || reqItem.requirementName || 'Requirement Document';
    const isPdf = Boolean(att.contentType?.includes('pdf') || fileName.toLowerCase().endsWith('.pdf'));
    const displayLabel =
      totalCount > 1 ? `${reqItem.requirementName} (Page ${pageIndex + 1} of ${totalCount})` : reqItem.requirementName;

    const docObj: DocumentPreviewFile = {
      uri: fileUrl,
      name: fileName,
      category: displayLabel,
      type: isPdf ? 'PDF' : 'IMAGE',
      referenceNumber: app.referenceNumber || 'NTC-REQ',
      serviceName: app.serviceName || app.permitTitle || 'Licensing Service',
      applicantName: activeApplicant?.name || app.applicant,
      uploadedAt: att.uploadedAt ?? reqItem.uploadedAt ?? undefined,
      applicantId: activeApplicant?.id,
      requirementId: reqItem.requirementId,
      serviceVariantRequirementId: reqItem.serviceVariantRequirementId ?? null,
      submittedRequirementId: att.submittedRequirementId || null,
      isIdPhoto: isIdPhotoRequirement(reqItem.requirementId, reqItem.requirementName, reqItem.description),
    };

    const loadingKey = att.submittedRequirementId || att.storedFileId || reqItem.requirementId;
    if (fileUrl !== '') {
      setPreviewLoadingId(loadingKey);
      try {
        const [blobData, blobErr] = await storageService.downloadFileByUrl(fileUrl);
        if (blobErr === null && blobData instanceof Blob) {
          const objectUrl = typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function'
            ? URL.createObjectURL(blobData)
            : fileUrl;
          onPreviewFile?.({ ...docObj, uri: objectUrl }, displayLabel);
        } else {
          onPreviewFile?.(docObj, displayLabel);
        }
      } catch {
        onPreviewFile?.(docObj, displayLabel);
      } finally {
        setPreviewLoadingId(null);
      }
    }
  };

  return (
    <>
      <SectionHeader title={`REQUIREMENTS CHECKLIST (${requirements.length})`} />
      <View style={styles.infoBlock}>
        {requirements.length === 0 ? (
          <View style={styles.emptyReqs}>
            <Lucide name="folder" size={24} color={isDark ? colors.neutral[600] : colors.neutral[300]} />
            <Text style={[styles.emptyReqsText, { color: isDark ? colors.neutral[400] : colors.neutral[500] }]}>
              {isLoading ? "Loading requirements..." : "No specific requirements registered."}
            </Text>
          </View>
        ) : (
          requirements.map((reqItem) => {
            const attachments = getNormalizedAttachments(reqItem);
            const isAttached = attachments.length > 0;
            const isUploading = uploadingReqId === reqItem.requirementId;
            const isIdPhoto = isIdPhotoRequirement(
              reqItem.requirementId,
              reqItem.requirementName,
              reqItem.description
            );
            const canAddMore = isEditable && !isIdPhoto && attachments.length < MAX_ATTACHMENTS_PER_REQUIREMENT;

            return (
              <View key={reqItem.requirementId} style={[styles.reqItem, { borderBottomColor: isDark ? colors.neutral[800] : colors.neutral[100] }]}>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 6, marginBottom: 6 }}>
                  <Text style={[styles.reqLabel, { flex: 1, minWidth: 140, color: isDark ? colors.neutral[200] : colors.neutral[800] }]}>
                    {reqItem.requirementName}
                  </Text>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    {canAddMore && isAttached && (
                      <Pressable
                        disabled={isUploading}
                        onPress={() => handleUploadOrReplace(reqItem, 'add')}
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: 3,
                          paddingHorizontal: 8,
                          paddingVertical: 2,
                          borderRadius: 4,
                          backgroundColor: isDark ? 'rgba(59, 130, 246, 0.2)' : '#EFF6FF',
                          borderWidth: 1,
                          borderColor: isDark ? 'rgba(59, 130, 246, 0.4)' : '#BFDBFE',
                        }}
                      >
                        <Lucide name="plus" size={11} color={isDark ? colors.brand[400] : colors.brand[700]} />
                        <Text style={{ fontSize: 10.5, fontWeight: '700', color: isDark ? colors.brand[400] : colors.brand[700] }}>
                          {isUploading ? 'Uploading...' : 'Add File'}
                        </Text>
                      </Pressable>
                    )}
                    <View style={{ paddingHorizontal: 8, paddingVertical: 2, borderRadius: 4, backgroundColor: isAttached ? (isDark ? 'rgba(34, 197, 94, 0.2)' : '#DCFCE7') : (isDark ? 'rgba(234, 179, 8, 0.2)' : '#FEF9C3') }}>
                      <Text style={{ fontSize: 10, fontWeight: '700', color: isAttached ? '#22C55E' : (isDark ? '#EAB308' : '#CA8A04') }}>
                        {isAttached
                          ? attachments.length > 1
                            ? `${attachments.length} FILES`
                            : 'ATTACHED'
                          : 'PENDING'}
                      </Text>
                    </View>
                  </View>
                </View>

                {isAttached ? (
                  <View style={{ gap: 6 }}>
                    {attachments.map((att, attIdx) => {
                      const loadingKey = att.submittedRequirementId || att.storedFileId || reqItem.requirementId;
                      const isPreviewLoading = previewLoadingId === loadingKey;
                      const isDeleting = Boolean(att.submittedRequirementId && deletingAttachmentId === att.submittedRequirementId);
                      const isPdf = Boolean(att.contentType?.includes('pdf') || att.fileName?.toLowerCase().endsWith('.pdf'));

                      return (
                        <View
                          key={att.submittedRequirementId || att.storedFileId || `${reqItem.requirementId}-${attIdx}`}
                          style={[
                            styles.reqFileRow,
                            {
                              flexWrap: 'wrap',
                              paddingVertical: attachments.length > 1 ? 4 : 0,
                              paddingHorizontal: attachments.length > 1 ? 6 : 0,
                              borderRadius: 6,
                              backgroundColor:
                                attachments.length > 1
                                  ? isDark
                                    ? 'rgba(255,255,255,0.03)'
                                    : '#F8FAFC'
                                  : 'transparent',
                            },
                          ]}
                        >
                          <Lucide name={isPdf ? 'file-text' : 'image'} size={14} color={isDark ? colors.brand[400] : colors.brand[700]} />
                          <Text style={[styles.reqFilename, { minWidth: 120, color: isDark ? colors.neutral[300] : colors.neutral[700] }]} numberOfLines={1}>
                            {attachments.length > 1 ? `Page ${attIdx + 1}: ` : ''}{att.fileName || 'Attached Document'}
                          </Text>
                          <Pressable
                            disabled={isPreviewLoading}
                            onPress={() => void handlePreviewAttachment(reqItem, att, attIdx, attachments.length)}
                          >
                            <Text style={[styles.reqViewLink, { color: isDark ? colors.brand[400] : colors.brand[700] }]}>
                              {isPreviewLoading ? 'Loading...' : 'View'}
                            </Text>
                          </Pressable>
                          {isEditable && (
                            <Pressable
                              disabled={isUploading}
                              onPress={() => handleUploadOrReplace(reqItem, 'replace', att.submittedRequirementId)}
                            >
                              <Text style={[styles.reqViewLink, { color: isDark ? colors.brand[400] : colors.brand[700] }]}>
                                {isUploading ? 'Uploading...' : 'Replace'}
                              </Text>
                            </Pressable>
                          )}
                          {isEditable && typeof att.submittedRequirementId === 'string' && att.submittedRequirementId.trim() !== '' && (
                            <Pressable
                              disabled={isDeleting}
                              onPress={() => void handleDeleteAttachment(reqItem, att)}
                            >
                              <Text style={[styles.reqViewLink, { color: '#EF4444' }]}>
                                {isDeleting ? 'Removing...' : 'Remove'}
                              </Text>
                            </Pressable>
                          )}
                        </View>
                      );
                    })}
                  </View>
                ) : (
                  <View style={[styles.reqFileRow, { flexWrap: 'wrap' }]}>
                    <Lucide name="file" size={14} color={isDark ? colors.neutral[500] : colors.neutral[400]} />
                    <Text style={[styles.reqFilename, { minWidth: 120, color: isDark ? colors.neutral[400] : colors.neutral[500] }]} numberOfLines={1}>
                      No document file attached
                    </Text>
                    {isEditable && (
                      <Pressable disabled={isUploading} onPress={() => handleUploadOrReplace(reqItem, 'add')}>
                        <Text style={[styles.reqViewLink, { color: isDark ? colors.brand[400] : colors.brand[700] }]}>
                          {isUploading ? 'Uploading...' : 'Upload'}
                        </Text>
                      </Pressable>
                    )}
                  </View>
                )}
              </View>
            );
          })
        )}
      </View>

      {pendingIdCrop !== null && (
        <ImageCropRotateModal
          visible={true}
          imageUri={pendingIdCrop.uri}
          fileName={pendingIdCrop.fileName}
          title={`Crop 1×1 Photo · ${pendingIdCrop.reqItem.requirementName}`}
          mode="id-photo-1x1"
          onClose={closePendingIdCrop}
          onApply={(res) => {
            void handleApplyPendingIdCrop(res);
          }}
          allowDownload={false}
        />
      )}
    </>
  );
}
