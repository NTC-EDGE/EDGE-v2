import React from "react";
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
} from "react-native";
import { COLORS, TYPOGRAPHY, SPACING, RADIUS, useTheme } from "@edge/ui";
import { useAppNavigation } from "../../../navigation/types";
import { NtcLogo } from "./NtcLogo";
import { EdgeBrandHeroCard } from "./EdgeBrandHeroCard";

export function LandingScreen(): React.ReactElement {
  const { colors, isDark } = useTheme();
  const navigation = useAppNavigation();

  const handleGetStarted = () => {
    navigation.navigate("Onboarding");
  };

  const handleLogin = () => {
    navigation.navigate("InternalLogin");
  };

  return (
    <View style={[styles.desktopShell, { backgroundColor: colors.bg }]}>
      <ScrollView
        contentContainerStyle={styles.scrollContainer}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.container}>
          <View style={styles.header}>
            <NtcLogo size="medium" variant={isDark ? "dark" : "light"} showSubtext={false} />
          </View>

          <EdgeBrandHeroCard />

          <View style={styles.footer}>
            <TouchableOpacity
              style={[
                styles.buttonPrimary,
                { backgroundColor: isDark ? colors.brand.primary : colors.brand.secondary },
              ]}
              onPress={handleLogin}
              activeOpacity={0.85}
            >
              <Text style={styles.buttonPrimaryText}>Sign In</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.buttonSecondary,
                {
                  borderColor: colors.border,
                  backgroundColor: isDark ? colors.neutral[800] : colors.cardBg,
                },
              ]}
              onPress={handleGetStarted}
              activeOpacity={0.85}
            >
              <Text style={[styles.buttonSecondaryText, { color: colors.text }]}>
                Platform Overview
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  desktopShell: {
    flex: 1,
  },
  scrollContainer: {
    flexGrow: 1,
    justifyContent: "center",
    alignItems: "center",
    padding: SPACING[24],
  },
  container: {
    width: "100%",
    maxWidth: 580,
    alignSelf: "center",
    gap: SPACING[16],
  },
  cardWrapper: {
    width: "100%",
  },
  header: {
    alignItems: "center",
    marginBottom: SPACING[24],
  },
  logoPlaceholder: {
    width: 80,
    height: 80,
    borderRadius: 24,
    justifyContent: "center",
    alignItems: "center",
    marginBottom: SPACING[16],
  },
  logoText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 22,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: COLORS.neutral.white,
    letterSpacing: 2,
  },
  badgePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 16,
  },
  badgeText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 10,
    fontWeight: TYPOGRAPHY.weights.bold,
    letterSpacing: 0.5,
  },
  content: {
    alignItems: "center",
    marginBottom: SPACING[32],
  },
  title: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 28,
    fontWeight: TYPOGRAPHY.weights.bold,
    textAlign: "center",
    marginBottom: SPACING[12],
    lineHeight: 36,
  },
  subtitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 14,
    textAlign: "center",
    lineHeight: 22,
  },
  footer: {
    width: "100%",
    gap: SPACING[12],
  },
  buttonPrimary: {
    paddingVertical: SPACING[16],
    borderRadius: RADIUS.button,
    alignItems: "center",
    justifyContent: "center",
  },
  buttonPrimaryText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 15,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: COLORS.neutral.white,
  },
  buttonSecondary: {
    paddingVertical: SPACING[16],
    borderRadius: RADIUS.button,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  buttonSecondaryText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 15,
    fontWeight: TYPOGRAPHY.weights.semibold,
  },
});
