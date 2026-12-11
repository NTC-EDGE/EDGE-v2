import React from 'react';
import { View, Text, FlatList, StyleSheet, Pressable } from 'react-native';
import { Conversation } from '@edge/api';
import { EmptyState, Button, Icon, useTheme } from '@edge/ui';
import { MessageBubble } from './MessageBubble';
import { MessageInputBar } from '../forms/MessageInputBar';
import { ExtendedChatMessage } from '../hooks/useChatMessages';

interface ChatActivePaneProps {
  conversation: Conversation | null;
  messages: ExtendedChatMessage[];
  currentUserId?: string;
  currentUserName?: string;
  showBackButton?: boolean;
  onBack?: () => void;
  onSendMessage: (content: string) => Promise<boolean>;
  onRetryMessage?: (message: ExtendedChatMessage) => void;
  onEditMessage?: (messageId: string, newContent: string) => void;
  onUnsendMessage?: (messageId: string) => void;
  onReactMessage?: (messageId: string, emoji: string) => void;
  onTyping?: () => void;
  onStartVideoCall?: (conversation: Conversation) => void;
  typingUsers?: string[];
  isSending: boolean;
}

export const ChatActivePane: React.FC<ChatActivePaneProps> = ({
  conversation,
  messages,
  currentUserId,
  currentUserName,
  showBackButton = false,
  onBack,
  onSendMessage,
  onRetryMessage,
  onEditMessage,
  onUnsendMessage,
  onReactMessage,
  onTyping,
  onStartVideoCall,
  typingUsers = [],
  isSending,
}) => {
  const { colors } = useTheme();

  if (conversation === null) {
    return (
      <View style={[styles.emptyContainer, { backgroundColor: colors.bg }]}>
        <EmptyState
          title="Select a conversation"
          description="Choose a chat from the list or start a new conversation."
        />
      </View>
    );
  }

  let title = conversation.title;
  if (conversation.type === 'Direct') {
    const otherParticipant = conversation.participants.find(
      (p) => p.userId !== currentUserId && p.userId !== 'self'
    );
    if (otherParticipant !== undefined && otherParticipant.fullName.length > 0) {
      title = otherParticipant.fullName;
    }
  }
  if (title === undefined || title === null || title.length === 0) {
    title = conversation.participants[0]?.fullName ?? 'Chat';
  }
  const isInterRegional = conversation.scope === 'InterRegional';

  return (
    <View style={[styles.container, { backgroundColor: colors.bg }]}>
      <View style={[styles.header, { borderBottomColor: colors.border, backgroundColor: colors.cardBg }]}>
        <View style={styles.headerLeft}>
          {showBackButton && onBack ? (
            <Pressable style={styles.backButton} onPress={onBack} accessibilityLabel="Back to chat list">
              <Icon name="arrow-left" size={20} color={colors.text} />
            </Pressable>
          ) : null}
          <View style={styles.headerTitleArea}>
            <Text style={[styles.title, { color: colors.text }]} numberOfLines={1}>
              {title}
            </Text>
            <View style={styles.subtitleRow}>
              <View
                style={[
                  styles.scopeBadge,
                  { backgroundColor: isInterRegional ? colors.brand.accent + '20' : colors.brand.primary + '20' },
                ]}
              >
                <Text
                  style={[
                    styles.scopeText,
                    { color: isInterRegional ? colors.brand.accent : colors.brand.primary },
                  ]}
                >
                  {isInterRegional ? 'Inter-Regional' : 'My Regional Office'}
                </Text>
              </View>
              <Text style={[styles.participantCount, { color: colors.textMuted }]}>
                {conversation.participants.length} members
              </Text>
            </View>
          </View>
        </View>

        {onStartVideoCall && (
          <Button
            variant="secondary"
            size="sm"
            fullWidth={false}
            leftIcon={<Icon name="video" size={14} color={colors.brand.primary} />}
            onPress={() => onStartVideoCall(conversation)}
          >
            Video Meet
          </Button>
        )}
      </View>

      <FlatList
        data={messages}
        inverted
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => (
          <MessageBubble
            message={item}
            isCurrentUser={item.senderId === currentUserId || item.senderId === 'self'}
            currentUserName={currentUserName}
            onRetry={onRetryMessage}
            onEdit={onEditMessage}
            onUnsend={onUnsendMessage}
            onReact={onReactMessage}
          />
        )}
        contentContainerStyle={styles.listContent}
      />

      {/* Typing Indicator */}
      {typingUsers.length > 0 && (
        <View style={styles.typingContainer}>
          <Text style={[styles.typingText, { color: colors.textMuted }]}>
            {typingUsers.join(', ')} {typingUsers.length === 1 ? 'is' : 'are'} typing...
          </Text>
        </View>
      )}

      <MessageInputBar
        onSendMessage={onSendMessage}
        onTyping={onTyping}
        isSending={isSending}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    height: '100%',
    minWidth: 0,
  },
  emptyContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  header: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    minHeight: 64,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    minWidth: 160,
    gap: 12,
  },
  backButton: {
    padding: 6,
    borderRadius: 8,
  },
  headerTitleArea: {
    flex: 1,
    minWidth: 0,
  },
  title: {
    fontSize: 16,
    fontWeight: '700',
  },
  subtitleRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
    marginTop: 3,
  },
  scopeBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  scopeText: {
    fontSize: 10,
    fontWeight: '700',
  },
  participantCount: {
    fontSize: 11,
  },
  listContent: {
    paddingVertical: 16,
    paddingHorizontal: 8,
  },
  typingContainer: {
    paddingHorizontal: 16,
    paddingVertical: 4,
  },
  typingText: {
    fontSize: 11,
    fontStyle: 'italic',
  },
});
