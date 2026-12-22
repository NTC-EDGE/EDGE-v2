import React from 'react';
import { Platform } from 'react-native';
import { LicenseVerificationScreen as WebScreen } from './LicenseVerificationScreen.web';
import { LicenseVerificationScreen as DesktopScreen } from './LicenseVerificationScreen.desktop';
import { LicenseVerificationScreen as NativeScreen } from './LicenseVerificationScreen.native';

export function LicenseVerificationScreen() {
  if (Platform.OS === 'web') {
    return <WebScreen />;
  }
  if (Platform.OS === 'macos' || Platform.OS === 'windows') {
    return <DesktopScreen />;
  }
  return <NativeScreen />;
}
