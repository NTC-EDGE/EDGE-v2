import React from 'react';
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import {
  COLORS,
  EdgeCircleSpinner,
  Icon as Lucide,
  PageHeader,
  RADIUS,
  SHADOWS,
  SPACING,
  TYPOGRAPHY,
  useTheme,
} from '@edge/ui';
import { useLegacyImport } from '../hooks/useLegacyImport';
import { LegacyImportUploadForm } from '../forms/LegacyImportUploadForm';
import { LegacyImportPreviewTable } from '../components/LegacyImportPreviewTable';
import { LegacyImportHistoryTab } from '../components/LegacyImportHistoryTab';

export function LegacyImportScreen() {
  const { colors, isDark } = useTheme();
  const { width } = useWindowDimensions();
  const isMobile = width < 768;

  const state = useLegacyImport();
  const skipDuplicates = state.form.watch('skipDuplicates');

  const surfaceBg = isDark ? colors.neutral[900] : COLORS.neutral.white;
  const primaryBg = isDark ? colors.brand[600] : colors.brand.primary;

  return (
    <View style={[styles.screen, { backgroundColor: colors.bg }]}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[styles.container, isMobile && styles.containerMobile]}
        showsVerticalScrollIndicator={false}
      >
        <PageHeader
          title="Legacy Transactions Import"
          subtitle="Upload historical regional records from MS Access or Excel into NTC-EDGE."
        />

        {/* Mode Tabs */}
        <View style={[styles.tabsRow, { borderBottomColor: colors.border }]}>
          <Pressable
            onPress={() => state.setActiveTab('upload')}
            style={[
              styles.tabBtn,
              state.activeTab === 'upload' && { borderBottomColor: primaryBg },
              Platform.select({ web: { cursor: 'pointer' } }),
            ]}
          >
            <Lucide
              name="upload-cloud"
              size={14}
              color={state.activeTab === 'upload' ? primaryBg : colors.textMuted}
            />
            <Text
              style={[
                styles.tabText,
                { color: state.activeTab === 'upload' ? primaryBg : colors.textMuted },
              ]}
            >
              Upload Records
            </Text>
          </Pressable>

          <Pressable
            onPress={() => state.setActiveTab('history')}
            style={[
              styles.tabBtn,
              state.activeTab === 'history' && { borderBottomColor: primaryBg },
              Platform.select({ web: { cursor: 'pointer' } }),
            ]}
          >
            <Lucide
              name="clock"
              size={14}
              color={state.activeTab === 'history' ? primaryBg : colors.textMuted}
            />
            <Text
              style={[
                styles.tabText,
                { color: state.activeTab === 'history' ? primaryBg : colors.textMuted },
              ]}
            >
              Import History
            </Text>
          </Pressable>
        </View>

        {state.activeTab === 'upload' ? (
          <View style={styles.contentStack}>
            <LegacyImportUploadForm
              form={state.form}
              serviceOptions={state.serviceOptions}
              templateSchema={state.templateSchema}
              isLoadingSchema={state.isLoadingSchema}
              schemaError={state.schemaError}
              isBusy={state.isValidating || state.isCommitting}
              uploadedFileName={state.uploadedFileName}
              onSelectService={state.handleSelectService}
              onSelectVariant={state.handleSelectVariant}
              onDownloadTemplate={state.handleDownloadTemplate}
              onPickFile={() => void state.handlePickFile()}
              onDropWebFile={(file) => void state.handleDropWebFile(file)}
            />

            {state.errorBanner !== null && (
              <View
                style={[
                  styles.errorBanner,
                  {
                    backgroundColor: isDark ? 'rgba(239, 68, 68, 0.14)' : '#FEF2F2',
                    borderColor: isDark ? 'rgba(239, 68, 68, 0.35)' : '#FECACA',
                  },
                ]}
              >
                <Lucide name="alert-triangle" size={16} color="#DC2626" />
                <Text style={[styles.errorBannerText, { color: isDark ? '#FCA5A5' : '#991B1B' }]}>
                  {state.errorBanner}
                </Text>
              </View>
            )}

            {(state.isValidating || state.isCommitting) && (
              <View
                style={[
                  styles.progressCard,
                  { backgroundColor: surfaceBg, borderColor: colors.border },
                ]}
              >
                <EdgeCircleSpinner />
                <Text style={[styles.progressTitle, { color: colors.text }]}>
                  {state.progressLabel || 'Processing spreadsheet...'}
                </Text>
              </View>
            )}

            {state.commitResult !== null && !state.isCommitting && (
              <View
                style={[
                  styles.successCard,
                  {
                    backgroundColor: isDark ? 'rgba(16, 185, 129, 0.12)' : '#ECFDF5',
                    borderColor: isDark ? 'rgba(16, 185, 129, 0.4)' : '#A7F3D0',
                  },
                ]}
              >
                <View style={styles.successHeader}>
                  <Lucide name="check-circle" size={20} color="#059669" />
                  <View style={{ flex: 1 }}>
                    <Text
                      style={[
                        styles.successTitle,
                        { color: isDark ? '#6EE7B7' : '#065F46' },
                      ]}
                    >
                      Batch {state.commitResult.batchCode} imported
                    </Text>
                    <Text style={[styles.successSub, { color: colors.textMuted }]}>
                      {state.commitResult.importedCount} imported
                      {state.commitResult.skippedDuplicateCount > 0
                        ? ` • ${state.commitResult.skippedDuplicateCount} duplicates skipped`
                        : ''}
                      {state.commitResult.failedCount > 0
                        ? ` • ${state.commitResult.failedCount} error rows skipped`
                        : ''}
                      {state.commitResult.linkedClientCount > 0
                        ? ` • ${state.commitResult.linkedClientCount} linked to client accounts`
                        : ''}
                    </Text>
                  </View>
                  <Pressable
                    onPress={state.handleResetUpload}
                    style={[
                      styles.newUploadBtn,
                      { backgroundColor: primaryBg },
                      Platform.select({ web: { cursor: 'pointer' } }),
                    ]}
                  >
                    <Text style={styles.newUploadBtnText}>Upload Another</Text>
                  </Pressable>
                </View>
              </View>
            )}

            {state.validation !== null && !state.isValidating && state.commitResult === null && (
              <LegacyImportPreviewTable
                validation={state.validation}
                templateSchema={state.templateSchema}
                parsedRowsByNumber={state.parsedRowsByNumber}
                rows={state.paginatedPreviewRows}
                filteredCount={state.filteredPreviewCount}
                statusFilter={state.statusFilter}
                onStatusFilterChange={state.setStatusFilter}
                page={state.previewPage}
                pageSize={state.previewPageSize}
                totalPages={state.previewTotalPages}
                onPageChange={state.setPreviewPage}
                onPageSizeChange={state.setPreviewPageSize}
                skipDuplicates={skipDuplicates}
                onToggleSkipDuplicates={(val) => state.form.setValue('skipDuplicates', val)}
                isCommitting={state.isCommitting}
                onCommit={() => void state.handleCommitImport()}
                onDownloadErrors={state.handleDownloadErrorRows}
                onCancel={state.handleResetUpload}
              />
            )}
          </View>
        ) : (
          <LegacyImportHistoryTab
            data={state.batchesPage}
            isLoading={state.isLoadingBatches}
            page={state.historyPage}
            pageSize={state.historyPageSize}
            onPageChange={state.setHistoryPage}
            onPageSizeChange={state.setHistoryPageSize}
            onRefresh={() => void state.loadBatches(state.historyPage, state.historyPageSize)}
          />
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  scroll: {
    flex: 1,
  },
  container: {
    width: '100%',
    maxWidth: 1120,
    alignSelf: 'center',
    padding: SPACING[24],
    gap: SPACING[16],
  },
  containerMobile: {
    padding: SPACING[16],
  },
  tabsRow: {
    flexDirection: 'row',
    gap: SPACING[16],
    borderBottomWidth: 1,
  },
  tabBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingBottom: SPACING[10],
    borderBottomWidth: 2,
    borderBottomColor: 'transparent',
  },
  tabText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13.5,
    fontWeight: '700',
  },
  contentStack: {
    gap: SPACING[16],
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[10],
    padding: SPACING[12],
    borderRadius: RADIUS.card,
    borderWidth: 1,
  },
  errorBannerText: {
    flex: 1,
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    fontWeight: '600',
  },
  progressCard: {
    minHeight: 200,
    borderRadius: RADIUS.card,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING[12],
    padding: SPACING[24],
    ...SHADOWS.card,
  },
  progressTitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 14.5,
    fontWeight: '700',
  },
  successCard: {
    borderRadius: RADIUS.card,
    borderWidth: 1,
    padding: SPACING[16],
  },
  successHeader: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: SPACING[12],
  },
  successTitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 15,
    fontWeight: '700',
  },
  successSub: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12.5,
  },
  newUploadBtn: {
    paddingHorizontal: SPACING[16],
    paddingVertical: SPACING[8],
    borderRadius: RADIUS.button,
  },
  newUploadBtnText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.neutral.white,
  },
});
