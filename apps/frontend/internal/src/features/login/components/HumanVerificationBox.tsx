import React, {
  ComponentProps,
  forwardRef,
  memo,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { COLORS, Icon as Lucide, TYPOGRAPHY, useTheme } from "@edge/ui";
import { HumanChallengeDto, humanVerificationService } from "@edge/api";

type FeatherIconName = ComponentProps<typeof Lucide>["name"];

const GLYPH_CODE_TO_ICON: Record<string, FeatherIconName> = {
  g01: "bell",
  g02: "camera",
  g03: "key",
  g04: "umbrella",
  g05: "sun",
  g06: "lock",
  g07: "heart",
  g08: "star",
  g09: "home",
  g10: "anchor",
  g11: "clock",
  g12: "globe",
  g13: "coffee",
  g14: "truck",
  g15: "compass",
  g16: "book",
};

function resolveIconName(glyphCode: string): FeatherIconName {
  return GLYPH_CODE_TO_ICON[glyphCode] ?? "help-circle";
}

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

const HumanVerificationBoxInner = forwardRef<
  HumanVerificationBoxHandle,
  HumanVerificationBoxProps
>(function HumanVerificationBox({ disabled = false, onVerificationChange }, ref) {
  const { colors, isDark } = useTheme();
  const [challenge, setChallenge] = useState<HumanChallengeDto | null>(null);
  const [selectedOptionId, setSelectedOptionId] = useState<string | null>(null);
  const [wrongOptionId, setWrongOptionId] = useState<string | null>(null);
  const [honeypot, setHoneypot] = useState("");
  const [loadingChallenge, setLoadingChallenge] = useState(true);
  const [verifying, setVerifying] = useState(false);
  const [verified, setVerified] = useState(false);
  const [verificationId, setVerificationId] = useState<string | null>(null);
  const [verifiedUntilMs, setVerifiedUntilMs] = useState<number | null>(null);
  const [errorMessage, setErrorMessage] = useState("");

  const isMountedRef = useRef(true);
  const hasInitializedRef = useRef(false);
  const requestSeqRef = useRef(0);
  const onVerificationChangeRef = useRef(onVerificationChange);
  onVerificationChangeRef.current = onVerificationChange;

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const notifyVerified = useCallback((nextVerified: boolean) => {
    setVerified(nextVerified);
    const callback = onVerificationChangeRef.current;
    if (callback !== undefined) {
      callback(nextVerified);
    }
  }, []);

  const loadChallenge = useCallback(
    async (preserveMessage?: string) => {
      const requestSeq = requestSeqRef.current + 1;
      requestSeqRef.current = requestSeq;

      setLoadingChallenge(true);
      setErrorMessage(preserveMessage ?? "");
      setSelectedOptionId(null);
      setWrongOptionId(null);
      setVerificationId(null);
      setVerifiedUntilMs(null);
      notifyVerified(false);

      const [data, err] = await humanVerificationService.issueChallenge();
      if (!isMountedRef.current || requestSeqRef.current !== requestSeq) {
        return;
      }

      if (err !== null || data === null || data.options.length === 0) {
        setChallenge(null);
        setErrorMessage(err ?? "Unable to load human verification. Tap refresh to retry.");
      } else {
        setChallenge(data);
      }
      setLoadingChallenge(false);
    },
    [notifyVerified]
  );

  // Fetch initial challenge strictly once on mount (never on parent re-renders or keystrokes)
  useEffect(() => {
    if (hasInitializedRef.current) {
      return;
    }
    hasInitializedRef.current = true;
    void loadChallenge();
  }, [loadChallenge]);

  const verifyOption = useCallback(
    async (optionId: string): Promise<boolean> => {
      if (verified && verifiedUntilMs !== null && Date.now() < verifiedUntilMs) {
        return true;
      }

      if (challenge === null || verifying || disabled) {
        return false;
      }

      setSelectedOptionId(optionId);
      setWrongOptionId(null);
      setVerifying(true);
      setErrorMessage("");

      const [result, err] = await humanVerificationService.verifyChallenge({
        challengeToken: challenge.challengeToken,
        answer: optionId,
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
        setSelectedOptionId(null);
        setWrongOptionId(optionId);

        if (errorCode !== null && ROTATE_ERROR_CODES.has(errorCode)) {
          await loadChallenge(failureMsg);
        } else {
          setErrorMessage(failureMsg);
        }
        return false;
      }

      const expiryMs =
        typeof result.verifiedUntilUtc === "string"
          ? Date.parse(result.verifiedUntilUtc)
          : Date.now() + 9 * 60 * 1000;
      setVerificationId(
        typeof result.verificationId === "string" && result.verificationId.trim().length > 0
          ? result.verificationId.trim()
          : null
      );
      setVerifiedUntilMs(Number.isNaN(expiryMs) ? Date.now() + 9 * 60 * 1000 : expiryMs);
      notifyVerified(true);
      return true;
    },
    [challenge, disabled, honeypot, loadChallenge, notifyVerified, verified, verifiedUntilMs, verifying]
  );

  const ensureVerified = useCallback(async (): Promise<boolean> => {
    if (verified && verifiedUntilMs !== null && Date.now() < verifiedUntilMs) {
      return true;
    }

    if (challenge === null) {
      setErrorMessage("Please refresh to load a verification check.");
      return false;
    }

    setErrorMessage(`Please ${challenge.prompt.toLowerCase()} to confirm you are human.`);
    return false;
  }, [challenge, verified, verifiedUntilMs]);

  useImperativeHandle(
    ref,
    () => ({
      ensureVerified,
      resetChallenge: () => loadChallenge(),
    }),
    [ensureVerified, loadChallenge]
  );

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
                  {typeof verificationId === "string" && verificationId.length > 0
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

        <View style={styles.bodySlot}>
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
            <View style={styles.challengeBody}>
              <Text style={[styles.promptLabel, { color: accentColor }]}>
                {challenge.prompt}
              </Text>

              <View style={styles.iconGrid}>
                {challenge.options.map((option) => {
                  const isSelected = selectedOptionId === option.optionId;
                  const isWrong = wrongOptionId === option.optionId;
                  const iconName = resolveIconName(option.glyphCode);

                  return (
                    <TouchableOpacity
                      key={option.optionId}
                      onPress={() => void verifyOption(option.optionId)}
                      disabled={disabled || verifying}
                      activeOpacity={0.75}
                      style={[
                        styles.iconTile,
                        {
                          backgroundColor: isWrong
                            ? isDark
                              ? "rgba(239, 68, 68, 0.16)"
                              : COLORS.semantic.errorBg
                            : isSelected
                              ? isDark
                                ? colors.neutral[800]
                                : "#EEF2FF"
                              : colors.cardBg,
                          borderColor: isWrong
                            ? COLORS.semantic.error
                            : isSelected
                              ? accentColor
                              : colors.border,
                          borderWidth: isSelected ? 1.5 : 1,
                        },
                      ]}
                      accessibilityRole="button"
                      accessibilityLabel="Human verification icon option"
                    >
                      {verifying && isSelected ? (
                        <ActivityIndicator size="small" color={accentColor} />
                      ) : (
                        <Lucide
                          name={iconName}
                          size={20}
                          color={
                            isWrong
                              ? COLORS.semantic.error
                              : isSelected
                                ? accentColor
                                : colors.text
                          }
                        />
                      )}
                    </TouchableOpacity>
                  );
                })}
              </View>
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
        </View>

        {errorMessage.length > 0 ? (
          <Text style={styles.errorText}>{errorMessage}</Text>
        ) : null}
      </View>
    </View>
  );
});

export const HumanVerificationBox = memo(HumanVerificationBoxInner);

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
  bodySlot: {
    minHeight: 74,
    justifyContent: "center",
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
  challengeBody: {
    gap: 10,
  },
  promptLabel: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    fontWeight: TYPOGRAPHY.weights.semibold,
  },
  iconGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  iconTile: {
    flexGrow: 1,
    flexBasis: "14%",
    minWidth: 46,
    height: 44,
    borderWidth: 1,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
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
