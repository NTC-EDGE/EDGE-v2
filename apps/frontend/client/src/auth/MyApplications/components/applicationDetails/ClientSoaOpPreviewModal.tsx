import React from 'react';
import { Modal, View, ScrollView, Platform, useWindowDimensions, Text, TouchableOpacity } from 'react-native';
import { Icon, TYPOGRAPHY } from '@edge/ui';
import { ClientReportTab, ClientSoaOpPreviewModalProps } from './clientSoaOpPreview/clientSoaOpPreviewTypes';
import { useClientSoaOpPreview } from './clientSoaOpPreview/useClientSoaOpPreview';
import { ClientSoaOpHeader } from './clientSoaOpPreview/ClientSoaOpHeader';
import { ClientSoaOpDropdownMenu } from './clientSoaOpPreview/ClientSoaOpDropdownMenu';
import { ClientSoaOpTabs } from './clientSoaOpPreview/ClientSoaOpTabs';
import { ClientSoaOpPdfViewer } from './clientSoaOpPreview/ClientSoaOpPdfViewer';
import { ClientSoaOpPaperHeader } from './clientSoaOpPreview/ClientSoaOpPaperHeader';
import { ClientSoaDataView } from './clientSoaOpPreview/ClientSoaDataView';
import { ClientOpDataView } from './clientSoaOpPreview/ClientOpDataView';
import { ClientOrDataView } from './clientSoaOpPreview/ClientOrDataView';
import { ClientSoaOpFooter } from './clientSoaOpPreview/ClientSoaOpFooter';
import { modalStyles } from './clientSoaOpPreview/styles/clientSoaOpModalStyles';

export type { ClientReportTab, ClientSoaOpPreviewModalProps };

