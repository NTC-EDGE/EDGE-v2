import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { FormFieldInput, Icon, ModalDialog, useTheme } from '@edge/ui';
import { createGroupChatSchema, CreateGroupChatFormValues } from '../schemas/chatSchemas';
import { TenantParticipantPicker } from '../../../shared/components';

interface CreateGroupChatModalProps {
  visible: boolean;
  onClose: () => void;
  onSubmit: (values: CreateGroupChatFormValues) => Promise<void>;
  isSubmitting: boolean;
}

const SCOPE_OPTIONS: {
  id: 'IntraRegional' | 'InterRegional';
  label: string;
  icon: 'shield' | 'globe';
}[] = [
  { id: 'IntraRegional', label: 'Regional Only', icon: 'shield' },
  { id: 'InterRegional', label: 'Inter-Regional', icon: 'globe' },
];

export const CreateGroupChatModal: React.FC<CreateGroupChatModalProps> = ({
  visible,
  onClose,
  onSubmit,
  isSubmitting,
}) => {
  const { colors, isDark } = useTheme();
  const { control, handleSubmit, setValue, reset } = useForm<CreateGroupChatFormValues>({
    resolver: zodResolver(createGroupChatSchema),
    defaultValues: {
      title: '',
      description: '',
      scope: 'IntraRegional',
      participantUserIds: [],
    },
  });

  const selectedUserIds = useWatch({ control, name: 'participantUserIds' }) || [];
  const scope = useWatch({ control, name: 'scope' }) || 'IntraRegional';

  const handleSelectedUserIdsChange = (userIds: string[]) => {
    setValue('participantUserIds', userIds, { shouldValidate: true });
  };

  const handleFormSubmit = async (values: CreateGroupChatFormValues) => {
    await onSubmit(values);
    reset();
    onClose();
  };

  return (
    <ModalDialog
      visible={visible}
      onClose={onClose}
      title="Create Group Chat"
      subtitle="Choose scope and filter officers by region or role."
      icon="users"
      confirmText="Create Group"
      cancelText="Cancel"
      onConfirm={handleSubmit(handleFormSubmit)}
      isLoading={isSubmitting}
      maxWidth={540}
    >
      <View style={styles.formContent}>
        <FormFieldInput
          control={control}
          name="title"
          label="Group Title"
          placeholder="e.g. Operations & Finance Taskforce"
        />
        <FormFieldInput
          control={control}
          name="description"
          label="Description (Optional)"
          placeholder="Purpose of this group..."
        />

        <View style={styles.scopeSection}>
          <Text style={[styles.fieldLabel, { color: colors.text }]}>Access Scope</Text>
          <View style={styles.scopeRow}>
            {SCOPE_OPTIONS.map((opt) => {
              const selected = scope === opt.id;
              return (
                <Pressable
                  key={opt.id}
                  style={[
                    styles.scopeChip,
                    {
                      borderColor: selected ? colors.brand.primary : colors.border,
                      backgroundColor: selected
                        ? colors.brand.primary + '18'
                        : isDark
                          ? 'rgba(255,255,255,0.05)'
                          : '#F8FAFC',
                    },
                  ]}
                  onPress={() => setValue('scope', opt.id, { shouldValidate: true })}
                >
                  <Icon
                    name={opt.icon}
                    size={13}
                    color={selected ? colors.brand.primary : colors.textMuted}
                  />
                  <Text
                    style={[
                      styles.scopeChipText,
                      {
                        color: selected ? colors.brand.primary : colors.textMuted,
                        fontWeight: selected ? '700' : '500',
                      },
                    ]}
                  >
                    {opt.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        <TenantParticipantPicker
          scope={scope}
          label={`Add Participants (${selectedUserIds.length} selected)`}
          selectedUserIds={selectedUserIds}
          onSelectedUserIdsChange={handleSelectedUserIdsChange}
          listMaxHeight={180}
          enabled={visible}
        />
      </View>
    </ModalDialog>
  );
};

const styles = StyleSheet.create({
  formContent: {
    gap: 12,
  },
  scopeSection: {
    gap: 6,
  },
  fieldLabel: {
    fontSize: 12,
    fontWeight: '600',
  },
  scopeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  scopeChip: {
    flex: 1,
    minWidth: 160,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1,
  },
  scopeChipText: {
    fontSize: 12,
  },
});
