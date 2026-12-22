import React from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { PageHeader, SPACING, useTheme } from '@edge/ui';
import { LicenseVerificationContent } from '../components/LicenseVerificationContent';

export function LicenseVerificationScreen() {
  const { colors } = useTheme();

  return (
    <View style={[styles.screen, { backgroundColor: colors.bg }]}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.container}
        showsVerticalScrollIndicator={false}
      >
        <PageHeader
          title="Verify Document"
          subtitle="Verify issued licenses, permits, certificates, accreditations, and admission slips."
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
    padding: SPACING[16],
    gap: SPACING[12],
  },
});
