import React from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import { TYPOGRAPHY, Icon } from '@edge/ui';
import { NTCService } from '../../../data/servicesData';
import { GeneralApplicantData, ServiceRequirementItem } from '../../hooks/useGeneralServiceWizard';
import { isPreviewFileObject, SectionCard, PreviewFileTarget } from '../../../../../shared/formPreview';
import { getRequirementLabel } from './generalReviewFormatters';
import { normalizeUploadSlot, UploadedFileItem } from '../../../../../shared/utils/uploadSlotHelpers';

interface UploadedDocumentsReviewCardProps {
  activeApplicant: GeneralApplicantData;
  variantRequirements?: Array<ServiceRequirementItem | string>;
  service: NTCService;
  onPreviewFile: (
    file: PreviewFileTarget,
    label: string,
    uploadKey?: string,
    fileIndex?: number
  ) => void;
}

interface GroupedRequirementFile {
  slotKey: string;
  fileIndex: number;
  fileName: string;
  previewTarget: PreviewFileTarget;
  hasFile: boolean;
}

interface GroupedRequirementEntry {
  groupKey: string;
  requirementLabel: string;
  files: GroupedRequirementFile[];
}

function checkFileAvailable(file: unknown): boolean {
  if (file === null || file === undefined) return false;
  if (typeof file === 'string') {
    const trimmed = file.trim().toLowerCase();
    return trimmed !== '' && trimmed !== 'none' && trimmed !== 'null' && trimmed !== 'undefined';
  }
  if (isPreviewFileObject(file)) {
    const hasName = typeof file.name === 'string' && file.name.trim() !== '' && file.name.trim().toLowerCase() !== 'none';
    const hasUri = typeof file.uri === 'string' && file.uri.trim() !== '' && file.uri.trim().toLowerCase() !== 'none';
    return hasName || hasUri;
  }
  return false;
}

