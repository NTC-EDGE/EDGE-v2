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

interface BulkApplicantDocListProps {
  app?: Application;
  selectedApplicantDocs: ApplicationDocument[];
  onPreviewDoc: (doc: ApplicationDocument) => void;
  onPreviewCustomDoc: (doc: DocumentPreviewFile) => void;
  onDownloadDoc?: (doc: ApplicationDocument) => void;
  previewLoadingId?: string | null;
  setPreviewLoadingId?: (id: string | null) => void;
  canEditRequirements?: boolean;
  uploadingDocId?: string | null;
  deletingAttachmentId?: string | null;
  onUploadRequirement?: (doc: ApplicationDocument, matchedReq?: RawRequirement, replaceSubmittedRequirementId?: string) => void;
  onAddRequirementFiles?: (doc: ApplicationDocument, matchedReq?: RawRequirement) => void;
  onDeleteRequirementAttachment?: (doc: ApplicationDocument, submittedRequirementId: string) => void;
}

function isDocAvailable(doc: ApplicationDocument): boolean {
  if (Array.isArray(doc.attachments) && doc.attachments.length > 0) {
    return doc.attachments.some(isDocAvailable);
  }
  const hasValidUrl =
    typeof doc.url === 'string' &&
    doc.url.trim() !== '' &&
    doc.url.trim().toLowerCase() !== 'none' &&
    doc.url.trim().toLowerCase() !== 'null' &&
    doc.url.trim().toLowerCase() !== 'undefined';

  const hasValidStoredId =
    typeof doc.storedFileId === 'string' &&
    doc.storedFileId.trim() !== '' &&
    doc.storedFileId.trim().toLowerCase() !== 'none' &&
    doc.storedFileId.trim().toLowerCase() !== 'null' &&
    doc.storedFileId.trim().toLowerCase() !== 'undefined';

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

export function BulkApplicantDocList({
  app,
  selectedApplicantDocs,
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
}: BulkApplicantDocListProps) {
  const isMountedRef = React.useRef(true);

  React.useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const requirementDocs = React.useMemo(
    () => selectedApplicantDocs.filter((d) => !isGeneratedPrintableDocument(d)),
    [selectedApplicantDocs]
  );

  if (requirementDocs.length === 0) return null;

  const availableDocsCount = requirementDocs.filter(isDocAvailable).length;
  const unavailableDocsCount = requirementDocs.length - availableDocsCount;

  const handlePreviewAttachment = async (targetDoc: ApplicationDocument) => {
    if (setPreviewLoadingId !== undefined && isMountedRef.current) {
      setPreviewLoadingId(targetDoc.id);
    }
    try {
      const previewFile = await prepareDocumentPreviewFile(targetDoc, app, null);
      if (isMountedRef.current) {
        onPreviewCustomDoc(previewFile);
      }
    } catch (err) {
      console.warn('[BulkApplicantDocList] Preview preparation error:', err);
      if (isMountedRef.current) {
        onPreviewCustomDoc({
          uri: '',
          name: targetDoc.name,
          category: targetDoc.category,
          size: targetDoc.size,
          type: targetDoc.type,
          referenceNumber: app?.referenceNumber || 'NTC-REQ-2026',
          serviceName: app?.serviceName || 'Standard Licensing Application',
          applicantName: app?.companyName || 'Applicant',
          uploadedAt: targetDoc.uploadedAt || app?.submittedAt,
          requirementId: targetDoc.requirementId,
          serviceVariantRequirementId: targetDoc.serviceVariantRequirementId,
          submittedRequirementId: targetDoc.submittedRequirementId,
          applicantId: targetDoc.applicantId,
        });
      }
    } finally {
      if (setPreviewLoadingId !== undefined && isMountedRef.current) {
        setPreviewLoadingId(null);
      }
    }
  };

  const handleDownloadAttachment = async (targetDoc: ApplicationDocument) => {
    if (onDownloadDoc !== undefined) {
      onDownloadDoc(targetDoc);
    } else {
      await downloadApplicationDocument(targetDoc, app, null);
    }
  };

  return (
    <SectionCard
      icon="paperclip"
      title="Uploaded Supporting Documents"
      accentColor="#059669"
    >
      <View style={{ gap: 10 }}>
        {requirementDocs.map((doc, dIdx) => {
          const attachments =
            Array.isArray(doc.attachments) && doc.attachments.length > 0
              ? doc.attachments
              : isDocAvailable(doc)
              ? [doc]
              : [];
          const hasFile = attachments.length > 0;
          const reqTitle = doc.requirementName || doc.name;
          const isIdPhoto = isIdPhotoRequirement(doc.requirementId, reqTitle);
          const canAddMore =
            canEditRequirements &&
            !isIdPhoto &&
            onAddRequirementFiles !== undefined &&
            attachments.length < MAX_ATTACHMENTS_PER_REQUIREMENT;

          return (
            <View
              key={doc.id || `doc-req-${dIdx}`}
              style={{
                backgroundColor: hasFile ? '#F8FAFC' : '#FFFDF5',
                borderWidth: 1,
                borderColor: hasFile ? '#E2E8F0' : '#FED7AA',
                borderRadius: 10,
                padding: 12,
                gap: 8,
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
                  <View
                    style={{
                      width: 32,
                      height: 32,
                      borderRadius: 8,
                      backgroundColor: hasFile ? '#EFF6FF' : '#FFEDD5',
                      justifyContent: 'center',
                      alignItems: 'center',
                    }}
                  >
                    <Icon
                      name={hasFile ? 'file-text' : 'alert-triangle'}
                      size={16}
                      color={hasFile ? '#1D4ED8' : '#EA580C'}
                    />
                  </View>
                  <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <Text
                      style={{
                        fontFamily: TYPOGRAPHY.fonts.primary,
                        fontSize: 13,
                        fontWeight: '600',
                        color: hasFile ? '#0F172A' : '#9A3412',
                      }}
                    >
                      {reqTitle}
                    </Text>
                    {attachments.length > 1 && (
                      <View
                        style={{
                          backgroundColor: '#DBEAFE',
                          borderWidth: 1,
                          borderColor: '#93C5FD',
                          borderRadius: 999,
                          paddingHorizontal: 7,
                          paddingVertical: 1,
                        }}
                      >
                        <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 10.5, fontWeight: '700', color: '#1D4ED8' }}>
                          {attachments.length} files
                        </Text>
                      </View>
                    )}
                  </View>
                </View>

                {canAddMore && (
                  <TouchableOpacity
                    onPress={() => onAddRequirementFiles(doc)}
                    disabled={uploadingDocId === doc.id}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 4,
                      backgroundColor: '#1D4ED8',
                      paddingHorizontal: 10,
                      paddingVertical: 5,
                      borderRadius: 8,
                    }}
                    activeOpacity={0.75}
                  >
                    <Icon name={uploadingDocId === doc.id ? 'loader' : 'plus'} size={12} color="#FFFFFF" />
                    <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 11, fontWeight: '700', color: '#FFFFFF' }}>
                      {uploadingDocId === doc.id ? 'Uploading...' : 'Add File'}
                    </Text>
                  </TouchableOpacity>
                )}

                {!hasFile && (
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
                            ? onAddRequirementFiles(doc)
                            : onUploadRequirement(doc)
                        }
                        disabled={uploadingDocId === doc.id}
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: 4,
                          backgroundColor: '#1D4ED8',
                          paddingHorizontal: 10,
                          paddingVertical: 5,
                          borderRadius: 8,
                        }}
                        activeOpacity={0.7}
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

              {hasFile && (
                <View style={{ gap: 6, paddingLeft: 42 }}>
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
                          borderColor: '#E2E8F0',
                          borderRadius: 8,
                          paddingVertical: 8,
                          paddingHorizontal: 10,
                        }}
                      >
                        <View style={{ flex: 1, minWidth: 140 }}>
                          <Text
                            style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 12, fontWeight: '600', color: '#0F172A' }}
                            numberOfLines={1}
                          >
                            {attachments.length > 1 ? `Page ${attIdx + 1}: ` : ''}{att.name}
                          </Text>
                          <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 11, color: '#64748B', marginTop: 1 }}>
                            {att.type} · {att.size}{dateText ? ` · ${dateText}` : ''}
                          </Text>
                        </View>

                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          <TouchableOpacity
                            onPress={() => void handlePreviewAttachment(att)}
                            disabled={isLoading}
                            style={{
                              flexDirection: 'row',
                              alignItems: 'center',
                              gap: 4,
                              backgroundColor: '#EFF6FF',
                              borderWidth: 1,
                              borderColor: '#BFDBFE',
                              paddingHorizontal: 10,
                              paddingVertical: 5,
                              borderRadius: 8,
                            }}
                            activeOpacity={0.7}
                          >
                            <Icon name={isLoading ? 'loader' : 'eye'} size={13} color={isLoading ? '#94A3B8' : '#1D4ED8'} />
                            <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 11, fontWeight: '700', color: isLoading ? '#94A3B8' : '#1D4ED8' }}>
                              {isLoading ? 'Loading...' : 'View'}
                            </Text>
                          </TouchableOpacity>

                          <TouchableOpacity
                            onPress={() => void handleDownloadAttachment(att)}
                            style={{
                              flexDirection: 'row',
                              alignItems: 'center',
                              gap: 4,
                              backgroundColor: '#FFFFFF',
                              borderWidth: 1,
                              borderColor: '#CBD5E1',
                              paddingHorizontal: 10,
                              paddingVertical: 5,
                              borderRadius: 8,
                            }}
                            activeOpacity={0.7}
                          >
                            <Icon name="download" size={13} color="#475569" />
                            <Text style={{ fontFamily: TYPOGRAPHY.fonts.primary, fontSize: 11, fontWeight: '600', color: '#475569' }}>
                              Download
                            </Text>
                          </TouchableOpacity>

                          {canEditRequirements && onUploadRequirement !== undefined && (
                            <TouchableOpacity
                              onPress={() => onUploadRequirement(att, undefined, att.submittedRequirementId)}
                              disabled={uploadingDocId === att.id || uploadingDocId === doc.id}
                              style={{
                                flexDirection: 'row',
                                alignItems: 'center',
                                gap: 4,
                                backgroundColor: '#FFFBEB',
                                borderWidth: 1,
                                borderColor: '#FDE68A',
                                paddingHorizontal: 10,
                                paddingVertical: 5,
                                borderRadius: 8,
                              }}
                              activeOpacity={0.7}
                            >
                              <Icon name="upload" size={13} color="#B45309" />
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
                                  paddingHorizontal: 8,
                                  paddingVertical: 5,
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
    </SectionCard>
  );
}
