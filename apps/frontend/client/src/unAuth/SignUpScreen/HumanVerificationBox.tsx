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
  /** Returns true if human verification has passed; prompts user to select the matching icon otherwise. */
  ensureVerified: () => Promise<boolean>;
  /** Resets verification state and fetches a fresh server-signed challenge. */
  resetChallenge: () => Promise<void>;
}

interface HumanVerificationBoxProps {
  disabled?: boolean;
  showClerkCaptcha?: boolean;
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
>(function HumanVerificationBox(
  { disabled = false, showClerkCaptcha = true, onVerificationChange },
  ref
) {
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
              size={16}
              color={verified ? "#059669" : COLORS.brand[800]}
            />
            <Text style={[styles.title, verified ? styles.titleVerified : null]}>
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
                      ? COLORS.neutral[400]
                      : COLORS.neutral[600]
                  }
                />
              </TouchableOpacity>
            )}
          </View>
        </View>

        <View style={styles.bodySlot}>
          {verified ? (
            <View style={styles.verifiedBannerRow}>
              <Text style={styles.verifiedNote}>
                Verification succeeded. No retry needed — you can submit the form now.
              </Text>
            </View>
          ) : loadingChallenge ? (
            <View style={styles.loadingRow}>
              <ActivityIndicator size="small" color={COLORS.brand[800]} />
              <Text style={styles.loadingText}>Loading check...</Text>
            </View>
          ) : challenge !== null ? (
            <View style={styles.challengeBody}>
              <Text style={styles.promptLabel}>{challenge.prompt}</Text>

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
                        isSelected ? styles.iconTileSelected : null,
                        isWrong ? styles.iconTileWrong : null,
                      ]}
                      accessibilityRole="button"
                      accessibilityLabel="Human verification icon option"
                    >
                      {verifying && isSelected ? (
                        <ActivityIndicator size="small" color={COLORS.brand[800]} />
                      ) : (
                        <Lucide
                          name={iconName}
                          size={20}
                          color={
                            isWrong
                              ? COLORS.semantic.error
                              : isSelected
                                ? COLORS.brand[800]
                                : COLORS.neutral[700]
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
              <Lucide name="refresh-cw" size={14} color={COLORS.brand[800]} />
              <Text style={styles.retryText}>Tap to load human check</Text>
            </TouchableOpacity>
          )}
        </View>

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

export const HumanVerificationBox = memo(HumanVerificationBoxInner);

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
    borderColor: "#10B981",
    borderWidth: 1.5,
  },
  cardError: {
    borderColor: COLORS.semantic.errorBorder,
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
    fontWeight: "600",
    color: COLORS.neutral[800],
  },
  titleVerified: {
    color: "#065F46",
    fontWeight: "700",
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
    borderRadius: RADIUS.circle,
    paddingHorizontal: 9,
    paddingVertical: 3,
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
    color: COLORS.neutral[500],
  },
  challengeBody: {
    gap: 10,
  },
  promptLabel: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    fontWeight: "600",
    color: COLORS.brand[800],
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
    backgroundColor: COLORS.neutral.white,
    borderColor: COLORS.neutral[300],
    borderWidth: 1,
    borderRadius: RADIUS.input,
    alignItems: "center",
    justifyContent: "center",
  },
  iconTileSelected: {
    backgroundColor: "#EEF2FF",
    borderColor: COLORS.brand[800],
    borderWidth: 1.5,
  },
  iconTileWrong: {
    backgroundColor: COLORS.semantic.errorBg,
    borderColor: COLORS.semantic.error,
  },
  verifiedBannerRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  verifiedNote: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    fontWeight: "500",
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
