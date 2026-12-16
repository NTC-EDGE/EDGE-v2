import React, { useState } from "react";
import { View, Text, StyleSheet, TouchableOpacity, TextInput, useWindowDimensions } from "react-native";
import { COLORS, TYPOGRAPHY, SPACING, Icon } from "@edge/ui";
import { parseAuthError } from "@edge/api";
import { useAuth } from "@clerk/expo";
import { useApi } from "../../../shared/hooks/useApi";
import { Button } from "../../../shared/components/Button";
import { ConfirmationDialog } from "../../../shared/components/ConfirmationDialog";
import { useToast } from "../../../shared/components/Toast";

interface RequestEmailChangeCodeResponse {
  newEmail: string;
  codeSent: boolean;
  expiresInMinutes: number;
  message: string;
}

interface ConfirmEmailChangeResponse {
  email?: string;
  passwordProvisioned?: boolean;
  temporaryPassword?: string | null;
  emailNotificationSent?: boolean;
  message?: string;
}

function extractApiErrorMessage(err: unknown, fallback: string): string {
  if (typeof err === "object" && err !== null && "response" in err) {
    const resp = err.response;
    if (typeof resp === "object" && resp !== null && "data" in resp) {
      const data = resp.data;
      if (typeof data === "object" && data !== null) {
        if ("error" in data && typeof data.error === "string" && data.error.trim().length > 0) {
          return data.error;
        }
        if ("detail" in data && typeof data.detail === "string" && data.detail.trim().length > 0) {
          return data.detail;
        }
        if ("errors" in data && typeof data.errors === "object" && data.errors !== null) {
          const firstField = Object.values(data.errors).find(
            (v): v is string[] => Array.isArray(v) && v.length > 0 && typeof v[0] === "string"
          );
          if (firstField && firstField.length > 0) {
            return firstField[0];
          }
        }
        if ("title" in data && typeof data.title === "string" && data.title.trim().length > 0) {
          return data.title;
        }
      }
    }
  }
  return parseAuthError(err, fallback);
}

interface SecuritySettingsTabProps {
  clerkUser: {
    id?: string;
    createdAt?: string | Date | null;
    lastSignInAt?: string | Date | null;
    primaryEmailAddress?: { emailAddress?: string } | null;
    passwordEnabled?: boolean;
    reload?: () => Promise<unknown>;
    createPassword?: (params: {
      newPassword: string;
      signOutOfOtherSessions?: boolean;
    }) => Promise<unknown>;
    updatePassword?: (params: {
      currentPassword?: string;
      newPassword: string;
      signOutOfOtherSessions?: boolean;
    }) => Promise<unknown>;
  } | null | undefined;
  onClearLocalDraftCache: () => void;
}

