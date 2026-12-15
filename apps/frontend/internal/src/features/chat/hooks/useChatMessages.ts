import { useState, useEffect, useCallback, useRef } from 'react';
import { chatService, ChatAttachment, ChatMessage, safeAsync, realTimeService } from '@edge/api';
import type { StagedChatAttachment } from '../utils/chatAttachmentUtils';

export interface ExtendedChatMessage extends ChatMessage {
  status?: 'sending' | 'sent' | 'delivered' | 'failed';
}

function generateTempMessageId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `temp-${crypto.randomUUID()}`;
  }
  return `temp-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
}

export function useChatMessages(conversationId?: string | null, currentUserName?: string) {
  const [messages, setMessages] = useState<ExtendedChatMessage[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [isSending, setIsSending] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [typingUsers, setTypingUsers] = useState<Record<string, string>>({});
  const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const fetchMessages = useCallback(async () => {
    if (conversationId === undefined || conversationId === null) {
      setMessages([]);
      return;
    }
    setIsLoading(true);
    setError(null);
    const [data, err] = await safeAsync(chatService.getMessages(conversationId, 0, 50));
    if (err !== null) {
      setError(err);
    } else if (data !== null) {
      setMessages(data.map((m) => ({ ...m, status: 'delivered' })));
    }
    setIsLoading(false);
  }, [conversationId]);

  useEffect(() => {
    void fetchMessages();
  }, [fetchMessages]);

  // Real-time SignalR listeners
  useEffect(() => {
    if (!conversationId) return;

    void realTimeService.joinConversation(conversationId);

    const unsubMsg = realTimeService.onReceiveMessage((incomingMsg) => {
      if (incomingMsg.conversationId === conversationId) {
        setMessages((prev) => {
          // 1. If message with real ID is already in list, update it
          const alreadyExists = prev.some((m) => m.id === incomingMsg.id);
          if (alreadyExists) {
            return prev.map((m) => (m.id === incomingMsg.id ? { ...incomingMsg, status: 'delivered' } : m));
          }

          // 2. If this incoming message matches a pending optimistic message from self, replace it
          const incomingAttCount = Array.isArray(incomingMsg.attachments) ? incomingMsg.attachments.length : 0;
          const incomingFirstAtt = incomingAttCount > 0 ? incomingMsg.attachments[0]?.fileName ?? '' : '';
          const tempIdx = prev.findIndex((m) => {
            if (!m.id.startsWith('temp-')) return false;
            if (m.content.trim() !== incomingMsg.content.trim()) return false;
            if (m.senderId !== 'self' && m.senderId !== incomingMsg.senderId) return false;
            const localAttCount = Array.isArray(m.attachments) ? m.attachments.length : 0;
            if (localAttCount !== incomingAttCount) return false;
            if (localAttCount > 0) {
              const localFirstAtt = m.attachments[0]?.fileName ?? '';
              if (localFirstAtt !== incomingFirstAtt) return false;
            }
            return true;
          });
          if (tempIdx !== -1) {
            const updated = [...prev];
            updated[tempIdx] = { ...incomingMsg, status: 'delivered' };
            return updated;
          }

          return [{ ...incomingMsg, status: 'delivered' }, ...prev];
        });
      }
    });

    const unsubTyping = realTimeService.onUserTyping((convId, userId, userName) => {
      if (convId === conversationId) {
        setTypingUsers((prev) => ({ ...prev, [userId]: userName }));
      }
    });

    const unsubStoppedTyping = realTimeService.onUserStoppedTyping((convId, userId) => {
      if (convId === conversationId) {
        setTypingUsers((prev) => {
          const updated = { ...prev };
          delete updated[userId];
          return updated;
        });
      }
    });

    return () => {
      unsubMsg();
      unsubTyping();
      unsubStoppedTyping();
      void realTimeService.leaveConversation(conversationId);
      setTypingUsers({});
    };
  }, [conversationId]);

  const sendTypingNotification = useCallback(() => {
    if (!conversationId || !currentUserName) return;
    void realTimeService.sendTyping(conversationId, currentUserName);
    if (typingTimeoutRef.current) {
      clearTimeout(typingTimeoutRef.current);
    }
    typingTimeoutRef.current = setTimeout(() => {
      if (conversationId) {
        void realTimeService.stopTyping(conversationId);
      }
    }, 3000);
  }, [conversationId, currentUserName]);

  const sendMessage = useCallback(
    async (
      content: string,
      replyToMessageId?: string | null,
      stagedAttachments?: StagedChatAttachment[]
    ): Promise<{ ok: boolean; error?: string }> => {
      if (conversationId === undefined || conversationId === null) {
        return { ok: false, error: 'No conversation selected.' };
      }
      setIsSending(true);

      const uploadedAttachments: Omit<ChatAttachment, 'id'>[] = [];
      const optimisticAttachments: ChatAttachment[] = [];
      const uploadedFileIds: string[] = [];

      const rollbackUploadedAttachments = async () => {
        if (uploadedFileIds.length === 0) return;
        await Promise.allSettled(
          uploadedFileIds.map((fileId) =>
            safeAsync(chatService.deleteAttachment(conversationId, fileId))
          )
        );
      };

      if (stagedAttachments !== undefined && stagedAttachments.length > 0) {
        for (const staged of stagedAttachments) {
          const [uploaded, uploadErr] = await safeAsync(
            chatService.uploadAttachment(conversationId, staged.uploadInput)
          );
          if (uploadErr !== null || uploaded === null) {
            await rollbackUploadedAttachments();
            setIsSending(false);
            const message = uploadErr ?? `Failed to upload "${staged.fileName}".`;
            setError(message);
            return { ok: false, error: message };
          }
          if (uploaded.id && uploaded.id.trim().length > 0) {
            uploadedFileIds.push(uploaded.id);
          }
          uploadedAttachments.push({
            fileName: uploaded.fileName,
            fileExtension: uploaded.fileExtension,
            mimeType: uploaded.mimeType,
            fileSizeBytes: uploaded.fileSizeBytes,
            storagePath: uploaded.storagePath,
          });
          optimisticAttachments.push(uploaded);
        }
      }

      const hasAttachments = uploadedAttachments.length > 0;
      const messageType: ChatMessage['type'] = hasAttachments ? 'File' : 'Text';
      const tempId = generateTempMessageId();
      const optimisticMsg: ExtendedChatMessage = {
        id: tempId,
        conversationId,
        senderId: 'self',
        senderName: currentUserName || 'You',
        content,
        type: messageType,
        replyToMessageId: replyToMessageId ?? undefined,
        createdAt: new Date().toISOString(),
        attachments: optimisticAttachments,
        status: 'sending',
      };

      setMessages((prev) => [optimisticMsg, ...prev]);

      const [sentMsg, err] = await safeAsync(
        chatService.sendMessage({
          conversationId,
          content,
          type: messageType,
          replyToMessageId: replyToMessageId ?? undefined,
          attachments: hasAttachments ? uploadedAttachments : undefined,
        })
      );

      if (err !== null || sentMsg === null) {
        if (hasAttachments) {
          // Roll back all uploaded files from R2 + DB so no orphans remain when message submit fails,
          // and drop the optimistic bubble while MessageInputBar keeps the user's staged files & text ready to retry.
          await rollbackUploadedAttachments();
          setMessages((prev) => prev.filter((m) => m.id !== tempId));
        } else {
          setMessages((prev) =>
            prev.map((m) => (m.id === tempId ? { ...m, status: 'failed' } : m))
          );
        }
        setIsSending(false);
        const failureMsg = err ?? 'Failed to send message.';
        setError(failureMsg);
        return { ok: false, error: failureMsg };
      }

      setIsSending(false);
      setMessages((prev) => {
        // If SignalR already pushed this message into state, drop the temp placeholder
        const alreadyAddedBySignalR = prev.some((m) => m.id === sentMsg.id);
        if (alreadyAddedBySignalR) {
          return prev.filter((m) => m.id !== tempId);
        }
        // Otherwise, replace the temp placeholder with the real sent message
        return prev.map((m) => (m.id === tempId ? { ...sentMsg, status: 'sent' } : m));
      });
      return { ok: true };
    },
    [conversationId, currentUserName]
  );

  const retryMessage = useCallback(
    async (failedMsg: ExtendedChatMessage) => {
      if (!conversationId) return false;
      setMessages((prev) =>
        prev.map((m) => (m.id === failedMsg.id ? { ...m, status: 'sending' } : m))
      );

      const retryAttachments =
        Array.isArray(failedMsg.attachments) && failedMsg.attachments.length > 0
          ? failedMsg.attachments.map((att) => ({
              fileName: att.fileName,
              fileExtension: att.fileExtension,
              mimeType: att.mimeType,
              fileSizeBytes: att.fileSizeBytes,
              storagePath: att.storagePath,
            }))
          : undefined;

      const [sentMsg, err] = await safeAsync(
        chatService.sendMessage({
          conversationId,
          content: failedMsg.content,
          type: failedMsg.type,
          replyToMessageId: failedMsg.replyToMessageId ?? undefined,
          attachments: retryAttachments,
        })
      );

      if (err !== null) {
        setMessages((prev) =>
          prev.map((m) => (m.id === failedMsg.id ? { ...m, status: 'failed' } : m))
        );
        return false;
      }

      if (sentMsg !== null) {
        setMessages((prev) =>
          prev.map((m) => (m.id === failedMsg.id ? { ...sentMsg, status: 'sent' } : m))
        );
        return true;
      }

      return false;
    },
    [conversationId]
  );

  const editMessage = useCallback(
    async (messageId: string, newContent: string) => {
      if (!conversationId || !newContent.trim()) return false;
      const trimmed = newContent.trim();
      setMessages((prev) =>
        prev.map((m) =>
          m.id === messageId
            ? { ...m, content: trimmed, isEdited: true }
            : m
        )
      );
      void safeAsync(chatService.editMessage(conversationId, messageId, trimmed));
      return true;
    },
    [conversationId]
  );

  const unsendMessage = useCallback(
    async (messageId: string) => {
      if (!conversationId) return false;
      setMessages((prev) => prev.filter((m) => m.id !== messageId));
      void safeAsync(chatService.unsendMessage(conversationId, messageId));
      return true;
    },
    [conversationId]
  );

  const reactToMessage = useCallback(
    async (messageId: string, emoji: string, userName?: string) => {
      if (!conversationId) return false;
      const reactor = userName || currentUserName || 'You';

      setMessages((prev) =>
        prev.map((m) => {
          if (m.id !== messageId) return m;
          const currentReactions = m.reactions ? [...m.reactions] : [];
          const existingIdx = currentReactions.findIndex((r) => r.emoji === emoji);

          if (existingIdx >= 0) {
            const existing = currentReactions[existingIdx];
            if (!existing) return m;
            const hasReacted = existing.users.includes(reactor);
            if (hasReacted) {
              const updatedUsers = existing.users.filter((u) => u !== reactor);
              if (updatedUsers.length === 0) {
                currentReactions.splice(existingIdx, 1);
              } else {
                currentReactions[existingIdx] = {
                  ...existing,
                  count: updatedUsers.length,
                  users: updatedUsers,
                };
              }
            } else {
              currentReactions[existingIdx] = {
                ...existing,
                count: existing.count + 1,
                users: [...existing.users, reactor],
              };
            }
          } else {
            currentReactions.push({
              emoji,
              count: 1,
              users: [reactor],
            });
          }

          return { ...m, reactions: currentReactions };
        })
      );

      void safeAsync(chatService.reactToMessage(conversationId, messageId, emoji));
      return true;
    },
    [conversationId, currentUserName]
  );

  return {
    messages,
    isLoading,
    isSending,
    error,
    typingUsers: Object.values(typingUsers),
    sendMessage,
    retryMessage,
    editMessage,
    unsendMessage,
    reactToMessage,
    sendTypingNotification,
    refreshMessages: fetchMessages,
  };
}
