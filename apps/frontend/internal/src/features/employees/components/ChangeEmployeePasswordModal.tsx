import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  TextInput,
  Pressable,
  Modal,
  StyleSheet,
  Platform,
  useWindowDimensions,
} from 'react-native';
import { Controller } from 'react-hook-form';
import {
  COLORS,
  SPACING,
  RADIUS,
  SHADOWS,
  TYPOGRAPHY,
  Icon as Lucide,
  AlertToast,
} from '@edge/ui';
import { Employee } from '../types/employeeTypes';
import { useChangePasswordForm } from '../hooks/useChangePasswordForm';
import { changeEmailModalStyles as baseStyles } from '../styles/changeEmailModalStyles';

interface ChangeEmployeePasswordModalProps {
  visible: boolean;
  employee: Employee | null;
  onClose: () => void;
  onSuccess: (employee: Employee, message: string) => void;
}

export function ChangeEmployeePasswordModal({
  visible,
  employee,
  onClose,
  onSuccess,
}: ChangeEmployeePasswordModalProps) {
  const { width } = useWindowDimensions();
  const isMobile = width < 768;
  const [copied, setCopied] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const {
    form,
    errorMessage,
    setErrorMessage,
    handleGeneratePassword,
    onSubmit,
    isSubmitting,
  } = useChangePasswordForm({
    visible,
    employee,
    onSuccess,
    onClose,
  });

  useEffect(() => {
    if (!visible) {
      setCopied(false);
      setShowNewPassword(false);
      setShowConfirmPassword(false);
    }
  }, [visible]);

  if (!visible || employee === null) {
    return null;
  }

  const currentNewPassword = form.watch('newPassword');
  const signOutOtherSessions = form.watch('signOutOtherSessions');
  const fullName = `${employee.firstName} ${employee.lastName}`.trim() || employee.email;

  const handleCopyGenerated = async () => {
    if (currentNewPassword.length === 0) return;
    try {
      if (
        Platform.OS === 'web' &&
        typeof navigator !== 'undefined' &&
        navigator.clipboard !== undefined
      ) {
        await navigator.clipboard.writeText(currentNewPassword);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      }
    } catch {
      setErrorMessage('Unable to copy automatically. Copy the password manually before saving.');
    }
  };

  return (
    <Modal
      visible={visible}
      transparent={true}
      animationType="fade"
      onRequestClose={onClose}
    >
      <View style={baseStyles.modalOverlay}>
        <View
          style={[
            baseStyles.modalCard,
            localStyles.cardConstraint,
            isMobile && baseStyles.modalCardMobile,
            SHADOWS.modal,
          ]}
        >
          <View style={baseStyles.headerAccent} />

          <View style={baseStyles.modalHeader}>
            <View style={baseStyles.headerIconContainer}>
              <Lucide name="key" size={20} color={COLORS.brand[700]} />
            </View>
            <View style={baseStyles.headerTitleGroup}>
              <Text style={baseStyles.modalTitle}>Change Password</Text>
              <Text style={baseStyles.modalSubtitle}>
                Current password cannot be viewed. Set a new password for {fullName}.
              </Text>
            </View>

            <Pressable
              style={baseStyles.closeBtn}
              onPress={onClose}
              disabled={isSubmitting}
              accessibilityLabel="Close Modal"
            >
              <Lucide name="x" size={18} color={COLORS.neutral[500]} />
            </Pressable>
          </View>

          {errorMessage !== null && (
            <View style={baseStyles.errorContainer}>
              <AlertToast
                message={errorMessage}
                onDismiss={() => setErrorMessage(null)}
                variant="error"
              />
            </View>
          )}

          <View style={localStyles.formBody}>
            <View style={localStyles.helperRow}>
              <Text style={localStyles.accountLabel} numberOfLines={1}>
                {employee.email}
              </Text>
              <View style={localStyles.helperActions}>
                <Pressable
                  style={localStyles.helperBtn}
                  onPress={() => {
                    handleGeneratePassword();
                    setShowNewPassword(true);
                    setCopied(false);
                  }}
                  disabled={isSubmitting}
                >
                  <Lucide name="refresh-cw" size={13} color={COLORS.brand[700]} />
                  <Text style={localStyles.helperBtnText}>Generate</Text>
                </Pressable>

                {Platform.OS === 'web' && currentNewPassword.length > 0 && (
                  <Pressable
                    style={localStyles.helperBtn}
                    onPress={() => void handleCopyGenerated()}
                    disabled={isSubmitting}
                  >
                    <Lucide
                      name={copied ? 'check' : 'copy'}
                      size={13}
                      color={copied ? COLORS.semantic.success : COLORS.neutral[600]}
                    />
                    <Text
                      style={[
                        localStyles.helperBtnText,
                        copied && { color: COLORS.semantic.success },
                      ]}
                    >
                      {copied ? 'Copied' : 'Copy'}
                    </Text>
                  </Pressable>
                )}
              </View>
            </View>

            <View style={baseStyles.inputGroup}>
              <Text style={baseStyles.label}>
                New Password <Text style={baseStyles.requiredStar}>*</Text>
              </Text>
              <Controller
                control={form.control}
                name="newPassword"
                render={({ field: { onChange, onBlur, value }, fieldState: { error } }) => (
                  <>
                    <View
                      style={[
                        localStyles.passwordFieldBox,
                        error !== undefined && localStyles.passwordFieldBoxError,
                      ]}
                    >
                      <TextInput
                        style={localStyles.passwordInput}
                        placeholder="Min. 8 chars (A-Z, a-z, 0-9, symbol)"
                        placeholderTextColor={COLORS.neutral[400]}
                        value={value}
                        onChangeText={onChange}
                        onBlur={onBlur}
                        secureTextEntry={!showNewPassword}
                        autoCapitalize="none"
                        autoCorrect={false}
                        editable={!isSubmitting}
                      />
                      <Pressable
                        style={localStyles.eyeBtn}
                        onPress={() => setShowNewPassword((prev) => !prev)}
                        accessibilityLabel={showNewPassword ? 'Hide new password' : 'Show new password'}
                      >
                        <Lucide
                          name={showNewPassword ? 'eye-off' : 'eye'}
                          size={16}
                          color={COLORS.neutral[500]}
                        />
                      </Pressable>
                    </View>
                    {error !== undefined && (
                      <Text style={baseStyles.errorText}>{error.message}</Text>
                    )}
                  </>
                )}
              />
            </View>

            <View style={baseStyles.inputGroup}>
              <Text style={baseStyles.label}>
                Confirm Password <Text style={baseStyles.requiredStar}>*</Text>
              </Text>
              <Controller
                control={form.control}
                name="confirmPassword"
                render={({ field: { onChange, onBlur, value }, fieldState: { error } }) => (
                  <>
                    <View
                      style={[
                        localStyles.passwordFieldBox,
                        error !== undefined && localStyles.passwordFieldBoxError,
                      ]}
                    >
                      <TextInput
                        style={localStyles.passwordInput}
                        placeholder="Re-enter new password"
                        placeholderTextColor={COLORS.neutral[400]}
                        value={value}
                        onChangeText={onChange}
                        onBlur={onBlur}
                        secureTextEntry={!showConfirmPassword}
                        autoCapitalize="none"
                        autoCorrect={false}
                        editable={!isSubmitting}
                      />
                      <Pressable
                        style={localStyles.eyeBtn}
                        onPress={() => setShowConfirmPassword((prev) => !prev)}
                        accessibilityLabel={
                          showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'
                        }
                      >
                        <Lucide
                          name={showConfirmPassword ? 'eye-off' : 'eye'}
                          size={16}
                          color={COLORS.neutral[500]}
                        />
                      </Pressable>
                    </View>
                    {error !== undefined && (
                      <Text style={baseStyles.errorText}>{error.message}</Text>
                    )}
                  </>
                )}
              />
            </View>

            <Pressable
              style={localStyles.checkboxRow}
              onPress={() =>
                form.setValue('signOutOtherSessions', !signOutOtherSessions)
              }
              disabled={isSubmitting}
            >
              <View
                style={[
                  localStyles.checkboxBox,
                  signOutOtherSessions && localStyles.checkboxBoxChecked,
                ]}
              >
                {signOutOtherSessions && (
                  <Lucide name="check" size={12} color={COLORS.neutral.white} />
                )}
              </View>
              <Text style={localStyles.checkboxLabel}>Sign out active sessions</Text>
            </Pressable>
          </View>

          <View style={baseStyles.modalFooter}>
            <Pressable
              style={baseStyles.cancelBtn}
              onPress={onClose}
              disabled={isSubmitting}
            >
              <Text style={baseStyles.cancelBtnText}>Cancel</Text>
            </Pressable>

            <Pressable
              style={[
                baseStyles.submitBtn,
                isSubmitting && baseStyles.submitBtnDisabled,
              ]}
              onPress={onSubmit}
              disabled={isSubmitting}
            >
              <Lucide
                name={isSubmitting ? 'loader' : 'check'}
                size={16}
                color={COLORS.neutral.white}
                style={{ marginRight: 6 }}
              />
              <Text style={baseStyles.submitBtnText}>
                {isSubmitting ? 'Saving...' : 'Save Password'}
              </Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const localStyles = StyleSheet.create({
  cardConstraint: {
    width: '100%',
    maxWidth: 440,
    alignSelf: 'center',
  },
  formBody: {
    paddingHorizontal: SPACING[20],
    paddingTop: SPACING[12],
    paddingBottom: SPACING[8],
    gap: SPACING[12],
  },
  helperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING[8],
  },
  accountLabel: {
    flex: 1,
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    color: COLORS.neutral[600],
  },
  helperActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[12],
  },
  helperBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 2,
  },
  helperBtnText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    fontWeight: TYPOGRAPHY.weights.semibold,
    color: COLORS.brand[700],
  },
  checkboxRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[8],
    paddingVertical: 4,
  },
  checkboxBox: {
    width: 18,
    height: 18,
    borderRadius: RADIUS.sm,
    borderWidth: 1.5,
    borderColor: COLORS.neutral[400],
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.neutral.white,
  },
  checkboxBoxChecked: {
    borderColor: COLORS.brand[700],
    backgroundColor: COLORS.brand[700],
  },
  checkboxLabel: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    color: COLORS.neutral[700],
  },
  passwordFieldBox: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: COLORS.neutral[300],
    borderRadius: RADIUS.input,
    backgroundColor: COLORS.neutral.white,
    paddingHorizontal: SPACING[12],
    minHeight: 42,
  },
  passwordFieldBoxError: {
    borderColor: COLORS.semantic.error,
  },
  passwordInput: {
    flex: 1,
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 14,
    color: COLORS.neutral[900],
    paddingVertical: SPACING[8],
    borderWidth: 0,
    ...(Platform.OS === 'web' ? { outlineWidth: 0 } : {}),
  },
  eyeBtn: {
    paddingLeft: SPACING[8],
    paddingVertical: SPACING[4],
  },
});
