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
  minVisibleMs = 180,
}: GlobalLoadingModalProps) {
  const { colors, isDark } = useTheme();
  const ownerIdRef = useRef<number | null>(null);
  if (ownerIdRef.current === null) {
    ownerIdRef.current = allocateLoadingModalOwnerId();
  }
  const ownerId = ownerIdRef.current;

  const [isPrimaryOwner, setIsPrimaryOwner] = useState<boolean>(true);
  const [rendered, setRendered] = useState(false);
  const [isDismissing, setIsDismissing] = useState(false);
  const [logoFailed, setLogoFailed] = useState(false);
  const [reduceMotion, setReduceMotion] = useState(false);
  const [statusLabel, setStatusLabel] = useState('Loading...');

  const fadeAnim = useRef(new Animated.Value(0)).current;
  const spinAnim = useRef(new Animated.Value(0)).current;
  const counterSpinAnim = useRef(new Animated.Value(0)).current;
  const pulseAnim = useRef(new Animated.Value(0)).current;

  const shownAtRef = useRef<number>(0);
  const showTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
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

    if (hasAnyBusy) {
      clearHideTimer();
      setIsDismissing(false);

      if (isVisibleRef.current) {
        Animated.timing(fadeAnim, {
          toValue: 1,
          duration: reduceMotion ? 0 : 120,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: false,
        }).start();
        return;
      }

      const delay = hasMutationOrManual ? mutationDelayMs : fetchDelayMs;
      if (showTimerRef.current === null) {
        showTimerRef.current = setTimeout(() => {
          showTimerRef.current = null;
          isVisibleRef.current = true;
          shownAtRef.current = Date.now();
          fadeAnim.setValue(reduceMotion ? 1 : 0);
          setIsDismissing(false);
          setRendered(true);
        }, delay);
      }

      return;
    }

    // No active work left: release pointer lock immediately and fade out smoothly
    clearShowTimer();
    if (!isVisibleRef.current) {
      return;
    }

    setIsDismissing(true);
    const elapsed = Date.now() - shownAtRef.current;
    const waitRemaining = Math.max(0, minVisibleMs - elapsed);

    clearHideTimer();
    hideTimerRef.current = setTimeout(() => {
      hideTimerRef.current = null;
      isVisibleRef.current = false;
      Animated.timing(fadeAnim, {
        toValue: 0,
        duration: reduceMotion ? 0 : 140,
        easing: Easing.in(Easing.cubic),
        useNativeDriver: false,
      }).start(({ finished }) => {
        if (finished && !isVisibleRef.current) {
          setRendered(false);
          setIsDismissing(false);
        }
      });
    }, waitRemaining);
  }, [
    hasAnyBusy,
    hasMutationOrManual,
    mutationDelayMs,
    fetchDelayMs,
    minVisibleMs,
    reduceMotion,
    fadeAnim,
  ]);

  // Ensure timers clean up on unmount
  useEffect(() => {
    return () => {
      if (showTimerRef.current !== null) clearTimeout(showTimerRef.current);
      if (hideTimerRef.current !== null) clearTimeout(hideTimerRef.current);
    };
  }, []);

  // Fade in cleanly after Modal mounts
  useEffect(() => {
    if (!rendered) return;
    Animated.timing(fadeAnim, {
      toValue: 1,
      duration: reduceMotion ? 0 : 150,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start();
  }, [rendered, reduceMotion, fadeAnim]);

  useEffect(() => {
    if (!rendered || reduceMotion) {
      spinAnim.setValue(0);
      counterSpinAnim.setValue(0);
      pulseAnim.setValue(0);
      return;
    }

    const spinLoop = Animated.loop(
      Animated.timing(spinAnim, {
        toValue: 1,
        duration: 1350,
        easing: Easing.linear,
        useNativeDriver: false,
      })
    );
    const counterLoop = Animated.loop(
      Animated.timing(counterSpinAnim, {
        toValue: 1,
        duration: 2200,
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

    spinLoop.start();
    counterLoop.start();
    pulseLoop.start();

    return () => {
      spinLoop.stop();
      counterLoop.stop();
      pulseLoop.stop();
    };
  }, [rendered, reduceMotion, spinAnim, counterSpinAnim, pulseAnim]);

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

  const ringPrimary = isDark ? '#60A5FA' : colors.brand[700];
  const ringSecondary = isDark ? '#38BDF8' : '#2563EB';
  const ringTrack = isDark ? 'rgba(148, 163, 184, 0.22)' : 'rgba(30, 58, 138, 0.14)';
  const cardBg = isDark ? 'rgba(15, 23, 42, 0.97)' : 'rgba(255, 255, 255, 0.98)';
  const cardBorder = isDark ? 'rgba(148, 163, 184, 0.26)' : 'rgba(15, 23, 42, 0.10)';
  const textColor = isDark ? colors.neutral[100] : colors.neutral[800];

  return (
    <Modal visible transparent animationType="none" statusBarTranslucent>
      <Animated.View
        pointerEvents={isDismissing ? 'none' : 'auto'}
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

          <Text style={[styles.statusText, { color: textColor }]} numberOfLines={1}>
            {statusLabel}
          </Text>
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
    backgroundColor: 'rgba(15, 23, 42, 0.44)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
    zIndex: 99999,
  },
  card: {
    width: '100%',
    maxWidth: 196,
    borderRadius: RADIUS.dialog ?? 20,
    borderWidth: 1,
    paddingVertical: 22,
    paddingHorizontal: 20,
    alignItems: 'center',
    gap: 12,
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
  statusText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    fontWeight: TYPOGRAPHY.weights.semibold,
    letterSpacing: 0.2,
    textAlign: 'center',
    color: COLORS.neutral[800],
  },
});
