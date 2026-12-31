import React, { useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Image,
  ImageSourcePropType,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useTheme } from '../theme/useTheme';
import { TYPOGRAPHY } from '../theme/tokens';
import { EDGE_LOGO_DARK_DATA_URI, EDGE_LOGO_LIGHT_DATA_URI } from './edgeLogoDataUri';

const DEFAULT_LIGHT_LOGO: ImageSourcePropType = { uri: EDGE_LOGO_LIGHT_DATA_URI };
const DEFAULT_DARK_LOGO: ImageSourcePropType = { uri: EDGE_LOGO_DARK_DATA_URI };

export interface EdgeCircleSpinnerProps {
  logoSource?: ImageSourcePropType;
  darkLogoSource?: ImageSourcePropType;
  animated?: boolean;
  reduceMotion?: boolean;
}

export function EdgeCircleSpinner({
  logoSource,
  darkLogoSource,
  animated = true,
  reduceMotion: reduceMotionProp,
}: EdgeCircleSpinnerProps) {
  const { colors, isDark } = useTheme();
  const [logoFailed, setLogoFailed] = useState(false);
  const [systemReduceMotion, setSystemReduceMotion] = useState(false);

  const spinAnim = useRef(new Animated.Value(0)).current;
  const counterSpinAnim = useRef(new Animated.Value(0)).current;
  const pulseAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (reduceMotionProp !== undefined) return;
    let mounted = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => {
        if (mounted) setSystemReduceMotion(enabled);
      })
      .catch(() => {
        // Ignore accessibility query failures
      });
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', (enabled) => {
      if (mounted) setSystemReduceMotion(enabled);
    });
    return () => {
      mounted = false;
      sub.remove();
    };
  }, [reduceMotionProp]);

  const effectiveReduceMotion = reduceMotionProp ?? systemReduceMotion;

  useEffect(() => {
    if (!animated || effectiveReduceMotion) {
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
  }, [animated, effectiveReduceMotion, spinAnim, counterSpinAnim, pulseAnim]);

  const resolvedLogo = isDark
    ? darkLogoSource ?? DEFAULT_DARK_LOGO
    : logoSource ?? DEFAULT_LIGHT_LOGO;

  useEffect(() => {
    setLogoFailed(false);
  }, [resolvedLogo]);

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

  return (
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
  );
}

const styles = StyleSheet.create({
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
});
