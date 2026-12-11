import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { TYPOGRAPHY, useTheme } from "@edge/ui";

export interface EdgeBrandHeroCardProps {
  compact?: boolean;
  showFooterNotice?: boolean;
}

interface PillarItem {
  key: string;
  title: string;
  description: string;
  icon: "flash-outline" | "shield-checkmark-outline" | "bulb-outline";
  lightBg: string;
  darkBg: string;
  lightColor: string;
  darkColor: string;
}

const CORE_PILLARS: ReadonlyArray<PillarItem> = [
  {
    key: "efficiency",
    title: "Efficiency",
    description: "Enabling smarter and streamlined operations.",
    icon: "flash-outline",
    lightBg: "#E8F0FE",
    darkBg: "rgba(59, 130, 246, 0.16)",
    lightColor: "#2563EB",
    darkColor: "#60A5FA",
  },
  {
    key: "integrity",
    title: "Integrity",
    description: "Promoting trust, accountability, and responsible governance.",
    icon: "shield-checkmark-outline",
    lightBg: "#E6F6EC",
    darkBg: "rgba(16, 185, 129, 0.16)",
    lightColor: "#059669",
    darkColor: "#34D399",
  },
  {
    key: "innovation",
    title: "Innovation",
    description: "Embracing technology for continuous improvement.",
    icon: "bulb-outline",
    lightBg: "#F1EBFE",
    darkBg: "rgba(139, 92, 246, 0.16)",
    lightColor: "#6D28D9",
    darkColor: "#A78BFA",
  },
];

export function EdgeBrandHeroCard({
  compact = false,
  showFooterNotice = true,
}: EdgeBrandHeroCardProps): React.ReactElement {
  const { colors, isDark } = useTheme();
  const accentBlue = isDark ? colors.brand[400] : "#1D4ED8";

  return (
    <View
      style={[
        styles.card,
        compact && styles.cardCompact,
        {
          backgroundColor: isDark ? colors.neutral[900] : colors.cardBg,
          borderColor: colors.border,
        },
      ]}
    >
      <Text style={[styles.eyebrow, { color: accentBlue }]}>
        OFFICIAL NTC DIGITAL PLATFORM
      </Text>

      <Text
        style={[
          styles.agencyTitle,
          compact && styles.agencyTitleCompact,
          { color: colors.text },
        ]}
      >
        National Telecommunications Commission
      </Text>

      <Text
        style={[
          styles.platformName,
          compact && styles.platformNameCompact,
          { color: accentBlue },
        ]}
      >
        NTC-EDGE 2.0
      </Text>

      <Text style={[styles.platformMeaning, { color: colors.textMuted }]}>
        Electronic Data Governance and Evaluation
      </Text>

      <View style={[styles.accentBar, { backgroundColor: accentBlue }]} />

      <View style={styles.taglineBlock}>
        <Text style={[styles.taglineLine, { color: colors.text }]}>
          Advancing Digital Governance.
        </Text>
        <Text style={[styles.taglineLine, { color: colors.text }]}>
          Empowering Public Service.
        </Text>
      </View>

      <Text style={[styles.missionText, { color: colors.textMuted }]}>
        A unified digital platform supporting the National Telecommunications Commission&apos;s
        commitment to operational excellence, good governance, and continuous digital
        transformation.
      </Text>

      <View style={[styles.divider, { backgroundColor: colors.border }]} />

      <View style={styles.pillarsList}>
        {CORE_PILLARS.map((pillar) => (
          <View key={pillar.key} style={styles.pillarRow}>
            <View
              style={[
                styles.pillarIconBox,
                { backgroundColor: isDark ? pillar.darkBg : pillar.lightBg },
              ]}
            >
              <Ionicons
                name={pillar.icon}
                size={20}
                color={isDark ? pillar.darkColor : pillar.lightColor}
              />
            </View>
            <View style={styles.pillarTextWrap}>
              <Text style={[styles.pillarTitle, { color: colors.text }]}>
                {pillar.title}
              </Text>
              <Text style={[styles.pillarDesc, { color: colors.textMuted }]}>
                {pillar.description}
              </Text>
            </View>
          </View>
        ))}
      </View>

      {showFooterNotice ? (
        <>
          <View style={[styles.divider, { backgroundColor: colors.border }]} />
          <View style={styles.footerNoticeRow}>
            <Ionicons
              name="lock-closed-outline"
              size={14}
              color={colors.textMuted}
            />
            <Text style={[styles.footerNoticeText, { color: colors.textMuted }]}>
              For authorized NTC personnel only.
            </Text>
          </View>
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    width: "100%",
    borderRadius: 20,
    borderWidth: 1,
    padding: 32,
  },
  cardCompact: {
    padding: 20,
    borderRadius: 16,
  },
  eyebrow: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    fontWeight: TYPOGRAPHY.weights.semibold,
    letterSpacing: 0.9,
    textTransform: "uppercase",
    marginBottom: 10,
  },
  agencyTitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 28,
    fontWeight: TYPOGRAPHY.weights.bold,
    lineHeight: 36,
    letterSpacing: -0.3,
    marginBottom: 10,
  },
  agencyTitleCompact: {
    fontSize: 22,
    lineHeight: 30,
  },
  platformName: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 26,
    fontWeight: TYPOGRAPHY.weights.bold,
    lineHeight: 32,
    marginBottom: 6,
  },
  platformNameCompact: {
    fontSize: 22,
    lineHeight: 28,
  },
  platformMeaning: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 15,
    fontWeight: TYPOGRAPHY.weights.medium,
    lineHeight: 22,
  },
  accentBar: {
    width: 48,
    height: 3,
    borderRadius: 2,
    marginTop: 14,
    marginBottom: 20,
  },
  taglineBlock: {
    gap: 8,
    marginBottom: 14,
  },
  taglineLine: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 17,
    fontWeight: TYPOGRAPHY.weights.semibold,
    lineHeight: 24,
  },
  missionText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 14,
    lineHeight: 23,
  },
  divider: {
    height: 1,
    width: "100%",
    marginVertical: 22,
  },
  pillarsList: {
    gap: 16,
  },
  pillarRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 14,
  },
  pillarIconBox: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  pillarTextWrap: {
    flex: 1,
    gap: 2,
  },
  pillarTitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 14,
    fontWeight: TYPOGRAPHY.weights.semibold,
    lineHeight: 20,
  },
  pillarDesc: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    lineHeight: 20,
  },
  footerNoticeRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  footerNoticeText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
  },
});
