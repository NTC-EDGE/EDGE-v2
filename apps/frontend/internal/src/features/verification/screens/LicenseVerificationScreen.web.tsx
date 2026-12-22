import React from 'react';
import { ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { PageHeader, SPACING, useTheme } from '@edge/ui';
import { LicenseVerificationContent } from '../components/LicenseVerificationContent';

export function LicenseVerificationScreen() {
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  const isMobile = width < 768;

  return (
    <View style={[styles.screen, { backgroundColor: colors.bg }]}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[
          styles.container,
          isMobile && styles.containerMobile,
        ]}
        showsVerticalScrollIndicator={false}
      >
        <PageHeader
          title="Verify Document"
          subtitle="Verify issued licenses, permits, certificates, accreditations, and admission slips across all NTC regions."
        />
        <LicenseVerificationContent isActive />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  scroll: {
    flex: 1,
  },
  container: {
    width: '100%',
    maxWidth: 1120,
    alignSelf: 'center',
    padding: SPACING[24],
    gap: SPACING[16],
  },
  containerMobile: {
    padding: SPACING[16],
  },
});
