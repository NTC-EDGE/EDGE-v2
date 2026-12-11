import React, { ComponentProps, useMemo } from 'react';
import { StyleSheet, View, Text, Pressable, Platform } from 'react-native';
import { useTheme, TYPOGRAPHY, Icon as Lucide } from '@edge/ui';
import { NavigationLink } from '../context/RoleContext';

interface TabItem {
  name: string;
  screen: string;
  icon: ComponentProps<typeof Lucide>['name'];
}

interface MobileBottomTabBarProps {
  activeScreen: string;
  onNavigate: (screenName: string) => void;
  onMenuPress: () => void;
  links?: readonly NavigationLink[];
}

// Fallback primary tabs when no role links are provided.
const FALLBACK_TABS: TabItem[] = [
  { name: 'Dashboard', screen: 'Dashboard', icon: 'grid' },
  { name: 'Queue', screen: 'Activities', icon: 'file-text' },
  { name: 'Chat', screen: 'Chat', icon: 'message-square' },
];

const PREFERRED_SCREENS = ['Dashboard', 'Activities', 'Receipts', 'Chat', 'Employees', 'Users'];

export function MobileBottomTabBar({ activeScreen, onNavigate, onMenuPress, links }: MobileBottomTabBarProps) {
  const { colors, isDark } = useTheme();

  const visibleTabs = useMemo<TabItem[]>(() => {
    if (!links || links.length === 0) {
      return FALLBACK_TABS;
    }
    const chosen: TabItem[] = [];
    const seen = new Set<string>();
    for (const screenKey of PREFERRED_SCREENS) {
      const match = links.find((l) => l.screen === screenKey);
      if (match && !seen.has(match.screen)) {
        seen.add(match.screen);
        chosen.push({
          name: match.screen === 'Activities' ? 'Queue' : match.name,
          screen: match.screen,
          icon: match.icon,
        });
      }
      if (chosen.length === 3) break;
    }
    if (chosen.length < 3) {
      for (const link of links) {
        if (!seen.has(link.screen)) {
          seen.add(link.screen);
          chosen.push({ name: link.name, screen: link.screen, icon: link.icon });
        }
        if (chosen.length === 3) break;
      }
    }
    return chosen.length > 0 ? chosen : FALLBACK_TABS;
  }, [links]);

  const activeColor = isDark ? colors.brand[500] : colors.brand[800];
  const inactiveColor = isDark ? colors.neutral[400] : colors.neutral[500];
  const activePillBg = isDark ? 'rgba(96, 165, 250, 0.15)' : 'rgba(37, 99, 235, 0.1)';

  return (
    <View
      style={[
        styles.container,
        {
          backgroundColor: isDark ? colors.neutral[900] : colors.cardBg,
          borderTopColor: colors.border,
        },
      ]}
    >
      {visibleTabs.map((tab) => {
        const isActive = activeScreen === tab.screen;
        return (
          <Pressable
            key={tab.screen}
            style={styles.tabButton}
            onPress={() => onNavigate(tab.screen)}
          >
            <View
              style={[
                styles.iconContainer,
                isActive && { backgroundColor: activePillBg },
              ]}
            >
              <Lucide
                name={tab.icon}
                size={22}
                color={isActive ? activeColor : inactiveColor}
              />
            </View>
            <Text
              numberOfLines={1}
              style={[
                styles.tabText,
                { color: inactiveColor },
                isActive && [styles.tabTextActive, { color: activeColor }],
              ]}
            >
              {tab.name}
            </Text>
          </Pressable>
        );
      })}

      {/* Menu / More Button */}
      <Pressable style={styles.tabButton} onPress={onMenuPress}>
        <View style={styles.iconContainer}>
          <Lucide name="menu" size={22} color={inactiveColor} />
        </View>
        <Text style={[styles.tabText, { color: inactiveColor }]}>More</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    borderTopWidth: 1,
    paddingBottom: Platform.OS === 'ios' ? 24 : 12,
    paddingTop: 12,
    justifyContent: 'space-around',
    alignItems: 'center',
    zIndex: 100,
    width: '100%',
  },
  tabButton: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  iconContainer: {
    width: 48,
    height: 32,
    borderRadius: 16,
    justifyContent: 'center',
    alignItems: 'center',
  },
  tabText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    fontWeight: TYPOGRAPHY.weights.medium,
  },
  tabTextActive: {
    fontWeight: TYPOGRAPHY.weights.bold,
  },
});

