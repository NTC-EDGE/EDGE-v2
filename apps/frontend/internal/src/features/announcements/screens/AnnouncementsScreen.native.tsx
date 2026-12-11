import React from 'react';
import { SafeAreaView, StyleSheet } from 'react-native';
import { useTheme } from '@edge/ui';
import { AnnouncementsScreen as SharedAnnouncementsScreen } from './AnnouncementsScreen.web';

export function AnnouncementsScreen() {
  const { colors } = useTheme();
  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: colors.bg }]}>
      <SharedAnnouncementsScreen />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
});
