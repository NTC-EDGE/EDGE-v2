import React, { useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  ImageSourcePropType,
  Modal,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useTheme } from '../theme/useTheme';
import { COLORS, RADIUS, SHADOWS, TYPOGRAPHY } from '../theme/tokens';
import { EdgeCircleSpinner } from './EdgeCircleSpinner';
import {
  allocateLoadingModalOwnerId,
  claimLoadingModalOwnership,
  isActiveLoadingModalOwner,
  subscribeLoadingModalOwnership,
} from './globalLoadingModalOwnership';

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
  const [reduceMotion, setReduceMotion] = useState(false);
  const [statusLabel, setStatusLabel] = useState('Loading...');

  const fadeAnim = useRef(new Animated.Value(0)).current;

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

  useEffect(() => {
    return () => {
      if (showTimerRef.current !== null) clearTimeout(showTimerRef.current);
      if (hideTimerRef.current !== null) clearTimeout(hideTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!rendered) return;
    Animated.timing(fadeAnim, {
      toValue: 1,
      duration: reduceMotion ? 0 : 150,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start();
  }, [rendered, reduceMotion, fadeAnim]);

  if (!isPrimaryOwner || !rendered) {
    return null;
  }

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
          <EdgeCircleSpinner
            logoSource={logoSource}
            darkLogoSource={darkLogoSource}
            animated={rendered}
            reduceMotion={reduceMotion}
          />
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
  statusText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    fontWeight: TYPOGRAPHY.weights.semibold,
    letterSpacing: 0.2,
    textAlign: 'center',
    color: COLORS.neutral[800],
  },
});
