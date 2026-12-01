import React from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import { Icon } from '@edge/ui';
import { ClientSoaOpPdfViewerProps } from './clientSoaOpPreviewTypes';
import { pdfStyles } from './styles/clientSoaOpPdfStyles';

export function ClientSoaOpPdfViewer({
  activeTab,
  canonicalFormNumber,
  issuedDocLabel,
  supportsGridView,
  isLoadingPdf,
  pdfError,
  pdfBlobUrl,
  onRetry,
  onSwitchToGrid,
  onDownloadCurrent,
}: ClientSoaOpPdfViewerProps) {
  const loadingDocTitle =
    activeTab === 'form'
      ? `Application Form (${canonicalFormNumber})`
      : activeTab === 'issued'
        ? issuedDocLabel
        : activeTab === 'soa'
          ? 'Statement of Account'
          : activeTab === 'op'
            ? 'Order of Payment'
            : 'Official Receipt';

  const iframeTitle = `Official ${loadingDocTitle} PDF`;

  const loadingIconName =
    activeTab === 'issued' ? 'award' : activeTab === 'or' ? 'check-circle' : 'file-text';
  const loadingIconColor =
    activeTab === 'form'
      ? '#1D4ED8'
      : activeTab === 'issued'
        ? '#6D28D9'
        : activeTab === 'or'
          ? '#059669'
          : '#0284C7';

  if (isLoadingPdf) {
    return (
      <View style={pdfStyles.pdfContainer}>
        <View style={pdfStyles.pdfLoadingBox}>
          <Icon name={loadingIconName} size={32} color={loadingIconColor} />
          <Text style={pdfStyles.pdfLoadingText}>
            Loading official {loadingDocTitle} PDF template...
          </Text>
        </View>
      </View>
    );
  }

  if (pdfError !== null) {
    return (
      <View style={pdfStyles.pdfContainer}>
        <View style={pdfStyles.pdfErrorBox}>
          <Icon name="alert-circle" size={32} color="#DC2626" />
          <Text style={pdfStyles.pdfErrorText}>{pdfError}</Text>
          <View style={pdfStyles.pdfErrorActions}>
            <TouchableOpacity style={pdfStyles.retryBtn} onPress={onRetry} activeOpacity={0.8}>
              <Icon name="refresh-cw" size={14} color="#FFFFFF" />
              <Text style={pdfStyles.retryBtnText}>Retry Loading</Text>
            </TouchableOpacity>
            {supportsGridView ? (
              <TouchableOpacity style={pdfStyles.switchGridBtn} onPress={onSwitchToGrid} activeOpacity={0.8}>
                <Text style={pdfStyles.switchGridBtnText}>Switch to Data View</Text>
              </TouchableOpacity>
            ) : (
              <TouchableOpacity style={pdfStyles.switchGridBtn} onPress={onDownloadCurrent} activeOpacity={0.8}>
                <Text style={pdfStyles.switchGridBtnText}>Download Official PDF</Text>
              </TouchableOpacity>
            )}
          </View>
        </View>
      </View>
    );
  }

  if (pdfBlobUrl !== null) {
    return (
      <View style={pdfStyles.pdfContainer}>
        {React.createElement('iframe', {
          src: pdfBlobUrl,
          style: { width: '100%', height: '100%', minHeight: '680px', border: 'none', borderRadius: '8px' },
          title: iframeTitle,
        })}
      </View>
    );
  }

  return null;
}