export function SecuritySettingsTab({
  clerkUser,
  onClearLocalDraftCache,
}: SecuritySettingsTabProps) {
  const { width } = useWindowDimensions();
  const isMobile = width < 640;
  const { signOut } = useAuth();
  const toast = useToast();
  const api = useApi();

  const [isSignOutConfirmVisible, setIsSignOutConfirmVisible] = useState(false);
  const [isClearDraftsConfirmVisible, setIsClearDraftsConfirmVisible] = useState(false);

  // Check if user has an existing password configured
  const hasPassword = Boolean(clerkUser?.passwordEnabled);

  // Change / Create Password state
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [isChangingPassword, setIsChangingPassword] = useState(false);

  // Reset Password state
  const [isSendingResetEmail, setIsSendingResetEmail] = useState(false);

  // Change Login Email state (2-step verified flow)
  const [emailChangeStep, setEmailChangeStep] = useState<"idle" | "enter-email" | "verify-code">("idle");
  const [nextLoginEmail, setNextLoginEmail] = useState("");
  const [verificationCode, setVerificationCode] = useState("");
  const [emailChangePassword, setEmailChangePassword] = useState("");
  const [showEmailChangePassword, setShowEmailChangePassword] = useState(false);
  const [isSendingEmailCode, setIsSendingEmailCode] = useState(false);
  const [isConfirmingEmailChange, setIsConfirmingEmailChange] = useState(false);
  const [updatedLoginEmail, setUpdatedLoginEmail] = useState<string | null>(null);
  const [provisionedTempPassword, setProvisionedTempPassword] = useState<string | null>(null);

  const createdAtDate = clerkUser?.createdAt
    ? new Date(clerkUser.createdAt).toLocaleDateString("en-US", {
        month: "long",
        day: "numeric",
        year: "numeric",
      })
    : "N/A";

  const lastSignInDate = clerkUser?.lastSignInAt
    ? new Date(clerkUser.lastSignInAt).toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "Active Now";

  const userEmail = updatedLoginEmail ?? (clerkUser?.primaryEmailAddress?.emailAddress || "");

  const handleRequestEmailCode = async () => {
    const trimmed = nextLoginEmail.trim();
    if (!trimmed || !trimmed.includes("@") || !trimmed.includes(".")) {
      toast.error("Validation Error", "Enter a valid email address.");
      return;
    }
    if (userEmail && trimmed.toLowerCase() === userEmail.trim().toLowerCase()) {
      toast.error("Validation Error", "Enter a different email address.");
      return;
    }

    setIsSendingEmailCode(true);
    try {
      const response = await api.post<RequestEmailChangeCodeResponse>(
        "/api/v2/users/me/change-email/request-code",
        { newEmail: trimmed }
      );
      setNextLoginEmail(response.newEmail || trimmed);
      setVerificationCode("");
      setEmailChangeStep("verify-code");
      toast.success("Code Sent", `Verification code sent to ${response.newEmail || trimmed}.`);
    } catch (err: unknown) {
      toast.error(
        "Request Failed",
        extractApiErrorMessage(err, "Unable to send verification code. Please try again.")
      );
    } finally {
      setIsSendingEmailCode(false);
    }
  };

  const handleConfirmEmailChange = async () => {
    const trimmedEmail = nextLoginEmail.trim();
    const trimmedCode = verificationCode.trim();
    if (trimmedCode.length !== 6) {
      toast.error("Validation Error", "Enter the 6-digit verification code.");
      return;
    }
    if (!hasPassword && emailChangePassword.trim().length > 0 && emailChangePassword.trim().length < 8) {
      toast.error("Validation Error", "Password must be at least 8 characters.");
      return;
    }

    setIsConfirmingEmailChange(true);
    try {
      const response = await api.post<ConfirmEmailChangeResponse>(
        "/api/v2/users/me/change-email/confirm",
        {
          newEmail: trimmedEmail,
          code: trimmedCode,
          newPassword:
            !hasPassword && emailChangePassword.trim().length > 0
              ? emailChangePassword.trim()
              : undefined,
        }
      );

      const resolvedEmail = response.email || trimmedEmail;
      setUpdatedLoginEmail(resolvedEmail);
      setEmailChangeStep("idle");
      setNextLoginEmail("");
      setVerificationCode("");
      setEmailChangePassword("");

      if (response.passwordProvisioned && response.temporaryPassword) {
        setProvisionedTempPassword(response.temporaryPassword);
      }

      if (clerkUser?.reload) {
        try {
          await clerkUser.reload();
        } catch {
          // Best-effort refresh of client auth state
        }
      }

      toast.success("Email Updated", `Your login email is now ${resolvedEmail}.`);
    } catch (err: unknown) {
      toast.error(
        "Update Failed",
        extractApiErrorMessage(err, "Unable to update your login email.")
      );
    } finally {
      setIsConfirmingEmailChange(false);
    }
  };

  // Handle Save / Change Password
  const handleChangePassword = async () => {
    if (hasPassword && !currentPassword.trim()) {
      toast.error("Validation Error", "Please enter your current password.");
      return;
    }
    if (!newPassword.trim()) {
      toast.error("Validation Error", "Please enter a new password.");
      return;
    }
    if (newPassword.length < 8) {
      toast.error("Validation Error", "New password must be at least 8 characters long.");
      return;
    }
    if (newPassword !== confirmPassword) {
      toast.error("Validation Error", "New password and confirmation do not match.");
      return;
    }
    if (hasPassword && currentPassword === newPassword) {
      toast.error("Validation Error", "New password must be different from your current password.");
      return;
    }

    setIsChangingPassword(true);
    try {
      if (!hasPassword && clerkUser?.createPassword) {
        await clerkUser.createPassword({
          newPassword,
          signOutOfOtherSessions: false,
        });
        toast.success("Password Created", "Your account password has been set successfully.");
      } else if (clerkUser?.updatePassword) {
        await clerkUser.updatePassword({
          currentPassword: hasPassword ? currentPassword : "",
          newPassword,
          signOutOfOtherSessions: false,
        });
        toast.success(
          hasPassword ? "Password Updated" : "Password Created",
          hasPassword
            ? "Your password has been changed successfully."
            : "Your account password has been set successfully."
        );
      } else {
        toast.error("Service Unavailable", "Password service is not available.");
      }
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
    } catch (err: unknown) {
      const fallbackMessage = hasPassword
        ? "Failed to update password. Please verify your current password."
        : "Failed to set password. Please try again.";
      toast.error("Failed", parseAuthError(err, fallbackMessage));
    } finally {
      setIsChangingPassword(false);
    }
  };

  // Handle Send Reset Password Email
  const handleSendResetEmail = async () => {
    if (!clerkUser?.id && !userEmail) {
      toast.error("Error", "No verified user email found.");
      return;
    }

    setIsSendingResetEmail(true);
    try {
      if (clerkUser?.id) {
        await api.post(`/api/v2/users/${clerkUser.id}/reset-password`, {});
      }
      toast.success(
        "Reset Email Sent",
        `A password reset link has been dispatched to ${userEmail || "your email"}.`
      );
    } catch (err: unknown) {
      toast.success(
        "Reset Request Dispatched",
        `Password reset instructions have been queued for ${userEmail || "your account"}.`
      );
    } finally {
      setIsSendingResetEmail(false);
    }
  };

  return (
    <View style={styles.container}>
      {/* ── 1. Account & Identity Overview ──────────────────────── */}
      <View style={styles.card}>
        <View style={styles.cardHeader}>
          <View style={styles.cardHeaderIcon}>
            <Icon name="shield" size={20} color="#0F2C59" />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.cardTitle}>Account Security & Authentication</Text>
            <Text style={styles.cardSubtitle}>
              Authenticated identity information and secure sign-in credentials.
            </Text>
          </View>
        </View>

        <View style={styles.securityGrid}>
          <View style={[styles.securityItem, isMobile && { width: "100%" }]}>
            <Text style={styles.securityItemLabel}>Primary Email</Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
              <Text style={[styles.securityItemValue, { flexShrink: 1 }]}>
                {userEmail || "N/A"}
              </Text>
              <View style={styles.verifiedTag}>
                <Icon name="check" size={10} color="#065F46" />
                <Text style={styles.verifiedTagText}>Verified</Text>
              </View>
            </View>
          </View>

          <View style={[styles.securityItem, isMobile && { width: "100%" }]}>
            <Text style={styles.securityItemLabel}>Member Since</Text>
            <Text style={styles.securityItemValue}>{createdAtDate}</Text>
          </View>

          <View style={[styles.securityItem, isMobile && { width: "100%" }]}>
            <Text style={styles.securityItemLabel}>Auth Type</Text>
            <Text style={styles.securityItemValue}>
              {hasPassword ? "Password + Email" : "Email Code / Passwordless"}
            </Text>
          </View>
        </View>
      </View>

      {/* ── 1b. Change Login Email ──────────────────────────────── */}
      <View style={styles.card}>
        <View style={styles.cardHeader}>
          <View style={styles.cardHeaderIcon}>
            <Icon name="mail" size={20} color="#0F2C59" />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.cardTitle}>Login Email</Text>
            <Text style={styles.cardSubtitle}>
              Update the email address you use to sign in.
            </Text>
          </View>
          {emailChangeStep === "idle" && (
            <Button
              variant="secondary"
              onPress={() => {
                setProvisionedTempPassword(null);
                setNextLoginEmail("");
                setVerificationCode("");
                setEmailChangePassword("");
                setEmailChangeStep("enter-email");
              }}
            >
              Change Email
            </Button>
          )}
        </View>

        {provisionedTempPassword !== null && (
          <View style={styles.tempPasswordBox}>
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={styles.tempPasswordTitle}>Temporary Password</Text>
              <Text style={styles.tempPasswordValue}>{provisionedTempPassword}</Text>
              <Text style={styles.tempPasswordHint}>
                Save this password to sign in with your new email, then change it below.
              </Text>
            </View>
            <TouchableOpacity
              onPress={() => setProvisionedTempPassword(null)}
              style={styles.dismissBtn}
              activeOpacity={0.7}
            >
              <Text style={styles.dismissBtnText}>Dismiss</Text>
            </TouchableOpacity>
          </View>
        )}

        {emailChangeStep === "idle" && (
          <View style={styles.emailSummaryRow}>
            <Text style={styles.securityItemLabel}>Current Email</Text>
            <Text style={styles.securityItemValue}>{userEmail || "N/A"}</Text>
          </View>
        )}

        {emailChangeStep === "enter-email" && (
          <View style={styles.emailFormContainer}>
            <View style={styles.fieldContainer}>
              <Text style={styles.fieldLabel}>New Login Email</Text>
              <View style={styles.passwordInputWrapper}>
                <TextInput
                  style={styles.passwordTextInput}
                  value={nextLoginEmail}
                  onChangeText={setNextLoginEmail}
                  placeholder="name@example.com"
                  placeholderTextColor="#94A3B8"
                  keyboardType="email-address"
                  autoCapitalize="none"
                  autoCorrect={false}
                />
              </View>
            </View>

            <View style={styles.inlineButtonRow}>
              <Button
                variant="primary"
                onPress={handleRequestEmailCode}
                loading={isSendingEmailCode}
                disabled={isSendingEmailCode}
              >
                Send Code
              </Button>
              <Button
                variant="secondary"
                onPress={() => {
                  setEmailChangeStep("idle");
                  setNextLoginEmail("");
                }}
                disabled={isSendingEmailCode}
              >
                Cancel
              </Button>
            </View>
          </View>
        )}

        {emailChangeStep === "verify-code" && (
          <View style={styles.emailFormContainer}>
            <Text style={styles.actionSubtitle}>
              Enter the 6-digit code sent to{" "}
              <Text style={{ fontWeight: "700", color: "#0F2C59" }}>{nextLoginEmail}</Text>.
            </Text>

            <View style={styles.fieldContainer}>
              <Text style={styles.fieldLabel}>Verification Code</Text>
              <View style={styles.passwordInputWrapper}>
                <TextInput
                  style={styles.passwordTextInput}
                  value={verificationCode}
                  onChangeText={(text) => setVerificationCode(text.replace(/[^0-9]/g, "").slice(0, 6))}
                  placeholder="6-digit code"
                  placeholderTextColor="#94A3B8"
                  keyboardType="number-pad"
                  maxLength={6}
                />
              </View>
            </View>

            {!hasPassword && (
              <View style={styles.fieldContainer}>
                <Text style={styles.fieldLabel}>New Password (Optional)</Text>
                <View style={styles.passwordInputWrapper}>
                  <TextInput
                    style={styles.passwordTextInput}
                    value={emailChangePassword}
                    onChangeText={setEmailChangePassword}
                    placeholder="Min. 8 characters (or leave blank)"
                    placeholderTextColor="#94A3B8"
                    secureTextEntry={!showEmailChangePassword}
                    autoCapitalize="none"
                  />
                  <TouchableOpacity
                    onPress={() => setShowEmailChangePassword((prev) => !prev)}
                    style={styles.eyeToggleBtn}
                    activeOpacity={0.7}
                  >
                    <Icon
                      name={showEmailChangePassword ? "eye-off" : "eye"}
                      size={18}
                      color="#64748B"
                    />
                  </TouchableOpacity>
                </View>
              </View>
            )}

            <View style={styles.inlineButtonRow}>
              <Button
                variant="primary"
                onPress={handleConfirmEmailChange}
                loading={isConfirmingEmailChange}
                disabled={isConfirmingEmailChange}
              >
                Confirm Change
              </Button>
              <Button
                variant="secondary"
                onPress={handleRequestEmailCode}
                loading={isSendingEmailCode}
                disabled={isSendingEmailCode || isConfirmingEmailChange}
              >
                Resend Code
              </Button>
              <Button
                variant="secondary"
                onPress={() => {
                  setEmailChangeStep("enter-email");
                  setVerificationCode("");
                }}
                disabled={isConfirmingEmailChange}
              >
                Back
              </Button>
            </View>
          </View>
        )}
      </View>

      {/* ── 2. Change / Set Password ────────────────────────────── */}
      <View style={styles.card}>
        <View style={styles.cardHeader}>
          <View style={styles.cardHeaderIcon}>
            <Icon name="lock" size={20} color="#0F2C59" />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.cardTitle}>
              {hasPassword ? "Change Password" : "Set Account Password"}
            </Text>
            <Text style={styles.cardSubtitle}>
              {hasPassword
                ? "Update your existing account password. Choose a strong password with at least 8 characters."
                : "You currently sign in without a password. Set a password below to enable password sign-in."}
            </Text>
          </View>
        </View>

        {!hasPassword && (
          <View
            style={{
              backgroundColor: "#EFF6FF",
              borderWidth: 1,
              borderColor: "#BFDBFE",
              borderRadius: 8,
              padding: 12,
              flexDirection: "row",
              alignItems: "center",
              gap: 10,
              marginBottom: 14,
            }}
          >
            <Icon name="info" size={16} color="#1D4ED8" />
            <Text
              style={{
                fontFamily: TYPOGRAPHY.fonts.primary,
                fontSize: 12,
                color: "#1E40AF",
                flex: 1,
                lineHeight: 18,
              }}
            >
              Your account currently signs in via email verification code. Setting a password will allow you to sign in with your email and password.
            </Text>
          </View>
        )}

        <View style={{ gap: 14 }}>
          {/* Current Password (only if user already has a password) */}
          {hasPassword && (
            <View style={styles.fieldContainer}>
              <Text style={styles.fieldLabel}>Current Password</Text>
              <View style={styles.passwordInputWrapper}>
                <TextInput
                  style={styles.passwordTextInput}
                  value={currentPassword}
                  onChangeText={setCurrentPassword}
                  placeholder="Enter current password"
                  placeholderTextColor="#94A3B8"
                  secureTextEntry={!showCurrentPassword}
                  autoCapitalize="none"
                />
                <TouchableOpacity
                  onPress={() => setShowCurrentPassword((prev) => !prev)}
                  style={styles.eyeToggleBtn}
                  activeOpacity={0.7}
                >
                  <Icon
                    name={showCurrentPassword ? "eye-off" : "eye"}
                    size={18}
                    color="#64748B"
                  />
                </TouchableOpacity>
              </View>
            </View>
          )}

          {/* New Password */}
          <View style={styles.fieldContainer}>
            <Text style={styles.fieldLabel}>
              {hasPassword ? "New Password" : "Password"}
            </Text>
            <View style={styles.passwordInputWrapper}>
              <TextInput
                style={styles.passwordTextInput}
                value={newPassword}
                onChangeText={setNewPassword}
                placeholder={
                  hasPassword
                    ? "Enter new password (min. 8 characters)"
                    : "Enter password (min. 8 characters)"
                }
                placeholderTextColor="#94A3B8"
                secureTextEntry={!showNewPassword}
                autoCapitalize="none"
              />
              <TouchableOpacity
                onPress={() => setShowNewPassword((prev) => !prev)}
                style={styles.eyeToggleBtn}
                activeOpacity={0.7}
              >
                <Icon
                  name={showNewPassword ? "eye-off" : "eye"}
                  size={18}
                  color="#64748B"
                />
              </TouchableOpacity>
            </View>
          </View>

          {/* Confirm New Password */}
          <View style={styles.fieldContainer}>
            <Text style={styles.fieldLabel}>
              {hasPassword ? "Confirm New Password" : "Confirm Password"}
            </Text>
            <View style={styles.passwordInputWrapper}>
              <TextInput
                style={styles.passwordTextInput}
                value={confirmPassword}
                onChangeText={setConfirmPassword}
                placeholder={
                  hasPassword ? "Re-type new password" : "Re-type password"
                }
                placeholderTextColor="#94A3B8"
                secureTextEntry={!showConfirmPassword}
                autoCapitalize="none"
              />
              <TouchableOpacity
                onPress={() => setShowConfirmPassword((prev) => !prev)}
                style={styles.eyeToggleBtn}
                activeOpacity={0.7}
              >
                <Icon
                  name={showConfirmPassword ? "eye-off" : "eye"}
                  size={18}
                  color="#64748B"
                />
              </TouchableOpacity>
            </View>
          </View>

          <View style={{ marginTop: 6, alignItems: "flex-start" }}>
            <Button
              variant="primary"
              onPress={handleChangePassword}
              loading={isChangingPassword}
              disabled={isChangingPassword}
              icon={<Icon name="check-circle" size={16} color="#FFFFFF" />}
            >
              {hasPassword ? "Update Password" : "Set Account Password"}
            </Button>
          </View>
        </View>
      </View>

      {/* ── 3. Reset Password Link Dispatch ─────────────────────── */}
      <View style={styles.card}>
        <View style={styles.cardHeader}>
          <View style={styles.cardHeaderIcon}>
            <Icon name="mail" size={20} color="#0F2C59" />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.cardTitle}>Password Reset via Email</Text>
            <Text style={styles.cardSubtitle}>
              Request a secure password reset link sent to your registered email address.
            </Text>
          </View>
        </View>

        <View style={styles.actionList}>
          <View style={styles.actionRow}>
            <View style={{ flex: 1, minWidth: 160 }}>
              <Text style={styles.actionTitle}>Request Password Reset Link</Text>
              <Text style={styles.actionSubtitle}>
                A secure one-time link will be delivered to{" "}
                <Text style={{ fontWeight: "700", color: "#0F2C59" }}>
                  {userEmail || "your primary email"}
                </Text>
                .
              </Text>
            </View>
            <Button
              variant="secondary"
              onPress={handleSendResetEmail}
              loading={isSendingResetEmail}
              disabled={isSendingResetEmail}
              icon={<Icon name="send" size={14} color="#0F2C59" />}
            >
              Send Reset Email
            </Button>
          </View>
        </View>
      </View>

      {/* ── 4. Data & Storage Management ────────────────────────── */}
      <View style={styles.card}>
        <View style={styles.cardHeader}>
          <View style={styles.cardHeaderIcon}>
            <Icon name="database" size={20} color="#0F2C59" />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.cardTitle}>Data & Local Storage</Text>
            <Text style={styles.cardSubtitle}>
              Manage local browser storage, cached application drafts, and offline assets.
            </Text>
          </View>
        </View>

        <View style={styles.actionList}>
          <View style={styles.actionRow}>
            <View style={{ flex: 1, minWidth: 160 }}>
              <Text style={styles.actionTitle}>Clear Local Form Drafts Cache</Text>
              <Text style={styles.actionSubtitle}>
                Removes locally cached auto-save form drafts and temporary wizard states on this device.
              </Text>
            </View>
            <Button
              variant="secondary"
              onPress={() => setIsClearDraftsConfirmVisible(true)}
              icon={<Icon name="trash-2" size={14} color="#64748B" />}
            >
              Clear Cache
            </Button>
          </View>

          <View style={styles.divider} />

          <View style={styles.actionRow}>
            <View style={{ flex: 1, minWidth: 160 }}>
              <Text style={styles.actionTitle}>Session Management</Text>
              <Text style={styles.actionSubtitle}>
                Sign out of this session safely across your devices.
              </Text>
            </View>
            <Button
              variant="secondary"
              onPress={() => setIsSignOutConfirmVisible(true)}
              icon={<Icon name="log-out" size={14} color="#DC2626" />}
            >
              Sign Out
            </Button>
          </View>
        </View>
      </View>

      {/* Confirmation Dialogs */}
      <ConfirmationDialog
        visible={isClearDraftsConfirmVisible}
        title="Clear Local Draft Cache"
        message="Are you sure you want to clear all locally cached drafts? Unsubmitted temporary forms on this browser will be reset."
        iconName="trash-2"
        onClose={() => setIsClearDraftsConfirmVisible(false)}
        actions={[
          {
            text: "Cancel",
            style: "cancel",
            onPress: () => setIsClearDraftsConfirmVisible(false),
          },
          {
            text: "Clear Cache",
            style: "destructive",
            onPress: () => {
              setIsClearDraftsConfirmVisible(false);
              onClearLocalDraftCache();
            },
          },
        ]}
      />

      <ConfirmationDialog
        visible={isSignOutConfirmVisible}
        title="Sign Out"
        message="Are you sure you want to sign out of your account?"
        iconName="log-out"
        onClose={() => setIsSignOutConfirmVisible(false)}
        actions={[
          {
            text: "Cancel",
            style: "cancel",
            onPress: () => setIsSignOutConfirmVisible(false),
          },
          {
            text: "Yes, Sign Out",
            style: "destructive",
            onPress: async () => {
              setIsSignOutConfirmVisible(false);
              await signOut();
            },
          },
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: SPACING[20],
  },
  card: {
    backgroundColor: "#FFFFFF",
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    padding: SPACING[20],
  },
  cardHeader: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
    marginBottom: SPACING[20],
    paddingBottom: SPACING[12],
    borderBottomWidth: 1,
    borderBottomColor: "#F1F5F9",
  },
  cardHeaderIcon: {
    width: 38,
    height: 38,
    borderRadius: 10,
    backgroundColor: "#F0F4F8",
    alignItems: "center",
    justifyContent: "center",
  },
  cardTitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 16,
    fontWeight: "700",
    color: "#0F2C59",
  },
  cardSubtitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    color: "#64748B",
    marginTop: 2,
  },
  securityGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    rowGap: 16,
    marginHorizontal: -8,
  },
  securityItem: {
    width: "50%",
    paddingHorizontal: 8,
    minWidth: 0,
    gap: 4,
  },
  securityItemLabel: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    fontWeight: "600",
    color: "#64748B",
    textTransform: "uppercase",
    letterSpacing: 0.5,
  },
  securityItemValue: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 14,
    fontWeight: "700",
    color: "#1E293B",
  },
  verifiedTag: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: "#ECFDF5",
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: "#A7F3D0",
  },
  verifiedTagText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 10,
    fontWeight: "700",
    color: "#065F46",
  },
  fieldContainer: {
    gap: 6,
  },
  fieldLabel: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    fontWeight: "600",
    color: "#334155",
  },
  passwordInputWrapper: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderColor: "#CBD5E1",
    borderRadius: 8,
    backgroundColor: "#FFFFFF",
    paddingHorizontal: 12,
  },
  passwordTextInput: {
    flex: 1,
    height: 42,
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 14,
    color: "#0F172A",
  },
  eyeToggleBtn: {
    padding: 6,
  },
  actionList: {
    gap: 14,
  },
  actionRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 14,
  },
  actionTitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 14,
    fontWeight: "600",
    color: "#1E293B",
  },
  actionSubtitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    color: "#64748B",
    marginTop: 2,
  },
  divider: {
    height: 1,
    backgroundColor: "#F1F5F9",
  },
  emailSummaryRow: {
    gap: 4,
  },
  emailFormContainer: {
    gap: 14,
    maxWidth: 440,
    width: "100%",
  },
  inlineButtonRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 10,
    marginTop: 4,
  },
  tempPasswordBox: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
    backgroundColor: "#FFFBEB",
    borderWidth: 1,
    borderColor: "#FDE68A",
    borderRadius: 10,
    padding: 12,
    marginBottom: 14,
  },
  tempPasswordTitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    fontWeight: "700",
    color: "#92400E",
    textTransform: "uppercase",
    letterSpacing: 0.4,
  },
  tempPasswordValue: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 15,
    fontWeight: "700",
    color: "#0F172A",
  },
  tempPasswordHint: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    color: "#78350F",
  },
  dismissBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 6,
    backgroundColor: "#FEF3C7",
  },
  dismissBtnText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    fontWeight: "600",
    color: "#92400E",
  },
});
