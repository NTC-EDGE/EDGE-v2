import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import {
  ActivityIndicator,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { Icon as Lucide } from "@edge/ui";
import { HumanChallengeDto, humanVerificationService } from "@edge/api";
import { COLORS, RADIUS, SPACING, TYPOGRAPHY } from "../../shared/theme/tokens";

export interface HumanVerificationBoxHandle {
  /** Ensures the current challenge is verified (verifying the typed answer if not yet verified). */
  ensureVerified: () => Promise<boolean>;
  /** Resets verification state and fetches a fresh server-signed challenge. */
  resetChallenge: () => Promise<void>;
}

interface HumanVerificationBoxProps {
  disabled?: boolean;
  showClerkCaptcha?: boolean;
  onVerificationChange?: (verified: boolean) => void;
}

export const HumanVerificationBox = forwardRef<
  HumanVerificationBoxHandle,
  HumanVerificationBoxProps
>(function HumanVerificationBox(
  { disabled = false, showClerkCaptcha = true, onVerificationChange },
  ref
) {
  const [challenge, setChallenge] = useState<HumanChallengeDto | null>(null);
  const [answer, setAnswer] = useState("");
  const [honeypot, setHoneypot] = useState("");
  const [loadingChallenge, setLoadingChallenge] = useState(true);
  const [verifying, setVerifying] = useState(false);
  const [verified, setVerified] = useState(false);
  const [verifiedUntilMs, setVerifiedUntilMs] = useState<number | null>(null);
  const [errorMessage, setErrorMessage] = useState("");
  const [isFocused, setIsFocused] = useState(false);

  const isMountedRef = useRef(true);
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const notifyVerified = useCallback(
    (nextVerified: boolean) => {
      setVerified(nextVerified);
      if (onVerificationChange !== undefined) {
        onVerificationChange(nextVerified);
      }
    },
    [onVerificationChange]
  );

  const loadChallenge = useCallback(async () => {
    setLoadingChallenge(true);
    setErrorMessage("");
    setAnswer("");
    setVerifiedUntilMs(null);
    notifyVerified(false);

    const [data, err] = await humanVerificationService.issueChallenge();
    if (!isMountedRef.current) {
      return;
    }

    if (err !== null || data === null) {
      setChallenge(null);
      setErrorMessage(err ?? "Unable to load human verification. Tap refresh to retry.");
    } else {
      setChallenge(data);
    }
    setLoadingChallenge(false);
  }, [notifyVerified]);

  useEffect(() => {
    void loadChallenge();
  }, [loadChallenge]);

  const verifyCurrentAnswer = useCallback(async (): Promise<boolean> => {
    if (verified && verifiedUntilMs !== null && Date.now() < verifiedUntilMs) {
      return true;
    }

    if (challenge === null) {
      setErrorMessage("Please refresh to load a verification check.");
      return false;
    }

    const trimmedAnswer = answer.trim();
    if (trimmedAnswer.length === 0) {
      setErrorMessage("Please enter the answer to confirm you are human.");
      return false;
    }

    setVerifying(true);
    setErrorMessage("");

    const [result, err] = await humanVerificationService.verifyChallenge({
      challengeToken: challenge.challengeToken,
      answer: trimmedAnswer,
      honeypot,
    });

    if (!isMountedRef.current) {
      return false;
    }

    setVerifying(false);

    if (err !== null || result === null || !result.succeeded) {
      const failureMsg = err ?? "Human verification failed. Please try again.";
      setErrorMessage(failureMsg);
      notifyVerified(false);
      setVerifiedUntilMs(null);

      // Automatically issue a fresh challenge if the previous one expired or was already redeemed
      if (
        failureMsg.toLowerCase().includes("expired") ||
        failureMsg.toLowerCase().includes("already used") ||
        failureMsg.toLowerCase().includes("invalid")
      ) {
        void loadChallenge();
      }
      return false;
    }

    const expiryMs =
      result.verifiedUntilUtc !== null
        ? Date.parse(result.verifiedUntilUtc)
        : Date.now() + 9 * 60 * 1000;
    setVerifiedUntilMs(Number.isNaN(expiryMs) ? Date.now() + 9 * 60 * 1000 : expiryMs);
    notifyVerified(true);
    return true;
  }, [answer, challenge, honeypot, loadChallenge, notifyVerified, verified, verifiedUntilMs]);

  useImperativeHandle(
    ref,
    () => ({
      ensureVerified: verifyCurrentAnswer,
      resetChallenge: loadChallenge,
    }),
    [verifyCurrentAnswer, loadChallenge]
  );

  const handleAnswerChange = (text: string) => {
    const cleaned = text.replace(/[^0-9-]/g, "");
    setAnswer(cleaned);
    if (errorMessage.length > 0) {
      setErrorMessage("");
    }
    if (verified) {
      notifyVerified(false);
      setVerifiedUntilMs(null);
    }
  };

  return (
    <View style={styles.container}>
      {/* Hidden honeypot input (bots auto-fill this; humans never see it) */}
      <View
        style={styles.honeypotWrapper}
        pointerEvents="none"
        accessible={false}
        importantForAccessibility="no-hide-descendants"
      >
        <TextInput
          value={honeypot}
          onChangeText={setHoneypot}
          autoCapitalize="none"
          autoCorrect={false}
          tabIndex={-1}
          accessibilityElementsHidden={true}
        />
      </View>

      <View
        style={[
          styles.card,
          verified ? styles.cardVerified : null,
          errorMessage.length > 0 ? styles.cardError : null,
        ]}
      >
        <View style={styles.headerRow}>
          <View style={styles.titleRow}>
            <Lucide
              name={verified ? "check-circle" : "shield"}
              size={15}
              color={verified ? "#059669" : COLORS.brand[800]}
            />
            <Text style={styles.title}>Human Verification</Text>
          </View>

          <View style={styles.headerActions}>
            {verified ? (
              <View style={styles.verifiedPill}>
                <Text style={styles.verifiedPillText}>Verified</Text>
              </View>
            ) : null}

            <TouchableOpacity
              onPress={() => void loadChallenge()}
              disabled={disabled || loadingChallenge || verifying}
              style={styles.refreshButton}
              accessibilityRole="button"
              accessibilityLabel="Refresh human verification challenge"
            >
              <Lucide
                name="refresh-cw"
                size={14}
                color={
                  disabled || loadingChallenge || verifying
                    ? COLORS.neutral[400]
                    : COLORS.neutral[600]
                }
              />
            </TouchableOpacity>
          </View>
        </View>

        {verified ? (
          <Text style={styles.verifiedNote}>
            Human check complete. You can proceed with registration.
          </Text>
        ) : loadingChallenge ? (
          <View style={styles.loadingRow}>
            <ActivityIndicator size="small" color={COLORS.brand[800]} />
            <Text style={styles.loadingText}>Loading check...</Text>
          </View>
        ) : challenge !== null ? (
          <View style={styles.challengeRow}>
            <View style={styles.promptPill}>
              <Text style={styles.promptText}>{challenge.prompt}</Text>
            </View>

            <View
              style={[
                styles.answerInputBox,
                isFocused ? styles.answerInputBoxFocused : null,
                errorMessage.length > 0 ? styles.answerInputBoxError : null,
              ]}
            >
              <TextInput
                value={answer}
                onChangeText={handleAnswerChange}
                placeholder="Answer"
                placeholderTextColor={
                  Platform.OS === "web"
                    ? COLORS.neutral[400]
                    : "rgba(100, 116, 139, 0.50)"
                }
                keyboardType="numeric"
                returnKeyType="done"
                editable={!disabled && !verifying}
                onFocus={() => setIsFocused(true)}
                onBlur={() => setIsFocused(false)}
                onSubmitEditing={() => void verifyCurrentAnswer()}
                style={styles.answerInput}
                maxLength={8}
              />
            </View>

            <TouchableOpacity
              onPress={() => void verifyCurrentAnswer()}
              disabled={disabled || verifying || answer.trim().length === 0}
              style={[
                styles.verifyButton,
                disabled || verifying || answer.trim().length === 0
                  ? styles.verifyButtonDisabled
                  : null,
              ]}
              accessibilityRole="button"
              accessibilityLabel="Verify human check answer"
            >
              {verifying ? (
                <ActivityIndicator size="small" color={COLORS.neutral.white} />
              ) : (
                <Text style={styles.verifyButtonText}>Verify</Text>
              )}
            </TouchableOpacity>
          </View>
        ) : (
          <TouchableOpacity
            onPress={() => void loadChallenge()}
            disabled={disabled || loadingChallenge}
            style={styles.retryRow}
          >
            <Lucide name="refresh-cw" size={14} color={COLORS.brand[800]} />
            <Text style={styles.retryText}>Tap to load human check</Text>
          </TouchableOpacity>
        )}

        {errorMessage.length > 0 ? (
          <Text style={styles.errorText}>{errorMessage}</Text>
        ) : null}
      </View>

      {/* Mount point for Clerk Smart CAPTCHA (Cloudflare Turnstile) on Web when enabled in Clerk Dashboard */}
      {showClerkCaptcha && Platform.OS === "web" ? (
        <View nativeID="clerk-captcha" style={styles.clerkCaptchaMount} />
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  container: {
    width: "100%",
    marginBottom: SPACING[16],
  },
  honeypotWrapper: {
    position: "absolute",
    left: -9999,
    top: -9999,
    width: 1,
    height: 1,
    opacity: 0,
    overflow: "hidden",
  },
  card: {
    backgroundColor: "#F8FAFC",
    borderColor: COLORS.neutral[200],
    borderWidth: 1,
    borderRadius: RADIUS.button,
    padding: 12,
    gap: 10,
  },
  cardVerified: {
    backgroundColor: "#ECFDF5",
    borderColor: "#A7F3D0",
  },
  cardError: {
    borderColor: COLORS.semantic.errorBorder,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  titleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  title: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    fontWeight: "600",
    color: COLORS.neutral[800],
  },
  headerActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  verifiedPill: {
    backgroundColor: "#D1FAE5",
    borderRadius: RADIUS.circle,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  verifiedPillText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    fontWeight: "700",
    color: "#047857",
  },
  refreshButton: {
    padding: 4,
    borderRadius: RADIUS.input,
  },
  loadingRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 6,
  },
  loadingText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    color: COLORS.neutral[500],
  },
  challengeRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 8,
  },
  promptPill: {
    backgroundColor: "#EEF2FF",
    borderColor: "#C7D2FE",
    borderWidth: 1,
    borderRadius: RADIUS.input,
    paddingHorizontal: 12,
    paddingVertical: 9,
    minWidth: 92,
    alignItems: "center",
    justifyContent: "center",
  },
  promptText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 14,
    fontWeight: "700",
    color: COLORS.brand[800],
    letterSpacing: 0.4,
  },
  answerInputBox: {
    flex: 1,
    minWidth: 96,
    height: 40,
    backgroundColor: COLORS.neutral.white,
    borderColor: COLORS.neutral[300],
    borderWidth: 1,
    borderRadius: RADIUS.input,
    paddingHorizontal: 10,
    justifyContent: "center",
  },
  answerInputBoxFocused: {
    borderColor: COLORS.brand[800],
  },
  answerInputBoxError: {
    borderColor: COLORS.semantic.error,
  },
  answerInput: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 14,
    color: COLORS.neutral[900],
    paddingVertical: 0,
    paddingHorizontal: 0,
    borderWidth: 0,
    ...(Platform.OS === "web" ? { outlineWidth: 0 } : {}),
  },
  verifyButton: {
    backgroundColor: COLORS.brand[800],
    borderRadius: RADIUS.input,
    height: 40,
    paddingHorizontal: 14,
    alignItems: "center",
    justifyContent: "center",
    minWidth: 72,
  },
  verifyButtonDisabled: {
    backgroundColor: COLORS.neutral[300],
  },
  verifyButtonText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    fontWeight: "600",
    color: COLORS.neutral.white,
  },
  verifiedNote: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    color: "#047857",
  },
  retryRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingVertical: 6,
  },
  retryText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    fontWeight: "600",
    color: COLORS.brand[800],
  },
  errorText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    color: COLORS.semantic.error,
  },
  clerkCaptchaMount: {
    marginTop: 8,
    alignItems: "center",
  },
});
