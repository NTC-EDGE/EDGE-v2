import React from 'react';
import { Platform } from 'react-native';
import { LegacyImportScreen as WebScreen } from './LegacyImportScreen.web';
import { LegacyImportScreen as DesktopScreen } from './LegacyImportScreen.desktop';
import { LegacyImportScreen as NativeScreen } from './LegacyImportScreen.native';

export function LegacyImportScreen() {
  if (Platform.OS === 'web') {
    return <WebScreen />;
  }
  if (Platform.OS === 'macos' || Platform.OS === 'windows') {
    return <DesktopScreen />;
  }
  return <NativeScreen />;
}
