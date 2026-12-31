import React, { useState, useEffect } from 'react';
import { View, StyleSheet, useWindowDimensions } from 'react-native';
import { Conversation, chatService, meetService, safeAsync } from '@edge/api';
import { AlertToast, useTheme } from '@edge/ui';
import { useAppNavigation } from '../../../navigation/types';
import { useAuthContext } from '../../auth/context/AuthContext';
import { useMeetingSession } from '../../meet/context/MeetingSessionContext';
import { getMeetingJoinLink } from '../../meet/utils/webDomHelpers';
import { useChatConversations } from '../hooks/useChatConversations';
import { useChatMessages } from '../hooks/useChatMessages';
import { StagedChatAttachment } from '../utils/chatAttachmentUtils';
import { ChatSidebar } from '../components/ChatSidebar';
import { ChatActivePane } from '../components/ChatActivePane';
import { CreateGroupChatModal } from '../forms/CreateGroupChatModal';
import { CreateDirectChatModal } from '../forms/CreateDirectChatModal';
import { CreateGroupChatFormValues, CreateDirectChatFormValues } from '../schemas/chatSchemas';

export const ChatScreenContent: React.FC = () => {
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  const isLargeScreen = width >= 768;

  const { user } = useAuthContext();
  const navigation = useAppNavigation();
  const meetingSession = useMeetingSession();
  const [selectedConversation, setSelectedConversation] = useState<Conversation | null>(null);
  const [isGroupModalOpen, setIsGroupModalOpen] = useState<boolean>(false);
  const [isDirectModalOpen, setIsDirectModalOpen] = useState<boolean>(false);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [toast, setToast] = useState<{ message: string; variant: 'success' | 'error' } | null>(null);

  const {
    conversations,
    isLoading: isLoadingConversations,
    filter,
    setFilter,
    searchQuery,
    setSearchQuery,
    markAsRead,
    markAsUnread,
    archiveConversation,
    unarchiveConversation,
    deleteConversation,
    refreshConversations,
  } = useChatConversations(user?.tenantId, user?.id);

  const {
    messages,
    isSending,
    sendMessage,
    retryMessage,
    editMessage,
    unsendMessage,
    reactToMessage,
    sendTypingNotification,
    typingUsers,
  } = useChatMessages(selectedConversation?.id, user?.name);

  // Select conversation handler with URL sync
  const handleSelectConversation = (conv: Conversation | null) => {
    setSelectedConversation(conv);
    if (typeof window !== 'undefined' && typeof document !== 'undefined') {
      try {
        if (window.location !== undefined && typeof window.location.href === 'string') {
          const url = new URL(window.location.href);
          if (conv) {
            url.searchParams.set('conv', conv.id);
          } else {
            url.searchParams.delete('conv');
          }
          window.history.replaceState(null, '', url.toString());
        }
        if ('sessionStorage' in window && window.sessionStorage !== null && window.sessionStorage !== undefined) {
          if (conv) {
            window.sessionStorage.setItem('edge_active_chat_conv_id', conv.id);
          } else {
            window.sessionStorage.removeItem('edge_active_chat_conv_id');
          }
        }
      } catch {
        // ignore
      }
    }
  };

  // Restore selected conversation on reload from URL param or sessionStorage
  useEffect(() => {
    if (conversations.length > 0 && selectedConversation === null && typeof window !== 'undefined' && typeof document !== 'undefined') {
      try {
        let targetId: string | null = null;
        if (window.location !== undefined && typeof window.location.search === 'string') {
          const urlParams = new URLSearchParams(window.location.search);
          targetId = urlParams.get('conv') || urlParams.get('conversationId') || null;
        }
        if (!targetId && 'sessionStorage' in window && window.sessionStorage !== null && window.sessionStorage !== undefined) {
          targetId = window.sessionStorage.getItem('edge_active_chat_conv_id');
        }
        if (targetId) {
          const found = conversations.find((c) => c.id === targetId);
          if (found) {
            setSelectedConversation(found);
          }
        }
      } catch {
        // ignore
      }
    }
  }, [conversations, selectedConversation]);

  // Automatically mark conversation as read when selected
  useEffect(() => {
    if (selectedConversation && selectedConversation.unreadCount > 0) {
      void markAsRead(selectedConversation.id);
    }
  }, [selectedConversation, markAsRead]);

  const showToast = (message: string, variant: 'success' | 'error') => {
    setToast({ message, variant });
    setTimeout(() => setToast(null), 4000);
  };

  const handleCreateDirectChat = async (values: CreateDirectChatFormValues) => {
    setIsSubmitting(true);
    const trimmed = values.recipientUserId.trim();
    const queryLower = trimmed.toLowerCase();

    const [directory] = await safeAsync(
      meetService.getEligibleMembers({
        scope: values.scope,
        search: trimmed,
        pageSize: 15,
      })
    );
    const matchedOfficer = directory?.items.find(
      (u) => u.userId.toLowerCase() === queryLower || u.email.toLowerCase() === queryLower
    );
    const targetUserId = matchedOfficer?.userId ?? trimmed;

    // Reuse existing 1-on-1 Direct conversation if already open in list (Row 97)
    const targetLower = targetUserId.toLowerCase();
    const existingDirect = targetLower.length > 0
      ? conversations.find(
          (c) =>
            c.type === 'Direct' &&
            c.participants.length === 2 &&
            c.participants.some(
              (p) =>
                p.userId.toLowerCase() === targetLower ||
                (p.email.length > 0 && p.email.toLowerCase() === queryLower)
            )
        )
      : undefined;

    if (existingDirect !== undefined) {
      setIsSubmitting(false);
      setSelectedConversation(existingDirect);
      if (values.initialMessage && values.initialMessage.trim().length > 0) {
        await safeAsync(
          chatService.sendMessage({
            conversationId: existingDirect.id,
            content: values.initialMessage.trim(),
          })
        );
        await refreshConversations();
      }
      showToast('Opened existing conversation.', 'success');
      return;
    }

    const [newConv, err] = await safeAsync(
      chatService.createConversation({
        title: '',
        type: 'Direct',
        scope: values.scope,
        participantUserIds: targetUserId ? [targetUserId] : [],
      })
    );
    setIsSubmitting(false);
    if (err !== null) {
      showToast(err, 'error');
      return;
    }
    if (newConv !== null) {
      showToast('Direct message channel opened.', 'success');
      await refreshConversations();
      setSelectedConversation(newConv);
      if (values.initialMessage && values.initialMessage.trim().length > 0) {
        await safeAsync(
          chatService.sendMessage({
            conversationId: newConv.id,
            content: values.initialMessage.trim(),
          })
        );
      }
    }
  };

  const handleCreateGroup = async (values: CreateGroupChatFormValues) => {
    setIsSubmitting(true);
    const [newConv, err] = await safeAsync(
      chatService.createConversation({
        title: values.title,
        description: values.description,
        type: 'Group',
        scope: values.scope,
        participantUserIds: values.participantUserIds,
      })
    );
    setIsSubmitting(false);
    if (err !== null) {
      showToast(err, 'error');
      return;
    }
    if (newConv !== null) {
      showToast(`Group chat "${values.title}" created.`, 'success');
      await refreshConversations();
      setSelectedConversation(newConv);
    }
  };

  const handleSendMessage = async (content: string, attachments?: StagedChatAttachment[]) => {
    const result = await sendMessage(content, undefined, attachments);
    if (!result.ok) {
      showToast(result.error ?? 'Failed to send message. Please retry.', 'error');
    }
    return result.ok;
  };

  const handleDeleteConversation = (id: string) => {
    deleteConversation(id);
    if (selectedConversation?.id === id) {
      setSelectedConversation(null);
    }
    showToast('Conversation removed.', 'success');
  };

  const handleStartCallFromChat = async (conv: Conversation) => {
    setIsSubmitting(true);
    const otherIds = conv.participants
      .map((p) => p.userId)
      .filter((id) => id !== user?.id && id !== 'self');

    const otherName = conv.participants.find(
      (p) => p.userId !== user?.id && p.userId !== 'self'
    )?.fullName;
    const callTitle =
      conv.title && conv.title.trim().length > 0
        ? conv.title
        : otherName
          ? `Call with ${otherName}`
          : 'Chat Video Call';

    const [newMeet, err] = await safeAsync(
      meetService.createMeeting({
        title: callTitle,
        scope: conv.scope,
        scheduledStartTime: new Date().toISOString(),
        participantUserIds: otherIds,
        isInstant: true,
        ringParticipants: true,
        linkedConversationId: conv.id,
      })
    );
    setIsSubmitting(false);

    if (err !== null) {
      showToast(err, 'error');
      return;
    }

    if (newMeet !== null) {
      const link = getMeetingJoinLink(newMeet.meetingCode);
      void sendMessage(
        `📹 Started a Video Call: "${callTitle}" — Code: ${newMeet.meetingCode} (${link})`
      );
      meetingSession?.enterMeetingNow(newMeet);
      navigation.navigate('Meet');
    }
  };

  return (
    <View style={[styles.outerContainer, { backgroundColor: colors.bg }]}>
      {toast !== null && (
        <View style={styles.toastWrapper} pointerEvents="box-none">
          <AlertToast message={toast.message} variant={toast.variant} onDismiss={() => setToast(null)} />
        </View>
      )}

      <View
        style={[
          styles.mainLayout,
          { borderColor: colors.border, backgroundColor: colors.cardBg },
          isLargeScreen ? styles.rowLayout : styles.columnLayout,
        ]}
      >
        {(!selectedConversation || isLargeScreen) && (
          <View style={isLargeScreen ? styles.sidebarDesktop : styles.fullWidth}>
            <ChatSidebar
              conversations={conversations}
              currentUserId={user?.id}
              selectedConversation={selectedConversation}
              onSelectConversation={handleSelectConversation}
              onOpenCreateDirect={() => setIsDirectModalOpen(true)}
              onOpenCreateGroup={() => setIsGroupModalOpen(true)}
              isLoading={isLoadingConversations}
              searchQuery={searchQuery}
              onSearchChange={setSearchQuery}
              filter={filter}
              onFilterChange={setFilter}
              onMarkAsRead={markAsRead}
              onMarkAsUnread={markAsUnread}
              onArchive={archiveConversation}
              onUnarchive={unarchiveConversation}
              onDelete={handleDeleteConversation}
            />
          </View>
        )}

        {(selectedConversation || isLargeScreen) && (
          <View style={styles.activePaneContainer}>
            <ChatActivePane
              conversation={selectedConversation}
              messages={messages}
              currentUserId={user?.id}
              currentUserName={user?.name}
              showBackButton={!isLargeScreen}
              onBack={() => handleSelectConversation(null)}
              onSendMessage={handleSendMessage}
              onRetryMessage={retryMessage}
              onEditMessage={editMessage}
              onUnsendMessage={unsendMessage}
              onReactMessage={reactToMessage}
              onTyping={sendTypingNotification}
              onStartVideoCall={(conv) => void handleStartCallFromChat(conv)}
              typingUsers={typingUsers}
              isSending={isSending}
            />
          </View>
        )}
      </View>

      <CreateDirectChatModal
        visible={isDirectModalOpen}
        onClose={() => setIsDirectModalOpen(false)}
        onSubmit={handleCreateDirectChat}
        isSubmitting={isSubmitting}
      />

      <CreateGroupChatModal
        visible={isGroupModalOpen}
        onClose={() => setIsGroupModalOpen(false)}
        onSubmit={handleCreateGroup}
        isSubmitting={isSubmitting}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  outerContainer: {
    flex: 1,
    width: '100%',
    height: '100%',
    alignItems: 'center',
    padding: 0,
    position: 'relative',
  },
  toastWrapper: {
    position: 'absolute',
    top: 12,
    zIndex: 9999,
    width: '90%',
    maxWidth: 500,
    alignSelf: 'center',
  },
  mainLayout: {
    flex: 1,
    width: '100%',
    borderWidth: 1,
    borderRadius: 12,
    overflow: 'hidden',
    marginVertical: 8,
  },
  rowLayout: {
    flexDirection: 'row',
  },
  columnLayout: {
    flexDirection: 'column',
  },
  sidebarDesktop: {
    width: 320,
    height: '100%',
  },
  fullWidth: {
    flex: 1,
    width: '100%',
    height: '100%',
  },
  activePaneContainer: {
    flex: 1,
    height: '100%',
  },
});
