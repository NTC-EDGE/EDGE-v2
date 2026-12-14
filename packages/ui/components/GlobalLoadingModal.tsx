import React, { useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Image,
  ImageSourcePropType,
  Modal,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useTheme } from '../theme/useTheme';
import { COLORS, RADIUS, SHADOWS, TYPOGRAPHY } from '../theme/tokens';
import { EDGE_LOGO_DARK_DATA_URI, EDGE_LOGO_LIGHT_DATA_URI } from './edgeLogoDataUri';
import {
  allocateLoadingModalOwnerId,
  claimLoadingModalOwnership,
  isActiveLoadingModalOwner,
  subscribeLoadingModalOwnership,
} from './globalLoadingModalOwnership';

const PROGRESS_TRACK_WIDTH = 216;
const PROGRESS_TRACK_HEIGHT = 10;

const DEFAULT_LIGHT_LOGO: ImageSourcePropType = { uri: EDGE_LOGO_LIGHT_DATA_URI };
const DEFAULT_DARK_LOGO: ImageSourcePropType = { uri: EDGE_LOGO_DARK_DATA_URI };

export interface GlobalLoadingModalProps {
  activeMutations: number;
  activeForegroundGets: number;
  manualBusyCount?: number;
  manualMessage?: string | null;
  logoSource?: ImageSourcePropType;
  darkLogoSource?: ImageSourcePropType;
  mutationDelayMs?: number;
  fetchDelayMs?: number;
  minVisibleMs?: number;
}

