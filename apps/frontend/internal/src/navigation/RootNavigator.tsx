import React, { useState } from "react";
import { View, StyleSheet } from "react-native";
import {
  createStaticNavigation,
  useNavigationContainerRef,
  type ParamListBase,
  COLORS,
  GlobalLoadingModal,
} from "@edge/ui";
import { useApiActivity } from "@edge/api";
import { UnauthStack } from "./stacks/UnauthStack";
import { AuthStack } from "./stacks/AuthStack";
import { unauthLinking, authLinking } from "./config/linking";
import { useAuthContext } from "../features/auth/context/AuthContext";
import { AppLayout } from "../features/shell/components/AppLayout";
import {
  useWebMetadata,
  useRouteTracker,
} from "../hooks/useWebNavigationSync";

const edgeLogo = require("../../assets/logo.png");
const edgeWhiteLogo = require("../../assets/white-logo.png");

const UnauthNavigation = createStaticNavigation(UnauthStack);
const AuthNavigation = createStaticNavigation(AuthStack);

export function RootNavigator() {
  const { isAuthenticated, isLoading } = useAuthContext();
  const apiActivity = useApiActivity();
  const navigationRef = useNavigationContainerRef<ParamListBase>();
  const [activeScreen, setActiveScreen] = useState(
    isAuthenticated ? "Dashboard" : "Landing"
  );
  const [screenTitle, setScreenTitle] = useState(
    isAuthenticated ? "Dashboard" : "Welcome"
  );

  // Sync web metadata and track routes
  useWebMetadata(isAuthenticated, isLoading, screenTitle);
  useRouteTracker(isAuthenticated, navigationRef, (routeName, title) => {
    setActiveScreen(routeName);
    setScreenTitle(title);
  });

  const loadingModal = (
    <GlobalLoadingModal
      activeMutations={apiActivity.activeMutations}
      activeForegroundGets={apiActivity.activeForegroundGets}
      manualBusyCount={apiActivity.manualBusyCount + (isLoading ? 1 : 0)}
      manualMessage={isLoading ? "Loading workspace..." : apiActivity.manualMessage}
      logoSource={edgeLogo}
      darkLogoSource={edgeWhiteLogo}
      mutationDelayMs={isLoading ? 0 : 120}
    />
  );

  if (isLoading) {
    return (
      <View style={styles.loadingContainer}>
        {loadingModal}
      </View>
    );
  }

  // Unauthenticated Flow
  if (!isAuthenticated) {
    return (
      <>
        <UnauthNavigation linking={unauthLinking} />
        {loadingModal}
      </>
    );
  }

  // Authenticated Flow (Wrapped in our Adaptive App Layout)
  return (
    <>
      <AppLayout
        activeScreen={activeScreen}
        onNavigate={(screen) => {
          if (navigationRef.isReady()) {
            navigationRef.navigate(screen);
          }
        }}
      >
        <AuthNavigation ref={navigationRef} linking={authLinking} />
      </AppLayout>
      {loadingModal}
    </>
  );
}

const styles = StyleSheet.create({
  loadingContainer: {
    flex: 1,
    backgroundColor: COLORS.bg,
    alignItems: "center",
    justifyContent: "center",
  },
});