export function ClientSoaOpPreviewModal({
  visible,
  app,
  initialTab = 'form',
  initialApplicantId,
  isIssuedLockedByFeedback = false,
  onRequestFeedback,
  onClose,
  onProceedToPayment,
}: ClientSoaOpPreviewModalProps) {
  const { width } = useWindowDimensions();
  const isDesktop = width >= 768;
  const p = useClientSoaOpPreview(
    app,
    visible,
    initialTab,
    initialApplicantId,
    isIssuedLockedByFeedback,
    onRequestFeedback
  );

  if (!visible) return null;

  const isIssuedLocked = p.activeTab === 'issued' && isIssuedLockedByFeedback;
  const isWebPdfView = Platform.OS === 'web' && (p.viewFormat === 'pdf' || !p.supportsGridView);

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={[modalStyles.modalOverlay, !isDesktop && { padding: 8 }]}>
        <View style={[modalStyles.modalContainer, { maxWidth: 920, width: '100%' }]}>
          <ClientSoaOpHeader
            activeTab={p.activeTab}
            refNum={p.refNum}
            applicantName={p.applicantName}
            canonicalFormNumber={p.canonicalFormNumber}
            issuedDocLabel={p.issuedDocLabel}
            supportsGridView={p.supportsGridView}
            viewFormat={p.viewFormat}
            showActionMenu={p.showActionMenu}
            onToggleActionMenu={() => p.setShowActionMenu((prev) => !prev)}
            onCloseActionMenu={() => p.setShowActionMenu(false)}
            onSelectViewFormat={p.setViewFormat}
            onPrint={p.handlePrint}
            onClose={onClose}
            dropdownMenu={
              <ClientSoaOpDropdownMenu
                visible={p.showActionMenu}
                hasForm={p.hasForm}
                hasSoa={p.hasSoa}
                hasOp={p.hasOp}
                isPaid={p.isPaid}
                hasIssuedDoc={p.hasIssuedDoc}
                canonicalFormNumber={p.canonicalFormNumber}
                issuedDocLabel={p.issuedDocLabel}
                issuedDocBadge={p.issuedDocBadge}
                soaNum={p.soaNum}
                opNum={p.opNum}
                orNum={p.orNum}
                orList={p.orList}
                onDownloadDoc={p.handleDownloadDoc}
                onReloadTemplate={p.handleReload}
                onClose={() => p.setShowActionMenu(false)}
              />
            }
          />

          <ClientSoaOpTabs
            activeTab={p.activeTab}
            onSelectTab={p.setActiveTab}
            hasForm={p.hasForm}
            hasSoa={p.hasSoa}
            hasOp={p.hasOp}
            isPaid={p.isPaid}
            hasIssuedDoc={p.hasIssuedDoc}
            canonicalFormNumber={p.canonicalFormNumber}
            issuedDocLabel={p.issuedDocLabel}
            issuedDocBadge={p.issuedDocBadge}
            soaNum={p.soaNum}
            opNum={p.opNum}
            orNum={p.orNum}
            orList={p.orList}
            effectiveSelectedOr={p.effectiveSelectedOr}
            onSelectOrNumber={p.setSelectedOrNumber}
            orTemplate={p.orTemplate}
            onSelectOrTemplate={p.setOrTemplate}
            bulkApplicants={p.bulkApplicants}
            effectiveSelectedApplicantId={p.effectiveSelectedApplicantId}
            onSelectApplicantId={p.setSelectedApplicantId}
          />

          {isIssuedLocked ? (
            <View
              style={{
                flex: 1,
                minHeight: 0,
                alignItems: 'center',
                justifyContent: 'center',
                padding: isDesktop ? 28 : 16,
                backgroundColor: '#F8FAFC',
                gap: 14,
              }}
            >
              <View
                style={{
                  width: 60,
                  height: 60,
                  borderRadius: 30,
                  backgroundColor: '#FEF3C7',
                  borderWidth: 1,
                  borderColor: '#FDE68A',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Icon name="lock" size={26} color="#B45309" />
              </View>
              <Text
                style={{
                  fontFamily: TYPOGRAPHY.fonts.primary,
                  fontSize: 17,
                  fontWeight: TYPOGRAPHY.weights.bold,
                  color: '#0F2C59',
                  textAlign: 'center',
                }}
              >
                Complete NTC Client Satisfaction Feedback to Unlock
              </Text>
              <Text
                style={{
                  fontFamily: TYPOGRAPHY.fonts.primary,
                  fontSize: 13,
                  color: '#475569',
                  textAlign: 'center',
                  maxWidth: 460,
                  lineHeight: 20,
                }}
              >
                In compliance with RA 11032 (ARTA Harmonized CSM), please accomplish the short NTC Client Satisfaction Measurement survey first. Your {p.issuedDocLabel} will unlock immediately upon submission.
              </Text>
              <TouchableOpacity
                onPress={() => {
                  if (onRequestFeedback !== undefined) {
                    onRequestFeedback();
                  }
                }}
                activeOpacity={0.85}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 8,
                  backgroundColor: '#0F2C59',
                  paddingHorizontal: 20,
                  paddingVertical: 12,
                  borderRadius: 10,
                  marginTop: 4,
                }}
              >
                <Icon name="clipboard" size={16} color="#FFFFFF" />
                <Text
                  style={{
                    fontFamily: TYPOGRAPHY.fonts.primary,
                    fontSize: 13.5,
                    fontWeight: TYPOGRAPHY.weights.bold,
                    color: '#FFFFFF',
                  }}
                >
                  Complete NTC Feedback Form
                </Text>
              </TouchableOpacity>
            </View>
          ) : isWebPdfView ? (
            <ClientSoaOpPdfViewer
              activeTab={p.activeTab}
              canonicalFormNumber={p.canonicalFormNumber}
              issuedDocLabel={p.issuedDocLabel}
              supportsGridView={p.supportsGridView}
              isLoadingPdf={p.isLoadingPdf}
              pdfError={p.pdfError}
              pdfBlobUrl={p.pdfBlobUrl}
              onRetry={p.handleReload}
              onSwitchToGrid={() => p.setViewFormat('grid')}
              onDownloadCurrent={() => p.handleDownloadDoc(p.activeTab)}
            />
          ) : (
            <ScrollView
              style={modalStyles.modalBody}
              contentContainerStyle={[
                modalStyles.modalBodyContent,
                !isDesktop && { padding: 8 },
              ]}
              showsVerticalScrollIndicator={true}
            >
              <View
                style={[
                  modalStyles.paperContainer,
                  !isDesktop && { padding: 12 },
                ]}
              >
                <ClientSoaOpPaperHeader officeName={p.officeName} activeTab={p.activeTab} />

                {p.activeTab === 'soa' ? (
                  <ClientSoaDataView
                    app={app}
                    soaNum={p.soaNum}
                    applicantName={p.applicantName}
                    applicantType={p.applicantType}
                    contactNum={p.contactNum}
                    emailAddr={p.emailAddr}
                    formattedAddr={p.formattedAddr}
                    serviceName={p.serviceName}
                    categoryName={p.categoryName}
                    refNum={p.refNum}
                    filingMode={p.filingMode}
                    dueDateFormatted={p.dueDateFormatted}
                    lineItems={p.lineItems}
                    totalAmount={p.totalAmount}
                    wordsTotal={p.wordsTotal}
                    isDesktop={isDesktop}
                    orNum={p.orNum}
                    orList={p.orList}
                    isPaid={p.isPaid}
                  />
                ) : p.activeTab === 'op' ? (
                  <ClientOpDataView
                    app={app}
                    opNum={p.opNum}
                    applicantName={p.applicantName}
                    formattedAddr={p.formattedAddr}
                    serviceName={p.serviceName}
                    refNum={p.refNum}
                    lineItems={p.lineItems}
                    totalAmount={p.totalAmount}
                    wordsTotal={p.wordsTotal}
                    orNum={p.orNum}
                    orList={p.orList}
                    isDesktop={isDesktop}
                  />
                ) : p.activeTab === 'or' ? (
                  <ClientOrDataView
                    app={app}
                    refNum={p.refNum}
                    opNum={p.opNum}
                    orNum={p.orNum}
                    effectiveSelectedOr={p.effectiveSelectedOr}
                    applicantName={p.applicantName}
                    formattedAddr={p.formattedAddr}
                    officeName={p.officeName}
                    paidAmount={p.paidAmount}
                    paidDateFormatted={p.paidDateFormatted}
                    wordsPaid={p.wordsPaid}
                    lineItems={p.lineItems}
                    isDesktop={isDesktop}
                  />
                ) : (
                  <View style={{ alignItems: 'center', paddingVertical: 28, paddingHorizontal: 16, gap: 14 }}>
                    <View
                      style={{
                        width: 56,
                        height: 56,
                        borderRadius: 28,
                        backgroundColor: p.activeTab === 'issued' ? '#F5F3FF' : '#EFF6FF',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <Icon
                        name={p.activeTab === 'issued' ? 'award' : 'file-text'}
                        size={26}
                        color={p.activeTab === 'issued' ? '#6D28D9' : '#1D4ED8'}
                      />
                    </View>
                    <Text
                      style={{
                        fontFamily: TYPOGRAPHY.fonts.primary,
                        fontSize: 16,
                        fontWeight: TYPOGRAPHY.weights.bold,
                        color: '#0F172A',
                        textAlign: 'center',
                      }}
                    >
                      {p.activeTab === 'issued'
                        ? p.issuedDocLabel
                        : `Official Application Form (${p.canonicalFormNumber})`}
                    </Text>
                    <Text
                      style={{
                        fontFamily: TYPOGRAPHY.fonts.primary,
                        fontSize: 13,
                        color: '#475569',
                        textAlign: 'center',
                        maxWidth: 420,
                        lineHeight: 19,
                      }}
                    >
                      {p.activeTab === 'issued'
                        ? `Official statutory document for ${p.serviceName} (Ref #${p.refNum}).`
                        : `${p.canonicalFormTitle} • Ref #${p.refNum}.`}
                    </Text>
                    <TouchableOpacity
                      onPress={() => p.handleDownloadDoc(p.activeTab)}
                      activeOpacity={0.85}
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 8,
                        backgroundColor: p.activeTab === 'issued' ? '#6D28D9' : '#1D4ED8',
                        paddingHorizontal: 18,
                        paddingVertical: 11,
                        borderRadius: 8,
                        marginTop: 4,
                      }}
                    >
                      <Icon name="download" size={15} color="#FFFFFF" />
                      <Text
                        style={{
                          fontFamily: TYPOGRAPHY.fonts.primary,
                          fontSize: 13,
                          fontWeight: TYPOGRAPHY.weights.bold,
                          color: '#FFFFFF',
                        }}
                      >
                        Open / Download Official PDF
                      </Text>
                    </TouchableOpacity>
                  </View>
                )}

                <View style={modalStyles.footerNoteContainer}>
                  <Text style={modalStyles.footerNoteText}>
                    National Telecommunications Commission • Official Document Generated via NTC-EDGE Digital Portal. Governed by RA 11032.
                  </Text>
                </View>
              </View>
            </ScrollView>
          )}

          <ClientSoaOpFooter
            canPay={p.canPay}
            onClose={onClose}
            onProceedToPayment={onProceedToPayment}
          />
        </View>
      </View>
    </Modal>
  );
}
