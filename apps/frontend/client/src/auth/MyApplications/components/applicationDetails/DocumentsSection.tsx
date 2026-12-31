import React, { useState } from 'react';
import { ActivityIndicator, View, Text, TouchableOpacity, Platform, useWindowDimensions } from 'react-native';
import { Icon } from '@edge/ui';
import { applicationService, buildAuthenticatedPrintUrl } from '@edge/api';
import { Application, ApplicationDocument, RawRequirement } from '../../data/applicationsData';
import { styles } from './applicationDetailsStyles';
import { DocumentPreviewFile } from '../../../../shared/components/DocumentPreviewModal';
import {
  prepareDocumentPreviewFile,
  downloadApplicationDocument,
} from '../../helpers/applicationDocumentActions';

interface DocumentsSectionProps {
  app: Application;
  docs: ApplicationDocument[];
  onPreviewDoc: (doc: ApplicationDocument) => void;
  onPreviewCustomDoc: (doc: DocumentPreviewFile) => void;
  onDownloadDoc?: (doc: ApplicationDocument) => void;
  previewLoadingId: string | null;
  setPreviewLoadingId: (id: string | null) => void;
  isFeedbackPending?: boolean;
}

export function DocumentsSection({
  app,
  docs,
  onPreviewDoc,
  onPreviewCustomDoc,
  onDownloadDoc,
  previewLoadingId,
  setPreviewLoadingId,
  isFeedbackPending = false,
}: DocumentsSectionProps) {
  const { width } = useWindowDimensions();
  const isMobile = width < 640;
  const isMountedRef = React.useRef(true);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  React.useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  return (
    <View style={styles.tabContentList}>
      <View style={styles.docHeaderContainer}>
        <Text style={styles.docHeaderTitle}>Attached & Issued Documents</Text>
        <Text style={styles.docHeaderSubtitle}>
          Preview official application documents, admission slips, receipts, and permits below.
        </Text>
      </View>

      {docs.map((doc) => {
        const isLoading = previewLoadingId === doc.id;

        const isIssuedPermit =
          doc.category === 'ISSUED_PERMIT' ||
          doc.category === 'ADMISSION_SLIP' ||
          doc.id.toLowerCase().startsWith('official-issued-license-');
        const isLockedByFeedback = isIssuedPermit && isFeedbackPending;

        const handlePreview = async () => {
          if (isIssuedPermit) {
            onPreviewDoc(doc);
            return;
          }

          const rawReq = app.requirements ?? app.Requirements ?? [];
          const matched = rawReq.find(
            (r) => r.id === doc.id || (r.url !== undefined && r.url.includes(doc.id))
          );

          if (isMountedRef.current) {
            setPreviewLoadingId(doc.id);
          }
          try {
            const previewFile = await prepareDocumentPreviewFile(doc, app, matched);
            if (isMountedRef.current) {
              onPreviewCustomDoc(previewFile);
            }
          } catch (fetchErr) {
            console.warn('[DocumentsSection] Could not fetch file preview:', fetchErr);
            if (isMountedRef.current) {
              onPreviewCustomDoc({
                uri: '',
                name: doc.name,
                category: doc.category,
                size: doc.size,
                type: doc.type,
                referenceNumber: app.referenceNumber || 'NTC-REQ-2026',
                serviceName: app.serviceName || 'Standard Licensing Application',
                applicantName: app.applicantName || 'Applicant',
                uploadedAt: doc.uploadedAt || app.submittedAt,
              });
            }
          } finally {
            if (isMountedRef.current) {
              setPreviewLoadingId(null);
            }
          }
        };

        const handleDownload = async () => {
          if (isLockedByFeedback) {
            onPreviewDoc(doc);
            return;
          }
          if (downloadingId === doc.id) {
            return;
          }
          setDownloadingId(doc.id);
          try {
            if (onDownloadDoc !== undefined) {
              await Promise.resolve(onDownloadDoc(doc));
            } else {
              if (isIssuedPermit && Platform.OS === 'web' && typeof window !== 'undefined' && app.id) {
                const [pdfBlob, pdfErr] = await applicationService.previewIssuedDocumentPdf(app.id);
                if (pdfBlob !== null && pdfErr === null && typeof URL !== 'undefined') {
                  const blobUrl = URL.createObjectURL(new Blob([pdfBlob], { type: 'application/pdf' }));
                  window.open(blobUrl, '_blank');
                  setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
                  return;
                }
                const authUrl = await buildAuthenticatedPrintUrl(applicationService.getIssuedDocumentPrintUrl(app.id));
                window.open(authUrl, '_blank');
                return;
              }
              const rawReq = app.requirements ?? app.Requirements ?? [];
              const matched = rawReq.find(
                (r) => r.id === doc.id || (r.url !== undefined && r.url.includes(doc.id))
              );
              await downloadApplicationDocument(doc, app, matched);
            }
          } finally {
            if (isMountedRef.current) {
              setDownloadingId((curr) => (curr === doc.id ? null : curr));
            }
          }
        };

        return (
          <View
            key={doc.id}
            style={[
              styles.docRowCard,
              isMobile && { flexDirection: 'column', alignItems: 'stretch', gap: 12, padding: 14 },
              isLockedByFeedback
                ? {
                    borderColor: '#F59E0B',
                    backgroundColor: '#FFFBEB',
                    borderWidth: 1.5,
                  }
                : isIssuedPermit
                  ? {
                      borderColor: '#059669',
                      backgroundColor: '#F0FDF4',
                      borderWidth: 1.5,
                    }
                  : undefined,
            ]}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, flex: isMobile ? undefined : 1, minWidth: 0 }}>
              <View
                style={[
                  styles.docIconBox,
                  isLockedByFeedback
                    ? { backgroundColor: '#FEF3C7' }
                    : isIssuedPermit
                      ? { backgroundColor: '#DCFCE7' }
                      : undefined,
                ]}
              >
                <Icon
                  name={isLockedByFeedback ? 'lock' : isIssuedPermit ? 'award' : 'file-text'}
                  size={20}
                  color={isLockedByFeedback ? '#B45309' : isIssuedPermit ? '#059669' : '#1D4ED8'}
                />
              </View>

              <View style={[styles.docInfoCol, { minWidth: 0 }]}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 2, flexWrap: 'wrap' }}>
                  <Text style={[styles.docNameText, { flexShrink: 1 }]} numberOfLines={isMobile ? 2 : 1}>
                    {doc.name}
                  </Text>
                  {isIssuedPermit && (
                    <View
                      style={{
                        backgroundColor: isLockedByFeedback ? '#D97706' : '#059669',
                        paddingHorizontal: 6,
                        paddingVertical: 1,
                        borderRadius: 4,
                      }}
                    >
                      <Text
                        style={{
                          color: '#FFFFFF',
                          fontSize: 9,
                          fontWeight: 'bold',
                          letterSpacing: 0.5,
                        }}
                      >
                        {isLockedByFeedback ? 'FEEDBACK REQUIRED' : 'OFFICIAL'}
                      </Text>
                    </View>
                  )}
                </View>
                <Text
                  style={[
                    styles.docSubtext,
                    isLockedByFeedback
                      ? { color: '#92400E' }
                      : isIssuedPermit
                        ? { color: '#059669' }
                        : undefined,
                  ]}
                >
                  {isLockedByFeedback
                    ? 'Complete ARTA feedback to unlock and download'
                    : isIssuedPermit
                      ? 'OFFICIALLY ISSUED STATUTORY PERMIT · PDF'
                      : `${doc.category.replace('_', ' ')} · ${doc.size} · ${doc.type}`}
                </Text>
              </View>
            </View>

            <View style={[styles.docActionsRowGroup, isMobile && { width: '100%' }]}>
              <TouchableOpacity
                onPress={handlePreview}
                style={[
                  styles.docPreviewPillBtn,
                  isMobile && { flex: 1, justifyContent: 'center' },
                  isLockedByFeedback
                    ? { borderColor: '#FCD34D', backgroundColor: '#FEF3C7' }
                    : isIssuedPermit
                      ? { borderColor: '#A7F3D0', backgroundColor: '#ECFDF5' }
                      : undefined,
                ]}
                activeOpacity={0.8}
                disabled={isLoading}
              >
                {isLoading ? (
                  <ActivityIndicator size="small" color="#94A3B8" />
                ) : (
                  <Icon
                    name={isLockedByFeedback ? 'lock' : 'eye'}
                    size={14}
                    color={
                      isLockedByFeedback
                        ? '#B45309'
                        : isIssuedPermit
                          ? '#059669'
                          : '#1D4ED8'
                    }
                  />
                )}
                <Text
                  style={[
                    styles.docPreviewPillBtnText,
                    isLoading && { color: '#94A3B8' },
                    isLockedByFeedback
                      ? { color: '#92400E' }
                      : isIssuedPermit
                        ? { color: '#059669' }
                        : undefined,
                  ]}
                >
                  {isLoading ? 'Loading...' : isLockedByFeedback ? 'Unlock' : 'Preview'}
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => void handleDownload()}
                disabled={downloadingId === doc.id}
                style={[
                  styles.docDownloadBtn,
                  isMobile && { flex: 1, justifyContent: 'center' },
                  downloadingId === doc.id && { opacity: 0.7 },
                  isLockedByFeedback
                    ? { backgroundColor: '#0F2C59', borderColor: '#0F2C59' }
                    : isIssuedPermit
                      ? { backgroundColor: '#059669', borderColor: '#059669' }
                      : undefined,
                ]}
                activeOpacity={0.8}
              >
                {downloadingId === doc.id ? (
                  <ActivityIndicator size="small" color={isIssuedPermit ? '#FFFFFF' : '#475569'} />
                ) : (
                  <Icon
                    name={isLockedByFeedback ? 'clipboard' : 'download'}
                    size={14}
                    color={isIssuedPermit ? '#FFFFFF' : '#475569'}
                  />
                )}
                <Text
                  style={[
                    styles.docDownloadBtnText,
                    isIssuedPermit && { color: '#FFFFFF', fontWeight: 'bold' },
                  ]}
                >
                  {downloadingId === doc.id ? 'Downloading...' : isLockedByFeedback ? 'Complete Feedback' : 'Download'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        );
      })}
    </View>
  );
}
