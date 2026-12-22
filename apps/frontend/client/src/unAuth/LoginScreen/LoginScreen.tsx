import { styles } from "./LoginScreen.styles";
import React, { useState, useRef, useEffect, useCallback } from "react";
import {
  View,
  Text,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  Animated,
  TouchableOpacity,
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
import {
  buildSameTabSsoUrls,
  consumeOneTimeSsoError,
  isGoogleSsoEnabled,
  parseAuthError,
  startWebSameTabSso,
} from "@edge/api";
import { isClerkAPIResponseError, useSSO } from "@clerk/expo";
import { useSignIn } from "@clerk/expo/legacy";

interface FirstFactorItem {
  strategy?: string;
  emailAddressId?: string;
  email_address_id?: string;
  safeIdentifier?: string;
  safe_identifier?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function extractFirstFactors(raw: unknown): FirstFactorItem[] {
  if (!Array.isArray(raw)) return [];
  const list: FirstFactorItem[] = [];
  for (const item of raw) {
    if (isRecord(item)) {
      list.push({
        strategy: typeof item.strategy === "string" ? item.strategy : undefined,
        emailAddressId:
          typeof item.emailAddressId === "string" ? item.emailAddressId : undefined,
        email_address_id:
          typeof item.email_address_id === "string" ? item.email_address_id : undefined,
        safeIdentifier:
          typeof item.safeIdentifier === "string" ? item.safeIdentifier : undefined,
        safe_identifier:
          typeof item.safe_identifier === "string" ? item.safe_identifier : undefined,
      });
    }
  }
  return list;
}

function isClerkStrategyInvalidError(err: unknown): boolean {
  if (isClerkAPIResponseError(err)) {
    const firstErr = err.errors[0];
    if (
      firstErr?.code === "strategy_for_user_invalid" ||
      firstErr?.message?.toLowerCase().includes("strategy") ||
      firstErr?.longMessage?.toLowerCase().includes("strategy")
    ) {
      return true;
    }
  }
  if (isRecord(err)) {
    if (err.code === "strategy_for_user_invalid") return true;
    if (Array.isArray(err.errors)) {
      return err.errors.some(
        (e: unknown) => isRecord(e) && e.code === "strategy_for_user_invalid",
      );
    }
  }
  return false;
}

const ADAPTIVE_HUMAN_CHECK_THRESHOLD = 3;

export function LoginScreen() {
  const navigation = useAppNavigation();
  const { width } = useWindowDimensions();
  const isMobile = width < 640;
  const isTablet = width >= 640 && width < 1024;

  const { signIn, setActive, isLoaded } = useSignIn();
  const { startSSOFlow } = useSSO();
  const showGoogleSso = isGoogleSsoEnabled({
    clerkPublishableKey: process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY,
    enableGoogleSso: process.env.EXPO_PUBLIC_ENABLE_GOOGLE_SSO,
  });
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  // Email Code (OTP) verification state
  const [pendingEmailCode, setPendingEmailCode] = useState(false);
  const [emailCodePhase, setEmailCodePhase] = useState<"first" | "second">("first");
  const [emailCode, setEmailCode] = useState("");
  const [emailCodeInfo, setEmailCodeInfo] = useState("");

  // Validation errors
  const [emailError, setEmailError] = useState("");
  const [passwordError, setPasswordError] = useState("");
  const [codeError, setCodeError] = useState("");
  const [generalError, setGeneralError] = useState("");

  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [resendingCode, setResendingCode] = useState(false);
  const [success, setSuccess] = useState(false);
  const [failedAttempts, setFailedAttempts] = useState(0);
  const [isHumanVerified, setIsHumanVerified] = useState(false);
  const humanCheckRef = useRef<HumanVerificationBoxHandle | null>(null);
  const requiresHumanCheck = failedAttempts >= ADAPTIVE_HUMAN_CHECK_THRESHOLD;

  const handleHumanVerificationChange = useCallback((verified: boolean) => {
    setIsHumanVerified(verified);
    if (verified) {
      setGeneralError((prev) =>
        prev.toLowerCase().includes("human verification") ? "" : prev
      );
    }
  }, []);

  useEffect(() => {
    if (Platform.OS === "web") {
      const pendingSsoErr = consumeOneTimeSsoError("edge_client_sso_error");
      if (pendingSsoErr !== null) {
        setGeneralError(pendingSsoErr);
      }
    }
  }, []);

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
    let valid = true;

    if (!email.trim()) {
      setEmailError("Email address is required.");
      valid = false;
    } else if (!/\S+@\S+\.\S+/.test(email.trim())) {
      setEmailError("Please enter a valid email address.");
      valid = false;
    } else {
      setEmailError("");
    }

    if (!password) {
      setPasswordError("Password is required.");
      valid = false;
    } else {
      setPasswordError("");
    }

    return valid;
  };

  const handleStartEmailCodeFlow = async (targetEmail: string) => {
    if (!signIn || !isLoaded) return;
    if (requiresHumanCheck) {
      const humanPassed =
        isHumanVerified ||
        (humanCheckRef.current !== null && (await humanCheckRef.current.ensureVerified()));
      if (!humanPassed) {
        setGeneralError("Please complete the human verification check to continue.");
        return;
      }
    }
    setLoading(true);
    setGeneralError("");

    try {
      const si = await signIn.create({
        identifier: targetEmail.trim(),
      });

      const firstFactors = extractFirstFactors(
        si.supportedFirstFactors ?? signIn.supportedFirstFactors,
      );
      const emailCodeFactor = firstFactors.find((f) => f.strategy === "email_code");

      if (emailCodeFactor && typeof signIn.prepareFirstFactor === "function") {
        const emailAddressId =
          emailCodeFactor.emailAddressId || emailCodeFactor.email_address_id || "";
        await signIn.prepareFirstFactor({
          strategy: "email_code",
          emailAddressId,
        });

        setEmailCodePhase("first");
        setEmailCodeInfo(
          `A 6-digit verification code has been sent to ${emailCodeFactor.safeIdentifier || emailCodeFactor.safe_identifier || targetEmail}.`,
        );
        setPendingEmailCode(true);
      } else {
        const hasGoogle = firstFactors.some((f) => f.strategy === "oauth_google");
        if (hasGoogle && showGoogleSso) {
          setGeneralError(
            "This account is linked with Google Sign-In and does not have password login enabled. Please click 'Continue with Google' below.",
          );
        } else {
          setGeneralError("This account does not support email code verification.");
        }
      }
    } catch (err: unknown) {
      setGeneralError(
        parseAuthError(err, "Failed to send verification code. Please try again."),
      );
    } finally {
      setLoading(false);
    }
  };

  const handleSignIn = async () => {
    if (!validate()) return;

    if (requiresHumanCheck) {
      const humanPassed =
        isHumanVerified ||
        (humanCheckRef.current !== null && (await humanCheckRef.current.ensureVerified()));
      if (!humanPassed) {
        setGeneralError("Please complete the human verification check to sign in.");
        return;
      }
    }

    setLoading(true);
    setGeneralError("");

    if (!signIn || !setActive) {
      setGeneralError(
        "Authentication service is not loaded yet. Please try again.",
      );
      setLoading(false);
      return;
    }

    try {
      const signInAttempt = await signIn.create({
        identifier: email.trim(),
        password,
      });

      const currentStatus = signInAttempt.status ?? signIn.status;
      if (currentStatus === "complete") {
        setFailedAttempts(0);
        await setActive({ session: signInAttempt.createdSessionId ?? signIn.createdSessionId });
        setSuccess(true);
      } else if (
        currentStatus === "needs_second_factor" ||
        currentStatus === "needs_client_trust"
      ) {
        const secondFactors = extractFirstFactors(
          signInAttempt.supportedSecondFactors ?? signIn.supportedSecondFactors,
        );
        const emailCodeFactor = secondFactors.find((f) => f.strategy === "email_code");

        if (typeof signIn.prepareSecondFactor === "function") {
          const emailAddressId =
            emailCodeFactor?.emailAddressId || emailCodeFactor?.email_address_id || "";
          await signIn.prepareSecondFactor({
            strategy: "email_code",
            ...(emailAddressId.length > 0 ? { emailAddressId } : {}),
          });
          setEmailCodePhase("second");
          setEmailCode("");
          setEmailCodeInfo(
            `A 6-digit verification code has been sent to ${emailCodeFactor?.safeIdentifier || emailCodeFactor?.safe_identifier || email}.`,
          );
          setPendingEmailCode(true);
        } else {
          setGeneralError(
            "Additional verification is required, but email OTP is not enabled for this account.",
          );
        }
      } else if (currentStatus === "needs_first_factor") {
        const firstFactors = extractFirstFactors(
          signInAttempt.supportedFirstFactors ?? signIn.supportedFirstFactors,
        );
        const emailCodeFactor = firstFactors.find((f) => f.strategy === "email_code");

        if (emailCodeFactor && typeof signIn.prepareFirstFactor === "function") {
          const emailAddressId =
            emailCodeFactor.emailAddressId || emailCodeFactor.email_address_id || "";
          await signIn.prepareFirstFactor({
            strategy: "email_code",
            emailAddressId,
          });
          setEmailCodePhase("first");
          setEmailCode("");
          setEmailCodeInfo(
            `A 6-digit verification code has been sent to ${emailCodeFactor.safeIdentifier || emailCodeFactor.safe_identifier || email}.`,
          );
          setPendingEmailCode(true);
        } else {
          console.error("[LoginScreen] Incomplete first-factor sign-in status:", currentStatus);
          setGeneralError("Sign-in could not be completed. Please try again.");
        }
      } else {
        console.error("[LoginScreen] Incomplete sign-in status:", currentStatus);
        setGeneralError("Sign-in could not be completed. Please try again.");
      }
    } catch (err: unknown) {
      if (isClerkStrategyInvalidError(err)) {
        await handleStartEmailCodeFlow(email);
        return;
      }

      setFailedAttempts((prev) => prev + 1);
      if (requiresHumanCheck && humanCheckRef.current !== null) {
        void humanCheckRef.current.resetChallenge();
      }
      setGeneralError(parseAuthError(err, "Invalid email or password."));
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyEmailCode = async () => {
    if (!emailCode.trim()) {
      setCodeError("Verification code is required.");
      return;
    }

    setLoading(true);
    setCodeError("");
    setGeneralError("");

    if (!signIn || !setActive) {
      setGeneralError("Authentication service is not loaded yet. Please try again.");
      setLoading(false);
      return;
    }

    try {
      const result =
        emailCodePhase === "second"
          ? await signIn.attemptSecondFactor({
              strategy: "email_code",
              code: emailCode.trim(),
            })
          : await signIn.attemptFirstFactor({
              strategy: "email_code",
              code: emailCode.trim(),
            });

      const nextStatus = result.status ?? signIn.status;
      if (nextStatus === "complete") {
        await setActive({ session: result.createdSessionId || signIn.createdSessionId });
        setSuccess(true);
      } else if (
        nextStatus === "needs_second_factor" ||
        nextStatus === "needs_client_trust"
      ) {
        const secondFactors = extractFirstFactors(
          result.supportedSecondFactors ?? signIn.supportedSecondFactors,
        );
        const emailCodeFactor = secondFactors.find((f) => f.strategy === "email_code");
        if (emailCodeFactor && typeof signIn.prepareSecondFactor === "function") {
          const emailAddressId =
            emailCodeFactor.emailAddressId || emailCodeFactor.email_address_id || "";
          await signIn.prepareSecondFactor({
            strategy: "email_code",
            ...(emailAddressId.length > 0 ? { emailAddressId } : {}),
          });
          setEmailCodePhase("second");
          setEmailCode("");
          setEmailCodeInfo(
            `A second 6-digit verification code has been sent to ${emailCodeFactor.safeIdentifier || emailCodeFactor.safe_identifier || email}.`,
          );
        } else {
          console.error("[LoginScreen] Unhandled second-factor status after OTP:", nextStatus);
          setGeneralError("Additional verification is required. Please try signing in again.");
        }
      } else {
        console.error("[LoginScreen] Incomplete sign-in status after OTP:", nextStatus);
        setGeneralError("Verification could not be completed. Please try again.");
      }
    } catch (err: unknown) {
      setCodeError(
        parseAuthError(err, "Invalid verification code. Please check and try again."),
      );
    } finally {
      setLoading(false);
    }
  };

  const handleResendEmailCode = async () => {
    if (!email.trim() || resendingCode) return;
    setResendingCode(true);
    setCodeError("");
    setGeneralError("");

    try {
      if (emailCodePhase === "second") {
        const secondFactors = extractFirstFactors(signIn?.supportedSecondFactors);
        const emailCodeFactor = secondFactors.find((f) => f.strategy === "email_code");
        if (emailCodeFactor && typeof signIn?.prepareSecondFactor === "function") {
          const emailAddressId =
            emailCodeFactor.emailAddressId || emailCodeFactor.email_address_id || "";
          await signIn.prepareSecondFactor({
            strategy: "email_code",
            ...(emailAddressId.length > 0 ? { emailAddressId } : {}),
          });
          setEmailCodeInfo(
            `New verification code sent to ${emailCodeFactor.safeIdentifier || emailCodeFactor.safe_identifier || email}.`,
          );
        } else {
          setCodeError("Email OTP verification is not available for this sign-in session. Please go back and sign in again.");
        }
      } else {
        const firstFactors = extractFirstFactors(signIn?.supportedFirstFactors);
        const emailCodeFactor = firstFactors.find((f) => f.strategy === "email_code");

        if (emailCodeFactor && typeof signIn?.prepareFirstFactor === "function") {
          const emailAddressId =
            emailCodeFactor.emailAddressId || emailCodeFactor.email_address_id || "";
          await signIn.prepareFirstFactor({
            strategy: "email_code",
            emailAddressId,
          });
          setEmailCodeInfo(
            `New verification code sent to ${emailCodeFactor.safeIdentifier || emailCodeFactor.safe_identifier || email}.`,
          );
        } else if (signIn && typeof signIn.create === "function") {
          const si = await signIn.create({ identifier: email.trim() });
          const refreshedFactors = extractFirstFactors(
            si.supportedFirstFactors ?? signIn.supportedFirstFactors,
          );
          const refreshedEmailFactor = refreshedFactors.find(
            (f) => f.strategy === "email_code",
          );
          if (refreshedEmailFactor && typeof signIn.prepareFirstFactor === "function") {
            const emailAddressId =
              refreshedEmailFactor.emailAddressId ||
              refreshedEmailFactor.email_address_id ||
              "";
            await signIn.prepareFirstFactor({
              strategy: "email_code",
              emailAddressId,
            });
            setEmailCodeInfo(`New verification code sent to ${email.trim()}.`);
          } else {
            setCodeError("This account does not support email code verification.");
          }
        }
      }
    } catch (err: unknown) {
      setCodeError(parseAuthError(err, "Failed to resend code. Please try again."));
    } finally {
      setResendingCode(false);
    }
  };

  const handleGoogleSignIn = async () => {
    if (!showGoogleSso || loading || googleLoading) return;
    setGoogleLoading(true);
    setGeneralError("");
    try {
      // On Web, always perform a same-tab OAuth redirect so the browser stays in
      // the active tab and NEVER spawns a secondary popup window.
      if (Platform.OS === "web" && typeof window !== "undefined") {
        const urls = buildSameTabSsoUrls(window.location.origin, "/login", "/services");
        const started = await startWebSameTabSso(signIn, {
          strategy: "oauth_google",
          redirectCallbackUrl: urls.redirectCallbackUrl,
          redirectUrl: urls.redirectUrl,
        });
        if (!started) {
          setGeneralError("Authentication service is still loading. Please try again.");
        }
        return;
      }

      // On Native (iOS / Android), use Expo's native SSO flow
      const res = await startSSOFlow({ strategy: "oauth_google" });
      if (
        res !== null &&
        res !== undefined &&
        res.createdSessionId &&
        typeof res.setActive === "function"
      ) {
        await res.setActive({ session: res.createdSessionId });
        setSuccess(true);
      } else {
        setGeneralError(
          "The selected Google account is not yet registered. Please make sure to sign in with a registered account.",
        );
      }
    } catch (err: unknown) {
      setGeneralError(parseAuthError(err, "Google sign-in failed. Please try again."));
    } finally {
      setGoogleLoading(false);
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
        <Animated.View
          style={[
            styles.bgGlowSecondary,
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
              title="Back to Landing"
              variant="text"
              size="sm"
              onPress={() => navigation?.navigate("Landing")}
              style={styles.backButton}
              textStyle={styles.backButtonText}
              icon={
                <Lucide name="arrow-left" size={14} color={COLORS.neutral[600]} />
              }
              disabled={loading || googleLoading || success}
            />

            <View style={styles.securityBadge}>
              <View style={styles.securityDot} />
              <Text style={styles.securityText}>NTC Node: Online</Text>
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
                <Lucide name="lock" size={11} color={COLORS.neutral[500]} />
                <Text style={styles.cardHeaderBadgeText}>
                  NTC-EDGE Client Portal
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

              {/* Mode Switcher Tabs (Sign In / Create Account) */}
              {!pendingEmailCode ? (
                <View style={styles.modeTabsContainer}>
                  <TouchableOpacity
                    style={[styles.modeTab, styles.modeTabActive]}
                    activeOpacity={0.9}
                  >
                    <Lucide name="log-in" size={14} color={COLORS.brand[800]} />
                    <Text style={[styles.modeTabText, styles.modeTabTextActive]}>
                      Sign In
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.modeTab}
                    activeOpacity={0.75}
                    onPress={() => navigation?.navigate("SignUp")}
                    disabled={loading || googleLoading || success}
                  >
                    <Lucide name="user-plus" size={14} color={COLORS.neutral[500]} />
                    <Text style={styles.modeTabText}>Create Account</Text>
                  </TouchableOpacity>
                </View>
              ) : null}

              <Text style={[styles.title, isMobile ? styles.titleMobile : null]}>
                {pendingEmailCode ? "Verify Email Code" : "Welcome Back"}
              </Text>
              <Text style={styles.subtitle}>
                {pendingEmailCode
                  ? "Enter the 6-digit verification code to complete sign-in"
                  : "Sign in to manage your NTC applications, SOA, and permits"}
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
                <View style={styles.successBox}>
                  <Lucide
                    name="check-circle"
                    size={28}
                    color={COLORS.semantic.success}
                    style={styles.successIcon}
                  />
                  <Text style={styles.successText}>
                    Successfully authenticated! Redirecting to your portal...
                  </Text>
                </View>
              ) : pendingEmailCode ? (
                /* Email OTP Verification View */
                <View style={styles.form}>
                  <View style={styles.otpTargetCard}>
                    <Lucide name="mail" size={18} color={COLORS.brand[800]} />
                    <Text style={styles.otpTargetText}>
                      {emailCodeInfo ||
                        `A 6-digit verification code was sent to ${email.trim()}.`}
                    </Text>
                  </View>

                  <Input
                    label="6-Digit Verification Code"
                    placeholder="123456"
                    value={emailCode}
                    onChangeText={setEmailCode}
                    error={codeError}
                    keyboardType="numeric"
                    autoCapitalize="none"
                    iconName="lock"
                  />

                  <Button
                    title={loading ? "Verifying Code..." : "Verify & Sign In"}
                    onPress={handleVerifyEmailCode}
                    loading={loading}
                    disabled={loading}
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

                  <View style={styles.otpActionsRow}>
                    <Button
                      title={resendingCode ? "Resending..." : "Resend Code"}
                      variant="text"
                      size="sm"
                      onPress={handleResendEmailCode}
                      disabled={resendingCode || loading}
                      textStyle={{ color: COLORS.brand[800], fontSize: 13 }}
                    />

                    <Button
                      title="Back to Password"
                      variant="text"
                      size="sm"
                      onPress={() => {
                        setPendingEmailCode(false);
                        setCodeError("");
                        setGeneralError("");
                      }}
                      textStyle={{ color: COLORS.neutral[600], fontSize: 13 }}
                    />
                  </View>
                </View>
              ) : (
                /* Standard Email + Password View */
                <View style={styles.form}>
                  <Input
                    label="Email Address"
                    placeholder="e.g. applicant@domain.com"
                    value={email}
                    onChangeText={setEmail}
                    error={emailError}
                    keyboardType="email-address"
                    autoCapitalize="none"
                    iconName="mail"
                  />

                  <Input
                    label="Password"
                    placeholder="••••••••"
                    value={password}
                    onChangeText={setPassword}
                    error={passwordError}
                    isPassword={true}
                    autoCapitalize="none"
                    iconName="lock"
                  />

                  <View style={styles.helperActionsRow}>
                    <Button
                      title="Sign in with Email Code"
                      variant="text"
                      size="sm"
                      disabled={loading || googleLoading}
                      onPress={() => {
                        if (!email.trim()) {
                          setEmailError("Please enter your email address first.");
                          return;
                        }
                        return handleStartEmailCodeFlow(email);
                      }}
                      textStyle={{ fontSize: 12, color: COLORS.brand[700] }}
                    />

                    <Button
                      title="Forgot Password?"
                      variant="text"
                      size="sm"
                      onPress={() => navigation?.navigate("ForgotPassword")}
                      style={styles.forgotButton}
                      textStyle={styles.forgotText}
                    />
                  </View>

                  {requiresHumanCheck ? (
                    <HumanVerificationBox
                      ref={humanCheckRef}
                      disabled={loading || googleLoading || success}
                      showClerkCaptcha={false}
                      onVerificationChange={handleHumanVerificationChange}
                    />
                  ) : null}

                  <Button
                    title={loading ? "Verifying Credentials..." : "Sign In to Portal"}
                    onPress={handleSignIn}
                    loading={loading}
                    disabled={loading || googleLoading}
                    style={styles.submitButton}
                    icon={
                      !loading ? (
                        <Lucide
                          name="log-in"
                          size={16}
                          color={COLORS.neutral.white}
                        />
                      ) : undefined
                    }
                  />

                  {showGoogleSso ? (
                    <>
                      <View style={styles.dividerContainer}>
                        <View style={styles.dividerLine} />
                        <Text style={styles.dividerText}>or continue with</Text>
                        <View style={styles.dividerLine} />
                      </View>

                      <Button
                        title={
                          googleLoading
                            ? "Connecting to Google..."
                            : "Continue with Google"
                        }
                        variant="outline"
                        onPress={handleGoogleSignIn}
                        loading={googleLoading}
                        disabled={loading || googleLoading || success}
                        style={styles.guestButton}
                        icon={
                          !googleLoading ? (
                            <Lucide
                              name="chrome"
                              size={16}
                              color={COLORS.neutral[700]}
                            />
                          ) : undefined
                        }
                      />
                    </>
                  ) : null}

                  <View style={styles.footerContainer}>
                    <Text style={styles.footerText}>New to NTC-EDGE? </Text>
                    <Button
                      title="Create an account"
                      variant="text"
                      size="sm"
                      onPress={() => navigation?.navigate("SignUp")}
                      textStyle={styles.footerLink}
                    />
                  </View>

                  <View style={styles.trustBanner}>
                    <Lucide name="shield" size={14} color={COLORS.brand[800]} />
                    <Text style={styles.trustBannerText}>
                      Protected by NTC Data Governance & RA 10173 Data Privacy compliance.
                    </Text>
                  </View>
                </View>
              )}
            </View>
          </Animated.View>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

