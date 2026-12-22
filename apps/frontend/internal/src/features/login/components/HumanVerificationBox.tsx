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
import { COLORS, Icon as Lucide, TYPOGRAPHY, useTheme } from "@edge/ui";
import { HumanChallengeDto, humanVerificationService } from "@edge/api";

export interface HumanVerificationBoxHandle {
  ensureVerified: () => Promise<boolean>;
  resetChallenge: () => Promise<void>;
}

interface HumanVerificationBoxProps {
  disabled?: boolean;
  onVerificationChange?: (verified: boolean) => void;
}

const ROTATE_ERROR_CODES = new Set([
  "CHALLENGE_ATTEMPTS_EXCEEDED",
  "CHALLENGE_EXPIRED",
  "CHALLENGE_ALREADY_USED",
  "INVALID_CHALLENGE",
  "CHALLENGE_CONTEXT_MISMATCH",
  "BOT_DETECTED",
]);

export const HumanVerificationBox = forwardRef<
  HumanVerificationBoxHandle,
  HumanVerificationBoxProps
>(function HumanVerificationBox({ disabled = false, onVerificationChange }, ref) {
  const { colors, isDark } = useTheme();
  const [challenge, setChallenge] = useState<HumanChallengeDto | null>(null);
  const [answer, setAnswer] = useState("");
  const [honeypot, setHoneypot] = useState("");
  const [loadingChallenge, setLoadingChallenge] = useState(true);
  const [verifying, setVerifying] = useState(false);
  const [verified, setVerified] = useState(false);
  const [verificationId, setVerificationId] = useState<string | null>(null);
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

  const loadChallenge = useCallback(
    async (preserveMessage?: string) => {
      setLoadingChallenge(true);
      setErrorMessage(preserveMessage ?? "");
      setAnswer("");
      setVerificationId(null);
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
    },
    [notifyVerified]
  );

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
      const failureMsg =
        result?.message ?? err ?? "Human verification failed. Please try again.";
      const errorCode = result?.errorCode ?? null;
      notifyVerified(false);
      setVerificationId(null);
      setVerifiedUntilMs(null);

      if (errorCode !== null && ROTATE_ERROR_CODES.has(errorCode)) {
        await loadChallenge(failureMsg);
      } else {
        setErrorMessage(failureMsg);
      }
      return false;
    }

    const expiryMs =
      result.verifiedUntilUtc !== null
        ? Date.parse(result.verifiedUntilUtc)
        : Date.now() + 9 * 60 * 1000;
    setVerificationId(result.verificationId);
    setVerifiedUntilMs(Number.isNaN(expiryMs) ? Date.now() + 9 * 60 * 1000 : expiryMs);
    notifyVerified(true);
    return true;
  }, [answer, challenge, honeypot, loadChallenge, notifyVerified, verified, verifiedUntilMs]);

  useImperativeHandle(
    ref,
    () => ({
      ensureVerified: verifyCurrentAnswer,
      resetChallenge: () => loadChallenge(),
    }),
    [verifyCurrentAnswer, loadChallenge]
  );

  const handleAnswerChange = (text: string) => {
    const cleaned = text.replace(/[^0-9-]/g, "");
    setAnswer(cleaned);
    if (errorMessage.length > 0) {
      setErrorMessage("");
    }
  };

  const accentColor = isDark ? colors.brand.primary : colors.brand.secondary;

  return (
    <View style={styles.container}>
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
          {
            backgroundColor: verified
              ? isDark
                ? "rgba(5, 150, 105, 0.14)"
                : "#ECFDF5"
              : isDark
                ? colors.neutral[900]
                : "#F8FAFC",
            borderColor:
              errorMessage.length > 0
                ? COLORS.semantic.error
                : verified
                  ? "#10B981"
                  : colors.border,
            borderWidth: verified ? 1.5 : 1,
          },
        ]}
      >
        <View style={styles.headerRow}>
          <View style={styles.titleRow}>
            <Lucide
              name={verified ? "check-circle" : "shield"}
              size={16}
              color={verified ? "#10B981" : accentColor}
            />
            <Text
              style={[
                styles.title,
                { color: verified ? (isDark ? "#34D399" : "#065F46") : colors.text },
              ]}
            >
              {verified ? "Human Verified" : "Human Verification"}
            </Text>
          </View>

          <View style={styles.headerActions}>
            {verified ? (
              <View style={styles.verifiedPill}>
                <Lucide name="check" size={11} color="#047857" />
                <Text style={styles.verifiedPillText}>
                  {verificationId !== null && verificationId.length > 0
                    ? `Verified • ${verificationId}`
                    : "Verified"}
                </Text>
              </View>
            ) : (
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
                      ? colors.textMuted
                      : colors.text
                  }
                />
              </TouchableOpacity>
            )}
          </View>
        </View>

        {verified ? (
          <Text style={[styles.verifiedNote, { color: isDark ? "#34D399" : "#047857" }]}>
            Verification succeeded. No retry needed — you can continue now.
          </Text>
        ) : loadingChallenge ? (
          <View style={styles.loadingRow}>
            <ActivityIndicator size="small" color={accentColor} />
            <Text style={[styles.loadingText, { color: colors.textMuted }]}>
              Loading check...
            </Text>
          </View>
        ) : challenge !== null ? (
          <View style={styles.challengeRow}>
            <View
              style={[
                styles.promptPill,
                {
                  backgroundColor: isDark ? colors.neutral[800] : "#EEF2FF",
                  borderColor: isDark ? colors.border : "#C7D2FE",
                },
              ]}
            >
              <Text style={[styles.promptText, { color: accentColor }]}>
                {challenge.prompt}
              </Text>
            </View>

            <View
              style={[
                styles.answerInputBox,
                {
                  backgroundColor: colors.cardBg,
                  borderColor:
                    errorMessage.length > 0
                      ? COLORS.semantic.error
                      : isFocused
                        ? accentColor
                        : colors.border,
                },
              ]}
            >
              <TextInput
                value={answer}
                onChangeText={handleAnswerChange}
                placeholder="Answer"
                placeholderTextColor={
                  Platform.OS === "web"
                    ? colors.textMuted
                    : "rgba(100, 116, 139, 0.50)"
                }
                keyboardType="numeric"
                returnKeyType="done"
                editable={!disabled && !verifying}
                onFocus={() => setIsFocused(true)}
                onBlur={() => setIsFocused(false)}
                onSubmitEditing={() => void verifyCurrentAnswer()}
                style={[styles.answerInput, { color: colors.text }]}
                maxLength={8}
              />
            </View>

            <TouchableOpacity
              onPress={() => void verifyCurrentAnswer()}
              disabled={disabled || verifying || answer.trim().length === 0}
              style={[
                styles.verifyButton,
                {
                  backgroundColor:
                    disabled || verifying || answer.trim().length === 0
                      ? isDark
                        ? colors.neutral[700]
                        : COLORS.neutral[300]
                      : accentColor,
                },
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
            <Lucide name="refresh-cw" size={14} color={accentColor} />
            <Text style={[styles.retryText, { color: accentColor }]}>
              Tap to load human check
            </Text>
          </TouchableOpacity>
        )}

        {errorMessage.length > 0 ? (
          <Text style={styles.errorText}>{errorMessage}</Text>
        ) : null}
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  container: {
    width: "100%",
    marginBottom: 16,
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
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    gap: 10,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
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
    fontWeight: TYPOGRAPHY.weights.semibold,
  },
  headerActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  verifiedPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: "#D1FAE5",
    borderColor: "#6EE7B7",
    borderWidth: 1,
    borderRadius: 9999,
    paddingHorizontal: 9,
    paddingVertical: 3,
  },
  verifiedPillText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: "#047857",
  },
  refreshButton: {
    padding: 4,
    borderRadius: 8,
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
  },
  challengeRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 8,
  },
  promptPill: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    minWidth: 92,
    alignItems: "center",
    justifyContent: "center",
  },
  promptText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 14,
    fontWeight: TYPOGRAPHY.weights.bold,
    letterSpacing: 0.4,
  },
  answerInputBox: {
    flex: 1,
    minWidth: 96,
    height: 40,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    justifyContent: "center",
  },
  answerInput: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 14,
    paddingVertical: 0,
    paddingHorizontal: 0,
    borderWidth: 0,
    ...(Platform.OS === "web" ? { outlineWidth: 0 } : {}),
  },
  verifyButton: {
    borderRadius: 10,
    height: 40,
    paddingHorizontal: 14,
    alignItems: "center",
    justifyContent: "center",
    minWidth: 72,
  },
  verifyButtonText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    fontWeight: TYPOGRAPHY.weights.semibold,
    color: COLORS.neutral.white,
  },
  verifiedNote: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    fontWeight: TYPOGRAPHY.weights.medium,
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
    fontWeight: TYPOGRAPHY.weights.semibold,
  },
  errorText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    color: COLORS.semantic.error,
  },
});
