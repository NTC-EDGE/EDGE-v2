import React, { type ReactNode, useState } from "react";
import { View, StyleSheet } from "react-native";
import {
  createStaticNavigation,
  useNavigationContainerRef,
  type ParamListBase,
  COLORS,
  GlobalLoadingModal,
  useTheme,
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

const UnauthNavigation = createStaticNavigation(UnauthStack);
const AuthNavigation = createStaticNavigation(AuthStack);

export function RootNavigator() {
  const { isAuthenticated, isLoading } = useAuthContext();
  const apiActivity = useApiActivity();
  const { colors, isDark } = useTheme();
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

  let content: ReactNode;
  if (isLoading) {
    content = (
      <View
        style={[
          styles.loadingContainer,
          { backgroundColor: isDark ? colors.neutral[900] : COLORS.bg },
        ]}
      />
    );
  } else if (!isAuthenticated) {
    content = <UnauthNavigation linking={unauthLinking} />;
  } else {
    content = (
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
    );
  }

  return (
    <View style={styles.rootContainer}>
      {content}
      <GlobalLoadingModal
        activeMutations={apiActivity.activeMutations}
        activeForegroundGets={apiActivity.activeForegroundGets}
        manualBusyCount={apiActivity.manualBusyCount + (isLoading ? 1 : 0)}
        manualMessage={isLoading ? "Loading workspace..." : apiActivity.manualMessage}
        mutationDelayMs={isLoading ? 0 : 120}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  rootContainer: {
    flex: 1,
  },
  loadingContainer: {
    flex: 1,
    backgroundColor: COLORS.bg,
    alignItems: "center",
    justifyContent: "center",
  },
});