export function UploadedDocumentsReviewCard({
  activeApplicant,
  variantRequirements = [],
  service,
  onPreviewFile,
}: UploadedDocumentsReviewCardProps) {
  const rawUploadedEntries = Object.entries(activeApplicant.uploads || {});
  const seenDocumentKeys = new Set<string>();
  const groupedMap = new Map<string, GroupedRequirementEntry>();

  const ensureGroup = (slotKey: string, baseLabel: string): GroupedRequirementEntry => {
    const normKey = baseLabel.trim().toLowerCase() || slotKey.trim().toLowerCase();
    const existing = groupedMap.get(normKey);
    if (existing !== undefined) {
      return existing;
    }
    const created: GroupedRequirementEntry = {
      groupKey: normKey,
      requirementLabel: baseLabel,
      files: [],
    };
    groupedMap.set(normKey, created);
    return created;
  };

  for (const [key, rawVal] of rawUploadedEntries) {
    const baseLabel = getRequirementLabel(key, variantRequirements, service);
    const reqLabelNorm = baseLabel.toLowerCase().trim();
    const normalized: UploadedFileItem[] = normalizeUploadSlot(rawVal);

    if (normalized.length === 0) {
      const group = ensureGroup(key, baseLabel);
      const hasFile = checkFileAvailable(rawVal);
      const previewTarget: PreviewFileTarget =
        typeof rawVal === 'string'
          ? rawVal
          : isPreviewFileObject(rawVal)
          ? rawVal
          : null;
      const fileName =
        typeof rawVal === 'string'
          ? rawVal
          : isPreviewFileObject(rawVal)
          ? rawVal.name
          : 'Document';
      group.files.push({
        slotKey: key,
        fileIndex: 0,
        fileName,
        previewTarget,
        hasFile,
      });
      continue;
    }

    normalized.forEach((item, fileIdx) => {
      const storedId =
        typeof item.storedFileId === 'string' && item.storedFileId.trim() !== ''
          ? item.storedFileId.trim().toLowerCase()
          : '';
      const uriStr = typeof item.uri === 'string' ? item.uri.trim().toLowerCase() : '';
      const dedupeKey = storedId
        ? `stored:${storedId}`
        : reqLabelNorm && uriStr
        ? `label:${reqLabelNorm}|uri:${uriStr}|name:${item.name.toLowerCase()}`
        : `${key}:${fileIdx}`;
      if (seenDocumentKeys.has(dedupeKey)) {
        return;
      }
      seenDocumentKeys.add(dedupeKey);

      const group = ensureGroup(key, baseLabel);
      group.files.push({
        slotKey: key,
        fileIndex: fileIdx,
        fileName: item.name || 'Document',
        previewTarget: item,
        hasFile: checkFileAvailable(item),
      });
    });
  }

  const groups = Array.from(groupedMap.values());
  const uploadCount = groups.reduce((acc, g) => acc + g.files.length, 0);
  const availableCount = groups.reduce(
    (acc, g) => acc + g.files.filter((f) => f.hasFile).length,
    0
  );
  const unavailableCount = uploadCount - availableCount;

  return (
    <SectionCard icon="paperclip" title="Uploaded Supporting Documents" accentColor="#059669">
      {uploadCount === 0 ? (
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
            No documents attached. Please upload the required attachments before submitting.
          </Text>
        </View>
      ) : (
        <View style={{ gap: 10 }}>
          {groups.map((group, groupIdx) => {
            const allAvailable = group.files.every((f) => f.hasFile);
            const hasMultiple = group.files.length > 1;

            return (
              <View
                key={`${group.groupKey}-${groupIdx}`}
                style={{
                  backgroundColor: allAvailable ? '#F0FDF4' : '#FFFDF5',
                  borderWidth: 1,
                  borderColor: allAvailable ? '#BBF7D0' : '#FED7AA',
                  borderRadius: 10,
                  padding: 12,
                  gap: 8,
                }}
              >
                {/* Single Requirement Header / Note (never repeated per file) */}
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                  <View
                    style={{
                      width: 24,
                      height: 24,
                      borderRadius: 12,
                      backgroundColor: allAvailable ? '#DCFCE7' : '#FFEDD5',
                      justifyContent: 'center',
                      alignItems: 'center',
                    }}
                  >
                    <Text
                      style={{
                        fontFamily: TYPOGRAPHY.fonts.primary,
                        fontSize: 11,
                        fontWeight: '800',
                        color: allAvailable ? '#166534' : '#9A3412',
                      }}
                    >
                      {groupIdx + 1}
                    </Text>
                  </View>
                  <Text
                    style={{
                      fontFamily: TYPOGRAPHY.fonts.primary,
                      fontSize: 12.5,
                      fontWeight: '700',
                      color: allAvailable ? '#166534' : '#9A3412',
                      flex: 1,
                      lineHeight: 17,
                    }}
                  >
                    {group.requirementLabel}
                  </Text>
                  {hasMultiple && (
                    <View
                      style={{
                        backgroundColor: allAvailable ? '#DCFCE7' : '#FFEDD5',
                        borderRadius: 12,
                        paddingHorizontal: 8,
                        paddingVertical: 2,
                      }}
                    >
                      <Text
                        style={{
                          fontFamily: TYPOGRAPHY.fonts.primary,
                          fontSize: 10.5,
                          fontWeight: '700',
                          color: allAvailable ? '#166534' : '#9A3412',
                        }}
                      >
                        {group.files.length} files
                      </Text>
                    </View>
                  )}
                </View>

                {/* Grouped File Rows under this single Requirement */}
                <View style={{ gap: 6, paddingLeft: 34 }}>
                  {group.files.map((fileEntry, fIdx) => (
                    <View
                      key={`${fileEntry.slotKey}-${fileEntry.fileIndex}-${fIdx}`}
                      style={{
                        flexDirection: 'row',
                        flexWrap: 'wrap',
                        alignItems: 'center',
                        gap: 8,
                        backgroundColor: '#FFFFFF',
                        borderWidth: 1,
                        borderColor: fileEntry.hasFile ? '#DCFCE7' : '#FED7AA',
                        borderRadius: 8,
                        paddingHorizontal: 10,
                        paddingVertical: 8,
                      }}
                    >
                      <Icon
                        name="file-text"
                        size={13}
                        color={fileEntry.hasFile ? '#15803D' : '#C2410C'}
                      />
                      <Text
                        style={{
                          fontFamily: TYPOGRAPHY.fonts.primary,
                          fontSize: 12,
                          fontWeight: '600',
                          color: '#0F172A',
                          flex: 1,
                          minWidth: 120,
                        }}
                        numberOfLines={1}
                      >
                        {fileEntry.fileName}
                      </Text>

                      {fileEntry.hasFile ? (
                        <>
                          <Icon name="check-circle" size={14} color="#16A34A" />
                          <TouchableOpacity
                            onPress={() =>
                              onPreviewFile(
                                fileEntry.previewTarget,
                                group.requirementLabel,
                                fileEntry.slotKey,
                                fileEntry.fileIndex
                              )
                            }
                            style={{
                              flexDirection: 'row',
                              alignItems: 'center',
                              backgroundColor: '#EFF6FF',
                              borderWidth: 1,
                              borderColor: '#BFDBFE',
                              paddingVertical: 4,
                              paddingHorizontal: 9,
                              borderRadius: 7,
                            }}
                            activeOpacity={0.7}
                          >
                            <Icon name="eye" size={12} color="#1D4ED8" style={{ marginRight: 4 }} />
                            <Text
                              style={{
                                fontFamily: TYPOGRAPHY.fonts.primary,
                                fontSize: 11,
                                fontWeight: '700',
                                color: '#1D4ED8',
                              }}
                            >
                              View
                            </Text>
                          </TouchableOpacity>
                        </>
                      ) : (
                        <View
                          style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            backgroundColor: '#FEF2F2',
                            borderWidth: 1,
                            borderColor: '#FECACA',
                            paddingVertical: 3,
                            paddingHorizontal: 7,
                            borderRadius: 6,
                            gap: 4,
                          }}
                        >
                          <Icon name="alert-circle" size={12} color="#DC2626" />
                          <Text
                            style={{
                              fontFamily: TYPOGRAPHY.fonts.primary,
                              fontSize: 11,
                              fontWeight: '700',
                              color: '#DC2626',
                            }}
                          >
                            Not available
                          </Text>
                        </View>
                      )}
                    </View>
                  ))}
                </View>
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
                backgroundColor: unavailableCount === 0 ? '#DCFCE7' : '#FEF3C7',
                borderColor: unavailableCount === 0 ? '#86EFAC' : '#FDE047',
                borderWidth: 1,
                borderRadius: 20,
                paddingHorizontal: 12,
                paddingVertical: 4,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 5,
              }}
            >
              <Icon name="paperclip" size={11} color={unavailableCount === 0 ? '#166534' : '#92400E'} />
              <Text
                style={{
                  fontFamily: TYPOGRAPHY.fonts.primary,
                  fontSize: 11,
                  fontWeight: '700',
                  color: unavailableCount === 0 ? '#166534' : '#92400E',
                }}
              >
                {unavailableCount === 0
                  ? `${uploadCount} file${uploadCount !== 1 ? 's' : ''} across ${groups.length} requirement${groups.length !== 1 ? 's' : ''}`
                  : `${availableCount} attached · ${unavailableCount} not available`}
              </Text>
            </View>
          </View>
        </View>
      )}
    </SectionCard>
  );
}
