import React from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import { Icon, TYPOGRAPHY, isIdPhotoRequirement } from '@edge/ui';
import {
  Application,
  ApplicationDocument,
  RawRequirement,
  isGeneratedPrintableDocument,
} from '../../data/applicationsData';
import { SectionCard } from '../../../../shared/formPreview';
import { DocumentPreviewFile } from '../../../../shared/components/DocumentPreviewModal';
import {
  prepareDocumentPreviewFile,
  downloadApplicationDocument,
} from '../../helpers/applicationDocumentActions';
import { MAX_ATTACHMENTS_PER_REQUIREMENT } from '../../../../shared/utils/uploadSlotHelpers';

interface ApplicantRequirementsCardProps {
  app: Application;
  docs: ApplicationDocument[];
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
}

function isRawRequirement(item: unknown): item is RawRequirement {
  return typeof item === 'object' && item !== null;
}

function isDocAvailable(doc: ApplicationDocument, matchedReq?: RawRequirement | null): boolean {
  if (Array.isArray(doc.attachments) && doc.attachments.length > 0) {
    return doc.attachments.some((att) => isDocAvailable(att, null));
  }
  const urlCandidate = doc.url !== undefined && doc.url !== null ? doc.url : matchedReq?.url;
  const storedCandidate = doc.storedFileId !== undefined && doc.storedFileId !== null ? doc.storedFileId : matchedReq?.storedFileId;

  const hasValidUrl =
    typeof urlCandidate === 'string' &&
    urlCandidate.trim() !== '' &&
    urlCandidate.trim().toLowerCase() !== 'none' &&
    urlCandidate.trim().toLowerCase() !== 'null' &&
    urlCandidate.trim().toLowerCase() !== 'undefined';

  const hasValidStoredId =
    typeof storedCandidate === 'string' &&
    storedCandidate.trim() !== '' &&
    storedCandidate.trim().toLowerCase() !== 'none' &&
    storedCandidate.trim().toLowerCase() !== 'null' &&
    storedCandidate.trim().toLowerCase() !== 'undefined';

  return hasValidUrl || hasValidStoredId;
}

function formatDocDate(isoDate?: string | null): string {
  if (!isoDate || typeof isoDate !== 'string') return '';
  try {
    const d = new Date(isoDate);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  } catch {
    return '';
  }
}