export function GlobalLoadingModal({
  activeMutations,
  activeForegroundGets,
  manualBusyCount = 0,
  manualMessage = null,
  logoSource,
  darkLogoSource,
  mutationDelayMs = 80,
  fetchDelayMs = 220,
  minVisibleMs = 400,
}: GlobalLoadingModalProps) {
  const { colors, isDark } = useTheme();
  const ownerIdRef = useRef<number | null>(null);
  if (ownerIdRef.current === null) {
    ownerIdRef.current = allocateLoadingModalOwnerId();
  }
  const ownerId = ownerIdRef.current;

  const [isPrimaryOwner, setIsPrimaryOwner] = useState<boolean>(true);
  const [rendered, setRendered] = useState(false);
  const [logoFailed, setLogoFailed] = useState(false);
  const [reduceMotion, setReduceMotion] = useState(false);
  const [statusLabel, setStatusLabel] = useState('Loading...');
  const [displayPercent, setDisplayPercent] = useState(12);

  const fadeAnim = useRef(new Animated.Value(0)).current;
  const spinAnim = useRef(new Animated.Value(0)).current;
  const counterSpinAnim = useRef(new Animated.Value(0)).current;
  const pulseAnim = useRef(new Animated.Value(0)).current;
  const shimmerAnim = useRef(new Animated.Value(0)).current;
  const progressAnim = useRef(new Animated.Value(0.12)).current;

  const shownAtRef = useRef<number>(0);
  const showTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const creepTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const progressValueRef = useRef<number>(0.12);
  const isVisibleRef = useRef<boolean>(false);

  useEffect(() => {
    let mounted = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => {
        if (mounted) setReduceMotion(enabled);
      })
      .catch(() => {
        // Ignore accessibility query failures
      });
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', (enabled) => {
      if (mounted) setReduceMotion(enabled);
    });
    return () => {
      mounted = false;
      sub.remove();
    };
  }, []);

  useEffect(() => {
    const release = claimLoadingModalOwnership(ownerId);
    setIsPrimaryOwner(isActiveLoadingModalOwner(ownerId));
    const unsubscribe = subscribeLoadingModalOwnership(() => {
      setIsPrimaryOwner(isActiveLoadingModalOwner(ownerId));
    });
    return () => {
      unsubscribe();
      release();
    };
  }, [ownerId]);

  const hasMutationOrManual = activeMutations > 0 || manualBusyCount > 0;
  const hasAnyBusy = isPrimaryOwner && (hasMutationOrManual || activeForegroundGets > 0);

  useEffect(() => {
    if (manualMessage !== null && manualMessage.trim().length > 0) {
      setStatusLabel(manualMessage.trim());
    } else if (activeMutations > 0) {
      setStatusLabel('Processing...');
    } else if (activeForegroundGets > 0 || manualBusyCount > 0) {
      setStatusLabel('Loading...');
    }
  }, [activeMutations, activeForegroundGets, manualBusyCount, manualMessage]);

  useEffect(() => {
    const clearShowTimer = () => {
      if (showTimerRef.current !== null) {
        clearTimeout(showTimerRef.current);
        showTimerRef.current = null;
      }
    };

    const clearHideTimer = () => {
      if (hideTimerRef.current !== null) {
        clearTimeout(hideTimerRef.current);
        hideTimerRef.current = null;
      }
    };

    const stopCreep = () => {
      if (creepTimerRef.current !== null) {
        clearInterval(creepTimerRef.current);
        creepTimerRef.current = null;
      }
    };

    const startCreep = () => {
      stopCreep();
      creepTimerRef.current = setInterval(() => {
        const current = progressValueRef.current;
        const remaining = 0.92 - current;
        if (remaining <= 0.005) return;
        const step = Math.max(0.018, remaining * 0.17);
        const next = Math.min(0.92, current + step);
        progressValueRef.current = next;
        setDisplayPercent(Math.round(next * 100));
        Animated.timing(progressAnim, {
          toValue: next,
          duration: 340,
          easing: Easing.out(Easing.quad),
          useNativeDriver: false,
        }).start();
      }, 360);
    };

    if (hasAnyBusy) {
      clearHideTimer();

      if (isVisibleRef.current) {
        Animated.timing(fadeAnim, {
          toValue: 1,
          duration: reduceMotion ? 0 : 120,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: false,
        }).start();
        if (creepTimerRef.current === null) {
          startCreep();
        }
        return;
      }

      const delay = hasMutationOrManual ? mutationDelayMs : fetchDelayMs;
      if (showTimerRef.current === null) {
        showTimerRef.current = setTimeout(() => {
          showTimerRef.current = null;
          isVisibleRef.current = true;
          shownAtRef.current = Date.now();
          progressValueRef.current = 0.14;
          progressAnim.setValue(0.14);
          setDisplayPercent(14);
          fadeAnim.setValue(reduceMotion ? 1 : 0);
          setRendered(true);
          startCreep();
        }, delay);
      }

      return;
    }

    // No active work left
    clearShowTimer();
    if (!isVisibleRef.current) {
      return;
    }

    stopCreep();
    const elapsed = Date.now() - shownAtRef.current;
    const waitRemaining = Math.max(0, minVisibleMs - elapsed);

    progressValueRef.current = 1;
    setDisplayPercent(100);
    Animated.timing(progressAnim, {
      toValue: 1,
      duration: reduceMotion ? 0 : 180,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start();

    clearHideTimer();
    hideTimerRef.current = setTimeout(() => {
      hideTimerRef.current = null;
      isVisibleRef.current = false;
      Animated.timing(fadeAnim, {
        toValue: 0,
        duration: reduceMotion ? 0 : 180,
        easing: Easing.in(Easing.cubic),
        useNativeDriver: false,
      }).start(({ finished }) => {
        if (finished && !isVisibleRef.current) {
          setRendered(false);
        }
      });
    }, waitRemaining + 140);
  }, [
    hasAnyBusy,
    hasMutationOrManual,
    mutationDelayMs,
    fetchDelayMs,
    minVisibleMs,
    reduceMotion,
    fadeAnim,
    progressAnim,
  ]);

  // Ensure timers clean up on unmount
  useEffect(() => {
    return () => {
      if (showTimerRef.current !== null) clearTimeout(showTimerRef.current);
      if (hideTimerRef.current !== null) clearTimeout(hideTimerRef.current);
      if (creepTimerRef.current !== null) clearInterval(creepTimerRef.current);
    };
  }, []);

  // Fade in cleanly after Modal mounts
  useEffect(() => {
    if (!rendered) return;
    Animated.timing(fadeAnim, {
      toValue: 1,
      duration: reduceMotion ? 0 : 160,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start();
  }, [rendered, reduceMotion, fadeAnim]);

  useEffect(() => {
    if (!rendered || reduceMotion) {
      spinAnim.setValue(0);
      counterSpinAnim.setValue(0);
      pulseAnim.setValue(0);
      shimmerAnim.setValue(0);
      return;
    }

    const spinLoop = Animated.loop(
      Animated.timing(spinAnim, {
        toValue: 1,
        duration: 1450,
        easing: Easing.linear,
        useNativeDriver: false,
      })
    );
    const counterLoop = Animated.loop(
      Animated.timing(counterSpinAnim, {
        toValue: 1,
        duration: 2400,
        easing: Easing.linear,
        useNativeDriver: false,
      })
    );
    const pulseLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, {
          toValue: 1,
          duration: 1050,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: false,
        }),
        Animated.timing(pulseAnim, {
          toValue: 0,
          duration: 1050,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: false,
        }),
      ])
    );
    const shimmerLoop = Animated.loop(
      Animated.timing(shimmerAnim, {
        toValue: 1,
        duration: 1200,
        easing: Easing.inOut(Easing.ease),
        useNativeDriver: false,
      })
    );

    spinLoop.start();
    counterLoop.start();
    pulseLoop.start();
    shimmerLoop.start();

    return () => {
      spinLoop.stop();
      counterLoop.stop();
      pulseLoop.stop();
      shimmerLoop.stop();
    };
  }, [rendered, reduceMotion, spinAnim, counterSpinAnim, pulseAnim, shimmerAnim]);

  const resolvedLogo = isDark
    ? darkLogoSource ?? DEFAULT_DARK_LOGO
    : logoSource ?? DEFAULT_LIGHT_LOGO;

  useEffect(() => {
    setLogoFailed(false);
  }, [resolvedLogo]);

  if (!isPrimaryOwner || !rendered) {
    return null;
  }

  const outerRotate = spinAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ['0deg', '360deg'],
  });
  const innerRotate = counterSpinAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ['360deg', '0deg'],
  });
  const logoScale = pulseAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0.96, 1.04],
  });
  const haloOpacity = pulseAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0.18, 0.42],
  });
  const haloScale = pulseAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0.92, 1.12],
  });
  const barPixelWidth = progressAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0, PROGRESS_TRACK_WIDTH],
  });
  const shimmerTranslateX = shimmerAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [-72, PROGRESS_TRACK_WIDTH + 24],
  });

  const ringPrimary = isDark ? '#60A5FA' : colors.brand[700];
  const ringSecondary = isDark ? '#38BDF8' : '#2563EB';
  const trackBg = isDark ? '#1E293B' : '#E2E8F0';
  const trackBorder = isDark ? '#334155' : '#CBD5E1';
  const ringTrack = isDark ? 'rgba(148, 163, 184, 0.22)' : 'rgba(30, 58, 138, 0.14)';
  const cardBg = isDark ? 'rgba(15, 23, 42, 0.97)' : 'rgba(255, 255, 255, 0.98)';
  const cardBorder = isDark ? 'rgba(148, 163, 184, 0.26)' : 'rgba(15, 23, 42, 0.10)';
  const textColor = isDark ? colors.neutral[100] : colors.neutral[800];
  const percentColor = isDark ? '#93C5FD' : colors.brand[700];

  return (
    <Modal visible transparent animationType="none" statusBarTranslucent>
      <Animated.View
        style={[styles.backdrop, { opacity: fadeAnim }]}
        accessibilityRole="progressbar"
        accessibilityLabel={statusLabel}
      >
        <View
          style={[
            styles.card,
            {
              backgroundColor: cardBg,
              borderColor: cardBorder,
            },
          ]}
        >
          <View style={styles.emblemStage}>
            <Animated.View
              style={[
                styles.halo,
                {
                  backgroundColor: ringSecondary,
                  opacity: haloOpacity,
                  transform: [{ scale: haloScale }],
                },
              ]}
            />
            <Animated.View
              style={[
                styles.outerRing,
                {
                  borderTopColor: ringPrimary,
                  borderRightColor: ringSecondary,
                  borderBottomColor: ringTrack,
                  borderLeftColor: ringTrack,
                  transform: [{ rotate: outerRotate }],
                },
              ]}
            />
            <Animated.View
              style={[
                styles.innerRing,
                {
                  borderBottomColor: ringSecondary,
                  borderLeftColor: ringPrimary,
                  borderTopColor: 'transparent',
                  borderRightColor: 'transparent',
                  transform: [{ rotate: innerRotate }],
                },
              ]}
            />
            <Animated.View style={[styles.logoWrap, { transform: [{ scale: logoScale }] }]}>
              {logoFailed ? (
                <View style={[styles.fallbackBadge, { borderColor: ringPrimary }]}>
                  <Text style={[styles.fallbackText, { color: ringPrimary }]}>EDGE</Text>
                </View>
              ) : (
                <Image
                  source={resolvedLogo}
                  style={styles.logo}
                  resizeMode="contain"
                  fadeDuration={0}
                  onError={() => setLogoFailed(true)}
                />
              )}
            </Animated.View>
          </View>

          <View style={styles.progressSection}>
            <View
              style={[
                styles.progressTrack,
                {
                  backgroundColor: trackBg,
                  borderColor: trackBorder,
                },
              ]}
            >
              <Animated.View
                style={[
                  styles.progressFill,
                  {
                    width: barPixelWidth,
                    backgroundColor: ringPrimary,
                  },
                ]}
              >
                <Animated.View
                  style={[
                    styles.shimmerGlint,
                    {
                      transform: [{ translateX: shimmerTranslateX }],
                    },
                  ]}
                />
              </Animated.View>
            </View>

            <View style={styles.statusRow}>
              <Text style={[styles.statusText, { color: textColor }]} numberOfLines={1}>
                {statusLabel}
              </Text>
              <Text style={[styles.percentText, { color: percentColor }]}>
                {displayPercent}%
              </Text>
            </View>
          </View>
        </View>
      </Animated.View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    width: '100%',
    height: '100%',
    backgroundColor: 'rgba(15, 23, 42, 0.48)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
    zIndex: 99999,
  },
  card: {
    width: '100%',
    maxWidth: 260,
    borderRadius: RADIUS.dialog ?? 20,
    borderWidth: 1,
    paddingVertical: 24,
    paddingHorizontal: 22,
    alignItems: 'center',
    gap: 16,
    ...SHADOWS.modal,
  },
  emblemStage: {
    width: 84,
    height: 84,
    alignItems: 'center',
    justifyContent: 'center',
  },
  halo: {
    position: 'absolute',
    width: 72,
    height: 72,
    borderRadius: 36,
  },
  outerRing: {
    position: 'absolute',
    width: 80,
    height: 80,
    borderRadius: 40,
    borderWidth: 3,
  },
  innerRing: {
    position: 'absolute',
    width: 66,
    height: 66,
    borderRadius: 33,
    borderWidth: 1.5,
  },
  logoWrap: {
    width: 54,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logo: {
    width: 52,
    height: 28,
  },
  fallbackBadge: {
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderRadius: 6,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fallbackText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    fontWeight: TYPOGRAPHY.weights.bold,
    letterSpacing: 1,
  },
  progressSection: {
    width: PROGRESS_TRACK_WIDTH,
    gap: 8,
  },
  progressTrack: {
    width: PROGRESS_TRACK_WIDTH,
    height: PROGRESS_TRACK_HEIGHT,
    borderRadius: 999,
    borderWidth: 1,
    overflow: 'hidden',
    justifyContent: 'center',
  },
  progressFill: {
    height: PROGRESS_TRACK_HEIGHT,
    borderRadius: 999,
    overflow: 'hidden',
  },
  shimmerGlint: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: 56,
    borderRadius: 999,
    backgroundColor: 'rgba(255, 255, 255, 0.42)',
  },
  statusRow: {
    width: PROGRESS_TRACK_WIDTH,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  statusText: {
    flex: 1,
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    fontWeight: TYPOGRAPHY.weights.semibold,
    letterSpacing: 0.2,
    color: COLORS.neutral[800],
  },
  percentText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    fontWeight: TYPOGRAPHY.weights.bold,
    fontVariant: ['tabular-nums'],
  },
});
