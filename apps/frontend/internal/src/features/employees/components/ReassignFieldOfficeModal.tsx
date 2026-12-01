import React from 'react';
import {
  StyleSheet,
  Modal,
  View,
  Text,
  Pressable,
  ScrollView,
  Platform,
} from 'react-native';
import { COLORS, SPACING, RADIUS, SHADOWS, TYPOGRAPHY, Icon as Lucide, useTheme } from '@edge/ui';
import { FieldOffice, ReassignFieldOfficeResultDto } from '@edge/api';
import { Employee } from '../types/employeeTypes';
import { useReassignFieldOfficeForm } from '../hooks/useReassignFieldOfficeForm';
import { ReassignFieldOfficeForm } from '../forms/ReassignFieldOfficeForm';

interface ReassignFieldOfficeModalProps {
  visible: boolean;
  tenantId?: string;
  employee: Employee | null;
  fieldOffices: FieldOffice[];
  onClose: () => void;
  onSuccess: (result: ReassignFieldOfficeResultDto, employee: Employee) => Promise<void> | void;
}

export function ReassignFieldOfficeModal({
  visible,
  tenantId,
  employee,
  fieldOffices,
  onClose,
  onSuccess,
}: ReassignFieldOfficeModalProps) {
  const { colors, isDark } = useTheme();

  const { form, errorMessage, isSubmitting, onSubmit } = useReassignFieldOfficeForm({
    visible,
    tenantId,
    employee,
    onSuccess,
  });

  if (!visible || employee === null) {
    return null;
  }

  const activeFieldOffices = fieldOffices.filter((fo) => fo.isActive);
  const selectedTargetOfficeId = form.watch('targetFieldOfficeId');
  const selectedReason = form.watch('reason');

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <View style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={isSubmitting ? undefined : onClose} />
        <View
          style={[
            styles.dialog,
            SHADOWS.modal,
            {
              backgroundColor: isDark ? colors.neutral[900] : COLORS.neutral.white,
              borderColor: colors.border,
            },
          ]}
        >
          {/* Header */}
          <View style={[styles.header, { borderBottomColor: colors.border }]}>
            <View style={styles.headerTitleRow}>
              <View
                style={[
                  styles.headerIconBadge,
                  { backgroundColor: isDark ? 'rgba(37, 99, 235, 0.2)' : '#EFF6FF' },
                ]}
              >
                <Lucide name="repeat" size={18} color={isDark ? '#60A5FA' : COLORS.brand[700]} />
              </View>
              <View style={styles.headerTextCol}>
                <Text style={[styles.headerTitle, { color: colors.text }]}>
                  Reassign Field Office
                </Text>
                <Text style={[styles.headerSubtitle, { color: colors.textMuted }]}>
                  Move employee to another active field office within your regional tenant
                </Text>
              </View>
            </View>
            <Pressable
              onPress={onClose}
              disabled={isSubmitting}
              style={styles.closeBtn}
              accessibilityLabel="Close Reassign Field Office Modal"
            >
              <Lucide name="x" size={18} color={colors.textMuted} />
            </Pressable>
          </View>

          <ScrollView
            style={styles.bodyScroll}
            contentContainerStyle={styles.bodyContent}
            keyboardShouldPersistTaps="handled"
          >
            <ReassignFieldOfficeForm
              control={form.control}
              employee={employee}
              activeFieldOffices={activeFieldOffices}
              selectedTargetOfficeId={selectedTargetOfficeId}
              selectedReason={selectedReason}
              onSelectTargetOffice={(officeId) => {
                form.setValue('targetFieldOfficeId', officeId, { shouldValidate: true });
              }}
              onSelectReason={(reason) => {
                form.setValue('reason', reason, { shouldValidate: true });
              }}
              errorMessage={errorMessage}
              isSubmitting={isSubmitting}
              onCancel={onClose}
              onSubmit={onSubmit}
            />
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.58)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: SPACING[16],
  },
  dialog: {
    width: '100%',
    maxWidth: 520,
    maxHeight: '90%',
    alignSelf: 'center',
    borderRadius: RADIUS.card,
    borderWidth: 1,
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING[20],
    paddingVertical: SPACING[16],
    borderBottomWidth: 1,
    gap: SPACING[12],
  },
  headerTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[12],
    flex: 1,
    minWidth: 0,
  },
  headerIconBadge: {
    width: 38,
    height: 38,
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
  },
  headerTextCol: {
    flex: 1,
    minWidth: 0,
  },
  headerTitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 16,
    fontWeight: TYPOGRAPHY.weights.bold,
  },
  headerSubtitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    marginTop: 2,
  },
  closeBtn: {
    padding: SPACING[6],
    borderRadius: 8,
    ...Platform.select({
      web: { cursor: 'pointer' },
    }),
  },
  bodyScroll: {
    width: '100%',
  },
  bodyContent: {
    padding: SPACING[20],
  },
});