export function ApplicantRequirementsCard({
  app,
  docs,
  onPreviewCustomDoc,
  onDownloadDoc,
  previewLoadingId,
  setPreviewLoadingId,
  canEditRequirements = false,
  uploadingDocId,
  deletingAttachmentId,
  onUploadRequirement,
  onAddRequirementFiles,
  onDeleteRequirementAttachment,
}: ApplicantRequirementsCardProps) {
  const isMountedRef = React.useRef(true);

  React.useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const rawReq = React.useMemo<RawRequirement[]>(() => {
    const list: RawRequirement[] = [];
    const pushR = (r: RawRequirement | null | undefined) => {
      if (r && !list.some((e) => (r.id && e.id === r.id) || (r.storedFileId && e.storedFileId === r.storedFileId))) {
        list.push(r);
      }
    };
    const appRequirementsDynamic = typeof app === 'object' && app !== null && 'applicationRequirements' in app
      ? Reflect.get(app, 'applicationRequirements')
      : undefined;
    const topList = app.requirements || app.Requirements || app.documents || app.Documents || (Array.isArray(appRequirementsDynamic) ? appRequirementsDynamic : undefined);
    if (Array.isArray(topList)) topList.forEach(pushR);
    const appList = app.applicants || app.Applicants;
    if (Array.isArray(appList)) {
      appList.forEach((a) => {
        if (typeof a === 'object' && a !== null) {
          const reqKey = Object.keys(a).find(
            (k) => k.toLowerCase() === 'requirements' || k.toLowerCase() === 'documents' || k.toLowerCase() === 'applicationrequirements'
          );
          if (reqKey !== undefined) {
            const desc = Object.getOwnPropertyDescriptor(a, reqKey);
            const val = desc ? desc.value : undefined;
            if (Array.isArray(val)) {
              val.forEach((item: unknown) => {
                if (isRawRequirement(item)) {
                  pushR(item);
                }
              });
            }
          }
        }
      });
    }
    return list;
  }, [app]);

  const findMatchedReq = React.useCallback((doc: ApplicationDocument): RawRequirement | undefined => {
    return rawReq.find(
      (r) =>
        r.id === doc.id ||
        (typeof r.url === 'string' && r.url.includes(doc.id)) ||
        (typeof r.storedFileId === 'string' && r.storedFileId === doc.storedFileId) ||
        (typeof r.name === 'string' && typeof doc.name === 'string' && r.name.toLowerCase() === doc.name.toLowerCase()) ||
        (typeof r.requirementId === 'string' && typeof doc.requirementId === 'string' && r.requirementId === doc.requirementId)
    );
  }, [rawReq]);

  const requirementDocs = React.useMemo(
    () => docs.filter((d) => !isGeneratedPrintableDocument(d)),
    [docs]
  );

  const availableDocsCount = requirementDocs.filter((d) => isDocAvailable(d, findMatchedReq(d))).length;
  const unavailableDocsCount = requirementDocs.length - availableDocsCount;

  const handlePreviewAttachment = async (targetDoc: ApplicationDocument, matched?: RawRequirement) => {
    if (isMountedRef.current) {
      setPreviewLoadingId(targetDoc.id);
    }
    try {
      const previewFile = await prepareDocumentPreviewFile(targetDoc, app, matched);
      if (isMountedRef.current) {
        onPreviewCustomDoc(previewFile);
      }
    } catch (fetchErr) {
      console.warn('[ApplicantRequirementsCard] Could not fetch file preview:', fetchErr);
      if (isMountedRef.current) {
        onPreviewCustomDoc({
          uri: '',
          name: targetDoc.name,
          category: targetDoc.category,
          size: targetDoc.size,
          type: targetDoc.type,
          referenceNumber: app.referenceNumber || 'NTC-REQ-2026',
          serviceName: app.serviceName || 'Standard Licensing Application',
          applicantName: app.mode === 'BULK' ? app.companyName || 'Applicant' : app.applicantName || 'Applicant',
          uploadedAt: targetDoc.uploadedAt || app.submittedAt,
          requirementId: targetDoc.requirementId ?? matched?.requirementId,
          serviceVariantRequirementId: targetDoc.serviceVariantRequirementId ?? matched?.serviceVariantRequirementId,
          submittedRequirementId: targetDoc.submittedRequirementId,
          applicantId: targetDoc.applicantId ?? matched?.applicantId,
        });
      }
    } finally {
      if (isMountedRef.current) {
        setPreviewLoadingId(null);
      }
    }
  };

  const handleDownloadAttachment = async (targetDoc: ApplicationDocument, matched?: RawRequirement) => {
    if (onDownloadDoc !== undefined) {
      onDownloadDoc(targetDoc);
    } else {
      await downloadApplicationDocument(targetDoc, app, matched);
    }
  };

  return (
    <SectionCard
      icon="paperclip"
      title="Uploaded Supporting Documents"
      accentColor="#059669"
    >
      {requirementDocs.length === 0 ? (
        <View
          style={{
            backgroundColor: '#FEF9C3',
            borderColor: '#FDE047',
            borderWidth: 1,
            borderRadius: 8,
            padding: 12,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 8,
          }}
        >
          <Icon name="alert-triangle" size={14} color="#92400E" />
          <Text
            style={{
              fontFamily: TYPOGRAPHY.fonts.primary,
              fontSize: 12,
              color: '#92400E',
              flex: 1,
            }}
          >
            No supporting documents found for this application.
          </Text>
        </View>
      ) : (
        <View style={{ gap: 8 }}>
          {requirementDocs.map((doc, idx) => {
            const matched = findMatchedReq(doc);
            const attachments =
              Array.isArray(doc.attachments) && doc.attachments.length > 0
                ? doc.attachments
                : isDocAvailable(doc, matched)
                ? [doc]
                : [];
            const hasFile = attachments.length > 0;
            const reqTitle = doc.requirementName || doc.name;
            const isIdPhoto = isIdPhotoRequirement(
              doc.requirementId || matched?.requirementId,
              reqTitle
            );
            const canAddMore =
              canEditRequirements &&
              !isIdPhoto &&
              onAddRequirementFiles !== undefined &&
              attachments.length < MAX_ATTACHMENTS_PER_REQUIREMENT;

            return (
              <View
                key={doc.id || `doc-${idx}`}
                style={{
                  backgroundColor: hasFile ? '#F0FDF4' : '#FFFDF5',
                  borderWidth: 1,
                  borderColor: hasFile ? '#BBF7D0' : '#FED7AA',
                  borderRadius: 10,
                  padding: 12,
                  gap: 8,
                }}
              >
                {/* Requirement Header Row */}
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                  <View
                    style={{
                      width: 26,
                      height: 26,
                      borderRadius: 13,
                      backgroundColor: hasFile ? '#DCFCE7' : '#FFEDD5',
                      justifyContent: 'center',
                      alignItems: 'center',
                    }}
                  >
                    <Text
                      style={{
                        fontFamily: TYPOGRAPHY.fonts.primary,
                        fontSize: 11,
                        fontWeight: '800',
                        color: hasFile ? '#166534' : '#9A3412',
                      }}
                    >
                      {idx + 1}
                    </Text>
                  </View>

                  <View style={{ flex: 1, minWidth: 160 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <Text
                        style={{
                          fontFamily: TYPOGRAPHY.fonts.primary,
                          fontSize: 13,
                          fontWeight: '700',
                          color: hasFile ? '#166534' : '#9A3412',
                        }}
                      >
                        {reqTitle}
                      </Text>
                      {attachments.length > 1 && (
                        <View
                          style={{
                            backgroundColor: '#DCFCE7',
                            borderWidth: 1,
                            borderColor: '#86EFAC',
                            borderRadius: 999,
                            paddingHorizontal: 7,
                            paddingVertical: 1,
                          }}
                        >
                          <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 10.5, fontWeight: '700', color: '#166534' }}>
                            {attachments.length} files
                          </Text>
                        </View>
                      )}
                    </View>
                  </View>

                  {hasFile ? (
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      {canAddMore && (
                        <TouchableOpacity
                          onPress={() => onAddRequirementFiles(doc, matched)}
                          disabled={uploadingDocId === doc.id}
                          style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            backgroundColor: '#1D4ED8',
                            paddingVertical: 5,
                            paddingHorizontal: 10,
                            borderRadius: 8,
                            gap: 4,
                          }}
                          activeOpacity={0.75}
                        >
                          <Icon name={uploadingDocId === doc.id ? 'loader' : 'plus'} size={12} color="#FFFFFF" />
                          <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 11, fontWeight: '700', color: '#FFFFFF' }}>
                            {uploadingDocId === doc.id ? 'Uploading...' : 'Add File'}
                          </Text>
                        </TouchableOpacity>
                      )}
                      <Icon name="check-circle" size={16} color="#16A34A" />
                    </View>
                  ) : (
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <View
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          backgroundColor: '#FEF2F2',
                          borderWidth: 1,
                          borderColor: '#FECACA',
                          paddingVertical: 4,
                          paddingHorizontal: 8,
                          borderRadius: 6,
                          gap: 4,
                        }}
                      >
                        <Icon name="alert-circle" size={12} color="#DC2626" />
                        <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 11, fontWeight: '700', color: '#DC2626' }}>
                          Not attached
                        </Text>
                      </View>
                      {canEditRequirements && onUploadRequirement !== undefined && (
                        <TouchableOpacity
                          onPress={() =>
                            !isIdPhoto && onAddRequirementFiles !== undefined
                              ? onAddRequirementFiles(doc, matched)
                              : onUploadRequirement(doc, matched)
                          }
                          disabled={uploadingDocId === doc.id}
                          style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            backgroundColor: '#1D4ED8',
                            paddingVertical: 5,
                            paddingHorizontal: 10,
                            borderRadius: 8,
                            gap: 4,
                          }}
                          activeOpacity={0.75}
                        >
                          <Icon name={uploadingDocId === doc.id ? 'loader' : 'upload'} size={12} color="#FFFFFF" />
                          <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 11, fontWeight: '700', color: '#FFFFFF' }}>
                            {uploadingDocId === doc.id ? 'Uploading...' : 'Upload'}
                          </Text>
                        </TouchableOpacity>
                      )}
                    </View>
                  )}
                </View>

                {/* Attached Files Sub-rows */}
                {hasFile && (
                  <View style={{ gap: 6, paddingLeft: 36 }}>
                    {attachments.map((att, attIdx) => {
                      const isLoading = previewLoadingId === att.id;
                      const isDeleting = Boolean(att.submittedRequirementId && deletingAttachmentId === att.submittedRequirementId);
                      const dateText = formatDocDate(att.uploadedAt);

                      return (
                        <View
                          key={att.submittedRequirementId || att.id || `att-${attIdx}`}
                          style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 8,
                            flexWrap: 'wrap',
                            backgroundColor: '#FFFFFF',
                            borderWidth: 1,
                            borderColor: '#DCFCE7',
                            borderRadius: 8,
                            paddingVertical: 8,
                            paddingHorizontal: 10,
                          }}
                        >
                          <View style={{ flex: 1, minWidth: 150 }}>
                            <Text
                              style={{
                                fontFamily: TYPOGRAPHY.fonts.primary,
                                fontSize: 12,
                                fontWeight: '600',
                                color: '#0F172A',
                              }}
                              numberOfLines={1}
                            >
                              {attachments.length > 1 ? `Page ${attIdx + 1}: ` : ''}{att.name}
                            </Text>
                            <Text
                              style={{
                                fontFamily: TYPOGRAPHY.fonts.primary,
                                fontSize: 11,
                                color: '#64748B',
                                marginTop: 1,
                              }}
                            >
                              {att.type} · {att.size}{dateText ? ` · ${dateText}` : ''}
                            </Text>
                          </View>

                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                            <TouchableOpacity
                              onPress={() => void handlePreviewAttachment(att, matched)}
                              disabled={isLoading}
                              style={{
                                flexDirection: 'row',
                                alignItems: 'center',
                                backgroundColor: '#EFF6FF',
                                borderWidth: 1,
                                borderColor: '#BFDBFE',
                                paddingVertical: 5,
                                paddingHorizontal: 10,
                                borderRadius: 8,
                              }}
                              activeOpacity={0.7}
                            >
                              <Icon name={isLoading ? 'loader' : 'eye'} size={13} color={isLoading ? '#94A3B8' : '#1D4ED8'} style={{ marginRight: 4 }} />
                              <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 11, fontWeight: '700', color: isLoading ? '#94A3B8' : '#1D4ED8' }}>
                                {isLoading ? 'Loading...' : 'View'}
                              </Text>
                            </TouchableOpacity>

                            <TouchableOpacity
                              onPress={() => void handleDownloadAttachment(att, matched)}
                              style={{
                                flexDirection: 'row',
                                alignItems: 'center',
                                backgroundColor: '#FFFFFF',
                                borderWidth: 1,
                                borderColor: '#CBD5E1',
                                paddingVertical: 5,
                                paddingHorizontal: 10,
                                borderRadius: 8,
                              }}
                              activeOpacity={0.7}
                            >
                              <Icon name="download" size={13} color="#475569" style={{ marginRight: 4 }} />
                              <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 11, fontWeight: '600', color: '#475569' }}>
                                Download
                              </Text>
                            </TouchableOpacity>

                            {canEditRequirements && onUploadRequirement !== undefined && (
                              <TouchableOpacity
                                onPress={() => onUploadRequirement(att, matched, att.submittedRequirementId)}
                                disabled={uploadingDocId === att.id || uploadingDocId === doc.id}
                                style={{
                                  flexDirection: 'row',
                                  alignItems: 'center',
                                  backgroundColor: '#FFFBEB',
                                  borderWidth: 1,
                                  borderColor: '#FDE68A',
                                  paddingVertical: 5,
                                  paddingHorizontal: 10,
                                  borderRadius: 8,
                                }}
                                activeOpacity={0.7}
                              >
                                <Icon name="upload" size={13} color="#B45309" style={{ marginRight: 4 }} />
                                <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 11, fontWeight: '700', color: '#B45309' }}>
                                  Replace
                                </Text>
                              </TouchableOpacity>
                            )}

                            {canEditRequirements &&
                              onDeleteRequirementAttachment !== undefined &&
                              typeof att.submittedRequirementId === 'string' &&
                              att.submittedRequirementId.trim() !== '' && (
                                <TouchableOpacity
                                  onPress={() => onDeleteRequirementAttachment(att, att.submittedRequirementId || '')}
                                  disabled={isDeleting}
                                  style={{
                                    flexDirection: 'row',
                                    alignItems: 'center',
                                    backgroundColor: '#FEF2F2',
                                    borderWidth: 1,
                                    borderColor: '#FECACA',
                                    paddingVertical: 5,
                                    paddingHorizontal: 8,
                                    borderRadius: 8,
                                  }}
                                  activeOpacity={0.7}
                                >
                                  <Icon name={isDeleting ? 'loader' : 'trash-2'} size={13} color="#DC2626" />
                                </TouchableOpacity>
                              )}
                          </View>
                        </View>
                      );
                    })}
                  </View>
                )}
              </View>
            );
          })}

          <View
            style={{
              flexDirection: 'row',
              justifyContent: 'flex-end',
              marginTop: 4,
            }}
          >
            <View
              style={{
                backgroundColor: unavailableDocsCount === 0 ? '#DCFCE7' : '#FEF3C7',
                borderColor: unavailableDocsCount === 0 ? '#86EFAC' : '#FDE047',
                borderWidth: 1,
                borderRadius: 20,
                paddingHorizontal: 12,
                paddingVertical: 4,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 5,
              }}
            >
              <Icon name="paperclip" size={11} color={unavailableDocsCount === 0 ? '#166534' : '#92400E'} />
              <Text
                style={{
                  fontFamily: TYPOGRAPHY.fonts.primary,
                  fontSize: 11,
                  fontWeight: '700',
                  color: unavailableDocsCount === 0 ? '#166534' : '#92400E',
                }}
              >
                {unavailableDocsCount === 0
                  ? `${requirementDocs.length} requirement${requirementDocs.length !== 1 ? 's' : ''} attached`
                  : `${availableDocsCount} attached · ${unavailableDocsCount} missing`}
              </Text>
            </View>
          </View>
        </View>
      )}
    </SectionCard>
  );
}
