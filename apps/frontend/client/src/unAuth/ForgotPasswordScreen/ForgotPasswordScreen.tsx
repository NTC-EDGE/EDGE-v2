import { styles } from "./ForgotPasswordScreen.styles";
import React, { useState, useRef, useEffect, useCallback } from "react";
import {
  View,
  Text,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  Animated,
  useWindowDimensions,
} from "react-native";
import { Icon as Lucide } from "@edge/ui";
import { COLORS, SHADOWS } from "../../shared/theme/tokens";
import { Input } from "../../shared/components/Input";
import { Button } from "../../shared/components/Button";
import { Logo } from "../../shared/components/Logo";
import {
  HumanVerificationBox,
  HumanVerificationBoxHandle,
} from "../SignUpScreen/HumanVerificationBox";
import { useAppNavigation } from "../../navigation";
import { parseAuthError } from "@edge/api";
import { useSignIn } from "@clerk/expo/legacy";

interface ResetFirstFactor {
  strategy?: string;
  emailAddressId?: string;
  email_address_id?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function extractResetFactors(raw: unknown): ResetFirstFactor[] {
  if (!Array.isArray(raw)) return [];
  const list: ResetFirstFactor[] = [];
  for (const item of raw) {
    if (isRecord(item)) {
      list.push({
        strategy: typeof item.strategy === "string" ? item.strategy : undefined,
        emailAddressId:
          typeof item.emailAddressId === "string" ? item.emailAddressId : undefined,
        email_address_id:
          typeof item.email_address_id === "string" ? item.email_address_id : undefined,
      });
    }
  }
  return list;
}

export function ForgotPasswordScreen() {
  const navigation = useAppNavigation();
  const { width } = useWindowDimensions();
  const isMobile = width < 640;
  const isTablet = width >= 640 && width < 1024;

  const { signIn, setActive, isLoaded } = useSignIn();
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  const [emailError, setEmailError] = useState("");
  const [codeError, setCodeError] = useState("");
  const [newPasswordError, setNewPasswordError] = useState("");
  const [confirmPasswordError, setConfirmPasswordError] = useState("");
  const [generalError, setGeneralError] = useState("");
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState(false);
  const [isHumanVerified, setIsHumanVerified] = useState(false);
  const humanCheckRef = useRef<HumanVerificationBoxHandle | null>(null);

  const handleHumanVerificationChange = useCallback((verified: boolean) => {
    setIsHumanVerified(verified);
    if (verified) {
      setGeneralError((prev) =>
        prev.toLowerCase().includes("human verification") ? "" : prev
      );
    }
  }, []);

  // Verification and new password states
  const [pendingVerification, setPendingVerification] = useState(false);

  // Animations
  const cardFade = useRef(new Animated.Value(0)).current;
  const cardSlide = useRef(new Animated.Value(24)).current;
  const glowAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.parallel([
      Animated.timing(cardFade, {
        toValue: 1,
        duration: 550,
        useNativeDriver: true,
      }),
      Animated.timing(cardSlide, {
        toValue: 0,
        duration: 550,
        useNativeDriver: true,
      }),
      Animated.loop(
        Animated.sequence([
          Animated.timing(glowAnim, {
            toValue: 1,
            duration: 4000,
            useNativeDriver: true,
          }),
          Animated.timing(glowAnim, {
            toValue: 0,
            duration: 4000,
            useNativeDriver: true,
          }),
        ]),
      ),
    ]).start();
  }, [cardFade, cardSlide, glowAnim]);

  const validate = () => {
    if (email.trim().length === 0) {
      setEmailError("Email address is required");
      return false;
    }
    if (!email.includes("@")) {
      setEmailError('Please enter a valid email containing "@"');
      return false;
    }
    setEmailError("");
    return true;
  };

  const handlePasswordReset = async () => {
    if (!validate()) return;

    const humanPassed =
      isHumanVerified ||
      (humanCheckRef.current !== null && (await humanCheckRef.current.ensureVerified()));
    if (!humanPassed) {
      setGeneralError("Please complete the human verification check to request a reset code.");
      return;
    }

    setLoading(true);
    setGeneralError("");

    if (!signIn || !isLoaded) {
      setGeneralError(
        "Authentication service is not loaded yet. Please try again.",
      );
      setLoading(false);
      return;
    }

    try {
      const si = await signIn.create({
        identifier: email.trim(),
      });

      const firstFactors = extractResetFactors(
        si.supportedFirstFactors ?? signIn.supportedFirstFactors,
      );

      const resetFactor = firstFactors.find(
        (f) => f.strategy === "reset_password_email_code",
      );
      const emailFactor = firstFactors.find((f) => f.strategy === "email_code");
      const targetFactor = resetFactor || emailFactor;

      if (!targetFactor || typeof signIn.prepareFirstFactor !== "function") {
        setGeneralError(
          "Password reset via email OTP is not available for this account. Please verify your email or contact support.",
        );
        return;
      }

      const emailAddressId =
        targetFactor.emailAddressId || targetFactor.email_address_id || "";
      const strategy =
        targetFactor.strategy === "email_code"
          ? "email_code"
          : "reset_password_email_code";
      await signIn.prepareFirstFactor({
        strategy,
        emailAddressId,
      });

      setPendingVerification(true);
    } catch (err: unknown) {
      setGeneralError(
        parseAuthError(err, "Failed to send reset instructions. Please try again."),
      );
      if (humanCheckRef.current !== null) {
        void humanCheckRef.current.resetChallenge();
      }
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyCodeAndResetPassword = async () => {
    let isValid = true;
    setCodeError("");
    setNewPasswordError("");
    setConfirmPasswordError("");
    setGeneralError("");

    if (code.trim().length === 0) {
      setCodeError("Verification code is required.");
      isValid = false;
    }
    if (newPassword.length === 0) {
      setNewPasswordError("New password is required.");
      isValid = false;
    } else if (newPassword.length < 8) {
      setNewPasswordError("Password must be at least 8 characters.");
      isValid = false;
    }
    if (confirmPassword.length === 0) {
      setConfirmPasswordError("Please confirm your password.");
      isValid = false;
    } else if (newPassword !== confirmPassword) {
      setConfirmPasswordError("Passwords do not match.");
      isValid = false;
    }

    if (!isValid) return;

    setLoading(true);

    if (!signIn || !setActive) {
      setGeneralError(
        "Authentication service is not loaded yet. Please try again.",
      );
      setLoading(false);
      return;
    }

    try {
      const firstFactors = extractResetFactors(signIn.supportedFirstFactors);
      const hasResetStrategy = firstFactors.some(
        (f) => f.strategy === "reset_password_email_code",
      );

      let result;
      if (hasResetStrategy || firstFactors.length === 0) {
        result = await signIn.attemptFirstFactor({
          strategy: "reset_password_email_code",
          code: code.trim(),
          password: newPassword,
        });
      } else {
        result = await signIn.attemptFirstFactor({
          strategy: "email_code",
          code: code.trim(),
        });
      }

      if (result.status === "complete" || signIn.status === "complete") {
        await setActive({
          session: result.createdSessionId || signIn.createdSessionId,
        });
        setSuccess(true);
      } else if (result.status === "needs_new_password" && typeof signIn.resetPassword === "function") {
        const resetResult = await signIn.resetPassword({ password: newPassword });
        if (resetResult.status === "complete") {
          await setActive({
            session: resetResult.createdSessionId || signIn.createdSessionId,
          });
          setSuccess(true);
        } else {
          setGeneralError(
            "Password updated. Please return to sign in to complete device verification.",
          );
        }
      } else if (
        result.status === "needs_second_factor" ||
        result.status === "needs_client_trust"
      ) {
        setGeneralError(
          "Your password has been reset. Please return to Sign In to complete your 6-digit email verification.",
        );
      } else {
        console.error("[ForgotPasswordScreen] Incomplete reset status:", result.status);
        setGeneralError("Failed to complete password reset. Please try again.");
      }
    } catch (err: unknown) {
      setGeneralError(
        parseAuthError(
          err,
          "Failed to reset password. Please check the code and try again.",
        ),
      );
    } finally {
      setLoading(false);
    }
  };

  const glowScale = glowAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0.95, 1.05],
  });

  const webGlowStyle: Record<string, string | number> = {
    filter: "blur(100px)",
    opacity: 0.12,
  };
  const mobileGlowStyle = {
    opacity: 0.12,
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : "height"}
      style={styles.keyboardContainer}
    >
      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          isMobile ? styles.scrollContentMobile : null,
          isTablet ? styles.scrollContentTablet : null,
        ]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <Animated.View
          style={[
            styles.bgGlow,
            { transform: [{ scale: glowScale }] },
            Platform.OS === "web" ? webGlowStyle : mobileGlowStyle,
          ]}
          pointerEvents="none"
        />

        <View
          style={[
            styles.outerContainer,
            isTablet ? styles.outerContainerTablet : null,
          ]}
        >
          <View style={styles.topBarRow}>
            <Button
              title="Back to Sign In"
              variant="text"
              size="sm"
              onPress={() => navigation?.navigate("Login")}
              style={styles.backButton}
              textStyle={styles.backButtonText}
              icon={
                <Lucide name="arrow-left" size={14} color={COLORS.neutral[600]} />
              }
              disabled={loading || success}
            />

            <View style={styles.securityBadge}>
              <View style={styles.securityDot} />
              <Text style={styles.securityText}>Account Recovery</Text>
            </View>
          </View>

          <Animated.View
            style={[
              styles.card,
              SHADOWS.modal,
              { opacity: cardFade, transform: [{ translateY: cardSlide }] },
            ]}
          >
            {/* Top Window Accent Bar */}
            <View style={styles.cardHeaderBar}>
              <View style={styles.windowDotsRow}>
                <View style={[styles.windowDot, { backgroundColor: "#EF4444" }]} />
                <View style={[styles.windowDot, { backgroundColor: "#F59E0B" }]} />
                <View style={[styles.windowDot, { backgroundColor: "#10B981" }]} />
              </View>
              <View style={styles.cardHeaderBadge}>
                <Lucide name="key" size={11} color={COLORS.neutral[500]} />
                <Text style={styles.cardHeaderBadgeText}>
                  Password Reset
                </Text>
              </View>
            </View>

            <View
              style={[
                styles.cardBody,
                isMobile ? styles.cardBodyMobile : null,
                isTablet ? styles.cardBodyTablet : null,
              ]}
            >
              <View style={styles.logoWrapper}>
                <Logo height={isMobile ? 42 : 48} />
              </View>

              {/* 2-Step Progress Pills */}
              <View style={styles.stepIndicatorRow}>
                <View
                  style={[
                    styles.stepPill,
                    !pendingVerification ? styles.stepPillActive : null,
                  ]}
                >
                  <Lucide
                    name="mail"
                    size={12}
                    color={
                      !pendingVerification
                        ? COLORS.brand[800]
                        : COLORS.neutral[500]
                    }
                  />
                  <Text
                    style={[
                      styles.stepPillText,
                      !pendingVerification ? styles.stepPillTextActive : null,
                    ]}
                  >
                    1. Request Code
                  </Text>
                </View>

                <Lucide
                  name="chevron-right"
                  size={14}
                  color={COLORS.neutral[400]}
                />

                <View
                  style={[
                    styles.stepPill,
                    pendingVerification ? styles.stepPillActive : null,
                  ]}
                >
                  <Lucide
                    name="key"
                    size={12}
                    color={
                      pendingVerification
                        ? COLORS.brand[800]
                        : COLORS.neutral[500]
                    }
                  />
                  <Text
                    style={[
                      styles.stepPillText,
                      pendingVerification ? styles.stepPillTextActive : null,
                    ]}
                  >
                    2. Set Password
                  </Text>
                </View>
              </View>

              <Text style={[styles.title, isMobile ? styles.titleMobile : null]}>
                {pendingVerification ? "Set New Password" : "Forgot Password?"}
              </Text>
              <Text style={styles.subtitle}>
                {pendingVerification
                  ? `Enter the 6-digit code sent to ${email.trim()} and choose a new password.`
                  : "Enter your registered email address and we'll send a 6-digit verification code."}
              </Text>

              {generalError.length > 0 ? (
                <View style={styles.errorBanner}>
                  <Lucide
                    name="alert-circle"
                    size={18}
                    color={COLORS.semantic.error}
                  />
                  <Text style={styles.generalError}>{generalError}</Text>
                </View>
              ) : null}

              {success ? (
                <View style={styles.successWrapper}>
                  <View style={styles.successBox}>
                    <Lucide
                      name="check-circle"
                      size={28}
                      color={COLORS.semantic.success}
                      style={styles.successIcon}
                    />
                    <Text style={styles.successText}>
                      Password reset successfully! Redirecting to your portal...
                    </Text>
                  </View>
                </View>
              ) : pendingVerification ? (
                <View style={styles.form}>
                  <Input
                    label="6-Digit Verification Code"
                    placeholder="123456"
                    value={code}
                    onChangeText={setCode}
                    error={codeError}
                    keyboardType="numeric"
                    autoCapitalize="none"
                    iconName="lock"
                  />
                  <Input
                    label="New Password"
                    placeholder="Min. 8 characters"
                    value={newPassword}
                    onChangeText={setNewPassword}
                    error={newPasswordError}
                    isPassword={true}
                    autoCapitalize="none"
                    iconName="lock"
                  />
                  <Input
                    label="Confirm New Password"
                    placeholder="Re-type new password"
                    value={confirmPassword}
                    onChangeText={setConfirmPassword}
                    error={confirmPasswordError}
                    isPassword={true}
                    autoCapitalize="none"
                    iconName="lock"
                  />
                  <Button
                    title={
                      loading ? "Resetting Password..." : "Update Password & Sign In"
                    }
                    onPress={handleVerifyCodeAndResetPassword}
                    loading={loading}
                    style={styles.submitButton}
                    icon={
                      !loading ? (
                        <Lucide
                          name="check-circle"
                          size={16}
                          color={COLORS.neutral.white}
                        />
                      ) : undefined
                    }
                  />
                  <Button
                    title="Back to Email Entry"
                    variant="text"
                    size="sm"
                    onPress={() => setPendingVerification(false)}
                    style={styles.backToLoginBtn}
                    textStyle={styles.backToLoginText}
                  />
                </View>
              ) : (
                <View style={styles.form}>
                  <Input
                    label="Registered Email Address"
                    placeholder="e.g. applicant@domain.com"
                    value={email}
                    onChangeText={setEmail}
                    error={emailError}
                    keyboardType="email-address"
                    autoCapitalize="none"
                    iconName="mail"
                  />
                  <HumanVerificationBox
                    ref={humanCheckRef}
                    disabled={loading || success}
                    showClerkCaptcha={false}
                    onVerificationChange={handleHumanVerificationChange}
                  />
                  <Button
                    title={loading ? "Sending Code..." : "Send Verification Code"}
                    onPress={handlePasswordReset}
                    loading={loading}
                    style={styles.submitButton}
                    icon={
                      !loading ? (
                        <Lucide
                          name="send"
                          size={16}
                          color={COLORS.neutral.white}
                        />
                      ) : undefined
                    }
                  />
                  <Button
                    title="Return to Sign In"
                    variant="text"
                    size="sm"
                    onPress={() => navigation?.navigate("Login")}
                    style={styles.backToLoginBtn}
                    textStyle={styles.backToLoginText}
                  />
                </View>
              )}
            </View>
          </Animated.View>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

