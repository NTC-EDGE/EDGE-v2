import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { Icon, useTheme } from '@edge/ui';
import type { ChatAttachmentUploadInput } from '@edge/api';
import {
  CHAT_ATTACHMENT_MAX_FILES,
  StagedChatAttachment,
  extractFileExtension,
  formatAttachmentSize,
  isImageAttachment,
  validateChatAttachmentFile,
} from '../utils/chatAttachmentUtils';

interface MessageInputBarProps {
  onSendMessage: (content: string, attachments?: StagedChatAttachment[]) => Promise<boolean>;
  onTyping?: () => void;
  isSending: boolean;
}

function generateLocalAttachmentId(): string {
  return `att-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function extractAssetBlob(asset: DocumentPicker.DocumentPickerAsset): Blob | null {
  const candidate: unknown = Reflect.get(asset, 'file');
  if (typeof Blob !== 'undefined' && candidate instanceof Blob) {
    return candidate;
  }
  return null;
}

export const MessageInputBar: React.FC<MessageInputBarProps> = ({
  onSendMessage,
  onTyping,
  isSending,
}) => {
  const { colors, isDark } = useTheme();
  const [content, setContent] = useState<string>('');
  const [stagedAttachments, setStagedAttachments] = useState<StagedChatAttachment[]>([]);
  const [attachmentError, setAttachmentError] = useState<string | null>(null);
  const [isFocused, setIsFocused] = useState<boolean>(false);
  const objectUrlsRef = useRef<Set<string>>(new Set());

  const revokePreviewUrl = (url?: string) => {
    if (
      Platform.OS === 'web' &&
      typeof url === 'string' &&
      url.startsWith('blob:') &&
      typeof URL !== 'undefined' &&
      typeof URL.revokeObjectURL === 'function'
    ) {
      URL.revokeObjectURL(url);
      objectUrlsRef.current.delete(url);
    }
  };

  useEffect(() => {
    const trackedUrls = objectUrlsRef.current;
    return () => {
      if (
        Platform.OS === 'web' &&
        typeof URL !== 'undefined' &&
        typeof URL.revokeObjectURL === 'function'
      ) {
        for (const url of trackedUrls) {
          URL.revokeObjectURL(url);
        }
        trackedUrls.clear();
      }
    };
  }, []);

  const handlePickAttachments = async () => {
    if (isSending) return;
    setAttachmentError(null);

    const remainingSlots = CHAT_ATTACHMENT_MAX_FILES - stagedAttachments.length;
    if (remainingSlots <= 0) {
      setAttachmentError(`You can attach up to ${CHAT_ATTACHMENT_MAX_FILES} files per message.`);
      return;
    }

    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: '*/*',
        copyToCacheDirectory: true,
        multiple: true,
      });

      if (result.canceled || !Array.isArray(result.assets) || result.assets.length === 0) {
        return;
      }

      const newlyStaged: StagedChatAttachment[] = [];
      let firstError: string | null = null;

      for (const asset of result.assets) {
        if (newlyStaged.length >= remainingSlots) {
          firstError = `Maximum ${CHAT_ATTACHMENT_MAX_FILES} attachments per message.`;
          break;
        }

        const fileName = asset.name && asset.name.trim().length > 0 ? asset.name.trim() : 'attachment';
        const mimeType = asset.mimeType && asset.mimeType.trim().length > 0
          ? asset.mimeType.trim()
          : 'application/octet-stream';

        let uploadInput: ChatAttachmentUploadInput;
        let fileSizeBytes = typeof asset.size === 'number' ? asset.size : 0;
        let previewUri: string | undefined;

        if (Platform.OS === 'web') {
          let blob = extractAssetBlob(asset);
          if (blob === null) {
            const fetched = await fetch(asset.uri);
            blob = await fetched.blob();
          }
          if (fileSizeBytes <= 0) {
            fileSizeBytes = blob.size;
          }
          uploadInput = {
            kind: 'web',
            blob,
            fileName,
            mimeType: blob.type || mimeType,
          };
          if (
            isImageAttachment(blob.type || mimeType, fileName) &&
            typeof URL !== 'undefined' &&
            typeof URL.createObjectURL === 'function'
          ) {
            previewUri = URL.createObjectURL(blob);
            objectUrlsRef.current.add(previewUri);
          }
        } else {
          uploadInput = {
            kind: 'native',
            uri: asset.uri,
            fileName,
            mimeType,
          };
          if (isImageAttachment(mimeType, fileName)) {
            previewUri = asset.uri;
          }
        }

        const validation = validateChatAttachmentFile(fileName, fileSizeBytes);
        if (!validation.valid) {
          revokePreviewUrl(previewUri);
          if (firstError === null) {
            firstError = validation.error;
          }
          continue;
        }

        newlyStaged.push({
          localId: generateLocalAttachmentId(),
          fileName,
          fileExtension: extractFileExtension(fileName),
          mimeType,
          fileSizeBytes,
          previewUri,
          uploadInput,
        });
      }

      if (newlyStaged.length > 0) {
        setStagedAttachments((prev) => [...prev, ...newlyStaged]);
      }
      if (firstError !== null) {
        setAttachmentError(firstError);
      }
    } catch {
      setAttachmentError('Could not select attachment. Please try again.');
    }
  };

  const handleRemoveStaged = (localId: string) => {
    setStagedAttachments((prev) => {
      const target = prev.find((item) => item.localId === localId);
      if (target !== undefined) {
        revokePreviewUrl(target.previewUri);
      }
      return prev.filter((item) => item.localId !== localId);
    });
    setAttachmentError(null);
  };

  const canSend = (content.trim().length > 0 || stagedAttachments.length > 0) && !isSending;

  const handleSend = async () => {
    const trimmed = content.trim();
    if ((trimmed.length === 0 && stagedAttachments.length === 0) || isSending) return;
    setAttachmentError(null);
    const attachmentsToSend = stagedAttachments.length > 0 ? [...stagedAttachments] : undefined;
    const success = await onSendMessage(trimmed, attachmentsToSend);
    if (success) {
      for (const att of stagedAttachments) {
        revokePreviewUrl(att.previewUri);
      }
      setContent('');
      setStagedAttachments([]);
    }
  };

  const handleKeyPress = (e: {
    nativeEvent: { key: string; shiftKey?: boolean; preventDefault?: () => void };
  }) => {
    if (e.nativeEvent.key === 'Enter' && !e.nativeEvent.shiftKey) {
      if (Platform.OS === 'web' && typeof e.nativeEvent.preventDefault === 'function') {
        e.nativeEvent.preventDefault();
      }
      void handleSend();
    }
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.cardBg, borderTopColor: colors.border }]}>
      {stagedAttachments.length > 0 && (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.stagedRow}
        >
          {stagedAttachments.map((att) => {
            const isImg = isImageAttachment(att.mimeType, att.fileName);
            return (
              <View
                key={att.localId}
                style={[
                  styles.stagedChip,
                  {
                    backgroundColor: isDark ? colors.neutral[800] : colors.bg,
                    borderColor: colors.border,
                  },
                ]}
              >
                {isImg && att.previewUri !== undefined ? (
                  <Image source={{ uri: att.previewUri }} style={styles.stagedThumb} resizeMode="cover" />
                ) : (
                  <View
                    style={[
                      styles.stagedIconBox,
                      { backgroundColor: isDark ? 'rgba(59, 130, 246, 0.16)' : '#EFF6FF' },
                    ]}
                  >
                    <Icon name={isImg ? 'image' : 'file-text'} size={16} color={colors.brand.primary} />
                  </View>
                )}
                <View style={styles.stagedMeta}>
                  <Text style={[styles.stagedName, { color: colors.text }]} numberOfLines={1}>
                    {att.fileName}
                  </Text>
                  <Text style={[styles.stagedSize, { color: colors.textMuted }]}>
                    {formatAttachmentSize(att.fileSizeBytes)}
                  </Text>
                </View>
                <Pressable
                  onPress={() => handleRemoveStaged(att.localId)}
                  disabled={isSending}
                  style={styles.stagedRemoveBtn}
                  accessibilityLabel={`Remove ${att.fileName}`}
                >
                  <Icon name="x" size={13} color={colors.textMuted} />
                </Pressable>
              </View>
            );
          })}
        </ScrollView>
      )}

      {attachmentError !== null && (
        <Text style={[styles.errorText, { color: colors.semantic.error }]}>{attachmentError}</Text>
      )}

      <View
        style={[
          styles.inputPill,
          {
            backgroundColor: colors.bg,
            borderColor: isFocused ? colors.brand.primary : colors.border,
          },
        ]}
      >
        <Pressable
          style={({ pressed }) => [
            styles.attachButton,
            pressed && { opacity: 0.7 },
          ]}
          onPress={() => void handlePickAttachments()}
          disabled={isSending}
          accessibilityLabel="Attach file"
        >
          <Icon name="paperclip" size={18} color={isSending ? colors.border : colors.textMuted} />
        </Pressable>

        <TextInput
          style={[styles.input, { color: colors.text }]}
          placeholder={
            stagedAttachments.length > 0
              ? 'Add a caption (optional)...'
              : 'Type your message... (Enter to send, Shift+Enter for new line)'
          }
          placeholderTextColor={colors.textMuted}
          value={content}
          onChangeText={(text) => {
            setContent(text);
            onTyping?.();
          }}
          onFocus={() => setIsFocused(true)}
          onBlur={() => setIsFocused(false)}
          onKeyPress={handleKeyPress}
          multiline
          maxLength={2000}
        />
        <Pressable
          style={({ pressed }) => [
            styles.sendButton,
            {
              backgroundColor: canSend ? colors.brand.primary : colors.border,
            },
            pressed && { opacity: 0.8 },
          ]}
          onPress={() => void handleSend()}
          disabled={!canSend}
          accessibilityLabel="Send message"
        >
          {isSending ? (
            <ActivityIndicator size="small" color="#FFFFFF" />
          ) : (
            <Icon
              name="send"
              size={16}
              color={canSend ? '#FFFFFF' : colors.textMuted}
            />
          )}
        </Pressable>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderTopWidth: 1,
    width: '100%',
    gap: 8,
  },
  stagedRow: {
    flexDirection: 'row',
    gap: 8,
    paddingBottom: 2,
  },
  stagedChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 10,
    borderWidth: 1,
    maxWidth: 220,
  },
  stagedThumb: {
    width: 34,
    height: 34,
    borderRadius: 6,
  },
  stagedIconBox: {
    width: 34,
    height: 34,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stagedMeta: {
    flex: 1,
    minWidth: 0,
  },
  stagedName: {
    fontSize: 12,
    fontWeight: '600',
  },
  stagedSize: {
    fontSize: 10.5,
    marginTop: 1,
  },
  stagedRemoveBtn: {
    padding: 4,
    ...Platform.select({
      web: {
        cursor: 'pointer',
      },
    }),
  },
  errorText: {
    fontSize: 12,
    paddingHorizontal: 4,
  },
  inputPill: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 24,
    borderWidth: 1,
    paddingLeft: 8,
    paddingRight: 6,
    paddingVertical: 4,
    minHeight: 48,
  },
  attachButton: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 4,
    ...Platform.select({
      web: {
        cursor: 'pointer',
      },
    }),
  },
  input: {
    flex: 1,
    maxHeight: 90,
    fontSize: 14,
    paddingVertical: 6,
    ...Platform.select({
      web: {
        outlineWidth: 0,
        outlineColor: 'transparent',
      },
    }),
  },
  sendButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    justifyContent: 'center',
    alignItems: 'center',
    marginLeft: 8,
    ...Platform.select({
      web: {
        cursor: 'pointer',
      },
    }),
  },
});
