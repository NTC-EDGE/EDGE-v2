import React, { useState, useEffect, useMemo } from "react";
import {
  StyleSheet,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  Switch,
  ActivityIndicator,
  useWindowDimensions,
} from "react-native";
import {
  TYPOGRAPHY,
  SPACING,
  RADIUS,
  SHADOWS,
  Icon as Lucide,
  COLORS,
  useTheme,
  AnimatedCard,
  ThemeToggle,
} from "@edge/ui";
import { userService } from "@edge/api";
import { useAuthContext } from "../../auth/context/AuthContext";
import { useRole } from "../../shell/context/RoleContext";
import { useAppNavigation } from "../../../navigation/types";
import { useTabQueryParam } from "../../../hooks/useTabQueryParam";
import {
  TabType,
  consumeRequestedAccountSettingsTab,
  getErrorMessage,
  isObjectWithCreatePassword,
  calculatePasswordStrength,
  validatePasswordChange,
} from "../utils/settingsUtils";
import { HelpAndSupportTab } from "../components/HelpAndSupportTab";
import { PrintSettingsTab } from "../components/PrintSettingsTab";
import { subscribeAccountSettingsTab } from "../../shell/utils/globalSearchRegistry";

const VALID_SETTINGS_TABS: readonly TabType[] = ["profile", "security", "appearance", "printers", "support"];

export function SettingsScreen(): React.ReactElement {
  const { colors, isDark, setMode } = useTheme();
  const { width } = useWindowDimensions();
  const isMobile = width < 768;
  const { clerkUser, user } = useAuthContext();
  const { currentRole } = useRole();
  const navigation = useAppNavigation();

  const [activeTab, setActiveTab] = useTabQueryParam<TabType>("tab", "profile", VALID_SETTINGS_TABS);
  const [isEditingProfile, setIsEditingProfile] = useState(false);

  useEffect(() => {
    const requested = consumeRequestedAccountSettingsTab();
    if (requested !== null) {
      setActiveTab(requested);
    }
    return subscribeAccountSettingsTab((nextTab) => {
      setActiveTab(nextTab);
    });
  }, [setActiveTab]);

  const handleBackToDashboard = () => {
    navigation.navigate("Dashboard");
  };

  // Profile Inputs
  const [firstName, setFirstName] = useState("");
  const [middleName, setMiddleName] = useState("");
  const [lastName, setLastName] = useState("");
  const [suffix, setSuffix] = useState("");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [position, setPosition] = useState("");
  const [department, setDepartment] = useState("");
  const [designation, setDesignation] = useState("");

  // Profile state flags
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileError, setProfileError] = useState("");
  const [profileSuccess, setProfileSuccess] = useState("");

  // Security Inputs
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  // Security status messages
  const [securityLoading, setSecurityLoading] = useState(false);
  const [securityError, setSecurityError] = useState("");
  const [securitySuccess, setSecuritySuccess] = useState("");

  // Appearance Settings
  const [reduceMotion, setReduceMotion] = useState(false);

  // Initialize profile values from Clerk context and Backend DB
  useEffect(() => {
    if (clerkUser !== null && clerkUser !== undefined) {
      setFirstName(clerkUser.firstName ?? "");
      setLastName(clerkUser.lastName ?? "");
      setUsername(clerkUser.username ?? "");
      setEmail(clerkUser.primaryEmailAddress?.emailAddress ?? "");
    }
    let active = true;
    (async () => {
      const [dbProfile] = await userService.getMyProfile();
      if (!active || !dbProfile) return;
      if (dbProfile.firstName) setFirstName((prev) => prev || dbProfile.firstName);
      if (dbProfile.lastName) setLastName((prev) => prev || dbProfile.lastName);
      if (dbProfile.middleName) setMiddleName(dbProfile.middleName);
      if (dbProfile.suffix) setSuffix(dbProfile.suffix);
      if (dbProfile.contactNumber) setPhone(dbProfile.contactNumber);
      if (dbProfile.email) setEmail((prev) => prev || dbProfile.email);
      if (dbProfile.staffAssignment) {
        setDepartment(dbProfile.staffAssignment.division ?? "");
        setPosition(dbProfile.staffAssignment.position ?? dbProfile.staffAssignment.jobTitle ?? "");
        setDesignation(dbProfile.staffAssignment.designation ?? "");
      }
    })();
    return () => {
      active = false;
    };
  }, [clerkUser]);

  // Password checklist calculations
  const pChecklist = useMemo(() => {
    return calculatePasswordStrength(newPassword, colors);
  }, [newPassword, colors]);

  const handleSaveProfile = async () => {
    if (clerkUser === null || clerkUser === undefined) {
      setProfileError("Authentication session not loaded.");
      return;
    }

    if (!firstName.trim() || !lastName.trim()) {
      setProfileError("First Name and Last Name are required.");
      return;
    }

    setProfileLoading(true);
    setProfileError("");
    setProfileSuccess("");

    try {
      const profileChanged =
        firstName.trim() !== (clerkUser.firstName ?? "") ||
        lastName.trim() !== (clerkUser.lastName ?? "") ||
        username.trim() !== (clerkUser.username ?? "");

      if (profileChanged) {
        await clerkUser.update({
          firstName: firstName.trim(),
          lastName: lastName.trim(),
          username: username.trim() || undefined,
        });
      }

      const [, dbErr] = await userService.updateMyProfile({
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        middleName: middleName.trim(),
        suffix: suffix.trim(),
        contactNumber: phone.trim(),
      });

      if (dbErr) {
        console.warn("[SettingsScreen] Backend profile sync warning:", dbErr);
      }

      setProfileSuccess("Profile details updated successfully.");
      setIsEditingProfile(false);
    } catch (err: unknown) {
      setProfileError(getErrorMessage(err));
    } finally {
      setProfileLoading(false);
    }
  };

  const handleSaveSecurity = async () => {
    setSecurityLoading(true);
    setSecurityError("");
    setSecuritySuccess("");

    try {
      const hasPassword = Boolean(clerkUser?.passwordEnabled);

      if (newPassword.length > 0) {
        const validationError = validatePasswordChange({
          hasPassword,
          currentPassword,
          newPassword,
          confirmPassword,
        });

        if (validationError !== null) {
          setSecurityError(validationError);
          setSecurityLoading(false);
          return;
        }
        if (clerkUser !== null && clerkUser !== undefined) {
          if (!hasPassword && isObjectWithCreatePassword(clerkUser)) {
            await clerkUser.createPassword({
              newPassword,
              signOutOfOtherSessions: false,
            });
          } else if (typeof clerkUser.updatePassword === "function") {
            await clerkUser.updatePassword({
              currentPassword: hasPassword ? currentPassword : "",
              newPassword,
              signOutOfOtherSessions: false,
            });
          }
        }
      }
      setSecuritySuccess("Security settings updated successfully.");
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
    } catch (err: unknown) {
      setSecurityError(getErrorMessage(err));
    } finally {
      setSecurityLoading(false);
    }
  };

  const tabs: Array<{ id: TabType; label: string; icon: keyof typeof Lucide.glyphMap }> = [
    { id: "profile", label: "Profile", icon: "user" },
    { id: "security", label: "Security", icon: "shield" },
    { id: "appearance", label: "Appearance", icon: "sun" },
    { id: "printers", label: "Printers & Forms", icon: "printer" },
    { id: "support", label: "Help & Support", icon: "help-circle" },
  ];

  return (
    <ScrollView
      style={[styles.webShell, { backgroundColor: colors.bg }]}
      contentContainerStyle={[styles.scrollContainer, isMobile && styles.scrollContainerMobile]}
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.container}>
        {/* Header Bar */}
        <View style={styles.headerRow}>
          <TouchableOpacity
            onPress={handleBackToDashboard}
            style={[
              styles.backBtn,
              { backgroundColor: isDark ? colors.neutral[800] : colors.cardBg, borderColor: colors.border },
            ]}
            activeOpacity={0.7}
          >
            <Lucide name="arrow-left" size={18} color={colors.text} />
            <Text style={[styles.backBtnText, { color: colors.text }]}>Dashboard</Text>
          </TouchableOpacity>

          <Text style={[styles.screenTitle, isMobile && styles.screenTitleMobile, { color: colors.text }]}>Account & User Settings</Text>
        </View>

        <View style={[styles.layoutRow, isMobile && styles.layoutRowMobile]}>
          {/* Sidebar Tabs Navigation */}
          {isMobile ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={styles.mobileTabBarScroll}
              contentContainerStyle={styles.mobileTabBar}
            >
              {tabs.map((t) => {
                const isActive = activeTab === t.id;
                return (
                  <TouchableOpacity
                    key={t.id}
                    onPress={() => setActiveTab(t.id)}
                    style={[
                      styles.sideTabBtn,
                      styles.mobileTabBtn,
                      {
                        backgroundColor: isActive
                          ? isDark
                            ? colors.neutral[800]
                            : colors.cardBg
                          : "transparent",
                        borderColor: isActive ? colors.border : "transparent",
                      },
                    ]}
                    activeOpacity={0.7}
                  >
                    <Lucide
                      name={t.icon}
                      size={16}
                      color={isActive ? (isDark ? colors.brand.primary : colors.brand.secondary) : colors.textMuted}
                    />
                    <Text
                      style={[
                        styles.sideTabBtnText,
                        { color: isActive ? colors.text : colors.textMuted },
                        isActive && styles.sideTabBtnTextActive,
                      ]}
                    >
                      {t.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          ) : (
            <View style={styles.sidebar}>
              {tabs.map((t) => {
                const isActive = activeTab === t.id;
                return (
                  <TouchableOpacity
                    key={t.id}
                    onPress={() => setActiveTab(t.id)}
                    style={[
                      styles.sideTabBtn,
                      {
                        backgroundColor: isActive
                          ? isDark
                            ? colors.neutral[800]
                            : colors.cardBg
                          : "transparent",
                        borderColor: isActive ? colors.border : "transparent",
                      },
                    ]}
                    activeOpacity={0.7}
                  >
                    <Lucide
                      name={t.icon}
                      size={18}
                      color={isActive ? (isDark ? colors.brand.primary : colors.brand.secondary) : colors.textMuted}
                    />
                    <Text
                      style={[
                        styles.sideTabBtnText,
                        { color: isActive ? colors.text : colors.textMuted },
                        isActive && styles.sideTabBtnTextActive,
                      ]}
                    >
                      {t.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          )}

          {/* Main Content Card */}
          <View style={styles.mainContent}>
            {activeTab === "profile" && (
              <AnimatedCard delay={0} padding={isMobile ? 16 : 28} style={styles.card}>
                <View style={styles.cardHeader}>
                  <Text style={[styles.cardTitle, { color: colors.text }]}>User Profile Settings</Text>
                  <Text style={[styles.cardSubtitle, { color: colors.textMuted }]}>
                    Manage your personal staff information and assigned department role.
                  </Text>
                </View>

                {profileError.length > 0 && (
                  <View style={[styles.msgBox, { backgroundColor: colors.semantic.errorBg, borderColor: colors.semantic.errorBorder }]}>
                    <Lucide name="alert-circle" size={16} color={colors.semantic.error} />
                    <Text style={[styles.msgText, { color: colors.semantic.errorText }]}>{profileError}</Text>
                  </View>
                )}

                {profileSuccess.length > 0 && (
                  <View style={[styles.msgBox, { backgroundColor: colors.semantic.successBg, borderColor: colors.semantic.successBorder }]}>
                    <Lucide name="check-circle" size={16} color={colors.semantic.success} />
                    <Text style={[styles.msgText, { color: colors.semantic.successText }]}>{profileSuccess}</Text>
                  </View>
                )}

                <View style={[styles.gridRow, isMobile && styles.gridRowStacked]}>
                  <View style={isMobile ? styles.formGroup : styles.formGroupHalf}>
                    <Text style={[styles.label, { color: colors.text }]}>First Name *</Text>
                    <TextInput
                      style={[styles.input, { backgroundColor: isDark ? colors.neutral[900] : colors.neutral[50], borderColor: colors.border, color: colors.text }]}
                      value={firstName}
                      onChangeText={setFirstName}
                      placeholder="First Name"
                      placeholderTextColor={colors.textMuted}
                    />
                  </View>

                  <View style={isMobile ? styles.formGroup : styles.formGroupHalf}>
                    <Text style={[styles.label, { color: colors.text }]}>Middle Name</Text>
                    <TextInput
                      style={[styles.input, { backgroundColor: isDark ? colors.neutral[900] : colors.neutral[50], borderColor: colors.border, color: colors.text }]}
                      value={middleName}
                      onChangeText={setMiddleName}
                      placeholder="Middle Name"
                      placeholderTextColor={colors.textMuted}
                    />
                  </View>
                </View>

                <View style={[styles.gridRow, isMobile && styles.gridRowStacked]}>
                  <View style={isMobile ? styles.formGroup : styles.formGroupHalf}>
                    <Text style={[styles.label, { color: colors.text }]}>Last Name *</Text>
                    <TextInput
                      style={[styles.input, { backgroundColor: isDark ? colors.neutral[900] : colors.neutral[50], borderColor: colors.border, color: colors.text }]}
                      value={lastName}
                      onChangeText={setLastName}
                      placeholder="Last Name"
                      placeholderTextColor={colors.textMuted}
                    />
                  </View>

                  <View style={isMobile ? styles.formGroup : styles.formGroupHalf}>
                    <Text style={[styles.label, { color: colors.text }]}>Suffix / Extension</Text>
                    <TextInput
                      style={[styles.input, { backgroundColor: isDark ? colors.neutral[900] : colors.neutral[50], borderColor: colors.border, color: colors.text }]}
                      value={suffix}
                      onChangeText={setSuffix}
                      placeholder="e.g. Jr., III"
                      placeholderTextColor={colors.textMuted}
                    />
                  </View>
                </View>

                <View style={[styles.gridRow, isMobile && styles.gridRowStacked]}>
                  <View style={isMobile ? styles.formGroup : styles.formGroupHalf}>
                    <Text style={[styles.label, { color: colors.text }]}>Contact / Mobile Number</Text>
                    <TextInput
                      style={[styles.input, { backgroundColor: isDark ? colors.neutral[900] : colors.neutral[50], borderColor: colors.border, color: colors.text }]}
                      value={phone}
                      onChangeText={setPhone}
                      placeholder="e.g. 09171234567"
                      placeholderTextColor={colors.textMuted}
                      keyboardType="phone-pad"
                    />
                  </View>

                  <View style={isMobile ? styles.formGroup : styles.formGroupHalf}>
                    <Text style={[styles.label, { color: colors.text }]}>Username</Text>
                    <TextInput
                      style={[styles.input, { backgroundColor: isDark ? colors.neutral[900] : colors.neutral[50], borderColor: colors.border, color: colors.text }]}
                      value={username}
                      onChangeText={setUsername}
                      placeholder="username"
                      placeholderTextColor={colors.textMuted}
                      autoCapitalize="none"
                    />
                  </View>
                </View>

                <View style={styles.formGroup}>
                  <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 6, marginBottom: 6 }}>
                    <Text style={[styles.label, { color: colors.text, marginBottom: 0, flexShrink: 1 }]}>Official Email Address (Confidential / Provisioned)</Text>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                      <Lucide name="lock" size={12} color={colors.textMuted} />
                      <Text style={{ fontSize: 11, color: colors.textMuted }}>Read-only</Text>
                    </View>
                  </View>
                  <TextInput
                    style={[styles.input, { backgroundColor: isDark ? colors.neutral[900] : colors.neutral[100], borderColor: colors.border, color: colors.textMuted }]}
                    value={email}
                    editable={false}
                  />
                  <Text style={{ fontSize: 11, color: colors.textMuted, marginTop: 4 }}>
                    Official login email is a security-bound identity credential and can only be modified by an authorized Regional/System Administrator.
                  </Text>
                </View>

                <View style={styles.formGroup}>
                  <Text style={[styles.label, { color: colors.text }]}>Assigned Workstation Role & Organizational Assignment (Confidential)</Text>
                  <View
                    style={[
                      styles.readOnlyRoleBox,
                      {
                        backgroundColor: isDark ? colors.neutral[900] : colors.neutral[100],
                        borderColor: colors.border,
                      },
                    ]}
                  >
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flex: 1 }}>
                      <Lucide name="shield" size={16} color={isDark ? colors.brand.primary : colors.brand.secondary} />
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.readOnlyRoleText, { color: colors.text }]}>{currentRole}</Text>
                        {(department.length > 0 || position.length > 0 || designation.length > 0) && (
                          <Text style={{ fontSize: 12, color: colors.textMuted, marginTop: 2 }}>
                            {[department, position, designation].filter((s) => s.trim().length > 0).join(" • ")}
                          </Text>
                        )}
                      </View>
                    </View>
                    <Text style={[styles.readOnlyRoleHint, { color: colors.textMuted }]}>
                      Managed by Regional Admin
                    </Text>
                  </View>
                </View>

                <TouchableOpacity
                  style={[styles.saveBtn, { backgroundColor: isDark ? colors.brand.primary : colors.brand.secondary }]}
                  onPress={handleSaveProfile}
                  disabled={profileLoading}
                >
                  {profileLoading ? (
                    <ActivityIndicator color={colors.neutral.white} size="small" />
                  ) : (
                    <Text style={styles.saveBtnText}>Save Profile Changes</Text>
                  )}
                </TouchableOpacity>
              </AnimatedCard>
            )}

            {activeTab === "security" && (
              <AnimatedCard delay={0} padding={isMobile ? 16 : 28} style={styles.card}>
                <View style={styles.cardHeader}>
                  <Text style={[styles.cardTitle, { color: colors.text }]}>Security & Credentials</Text>
                  <Text style={[styles.cardSubtitle, { color: colors.textMuted }]}>
                    Manage system passwords and authentication policies.
                  </Text>
                </View>

                {securityError.length > 0 && (
                  <View style={[styles.msgBox, { backgroundColor: colors.semantic.errorBg, borderColor: colors.semantic.errorBorder }]}>
                    <Lucide name="alert-circle" size={16} color={colors.semantic.error} />
                    <Text style={[styles.msgText, { color: colors.semantic.errorText }]}>{securityError}</Text>
                  </View>
                )}

                {securitySuccess.length > 0 && (
                  <View style={[styles.msgBox, { backgroundColor: colors.semantic.successBg, borderColor: colors.semantic.successBorder }]}>
                    <Lucide name="check-circle" size={16} color={colors.semantic.success} />
                    <Text style={[styles.msgText, { color: colors.semantic.successText }]}>{securitySuccess}</Text>
                  </View>
                )}

                <View style={styles.formGroup}>
                  <Text style={[styles.label, { color: colors.text }]}>Current Password</Text>
                  <TextInput
                    style={[styles.input, { backgroundColor: isDark ? colors.neutral[900] : colors.neutral[50], borderColor: colors.border, color: colors.text }]}
                    value={currentPassword}
                    onChangeText={setCurrentPassword}
                    secureTextEntry
                  />
                </View>

                <View style={[styles.gridRow, isMobile && styles.gridRowStacked]}>
                  <View style={isMobile ? styles.formGroup : styles.formGroupHalf}>
                    <Text style={[styles.label, { color: colors.text }]}>New Password</Text>
                    <TextInput
                      style={[styles.input, { backgroundColor: isDark ? colors.neutral[900] : colors.neutral[50], borderColor: colors.border, color: colors.text }]}
                      value={newPassword}
                      onChangeText={setNewPassword}
                      secureTextEntry
                    />
                    <Text style={[styles.strengthText, { color: pChecklist.strengthColor }]}>
                      Strength: {pChecklist.strengthText}
                    </Text>
                  </View>

                  <View style={isMobile ? styles.formGroup : styles.formGroupHalf}>
                    <Text style={[styles.label, { color: colors.text }]}>Confirm New Password</Text>
                    <TextInput
                      style={[styles.input, { backgroundColor: isDark ? colors.neutral[900] : colors.neutral[50], borderColor: colors.border, color: colors.text }]}
                      value={confirmPassword}
                      onChangeText={setConfirmPassword}
                      secureTextEntry
                    />
                  </View>
                </View>

                <TouchableOpacity
                  style={[styles.saveBtn, { backgroundColor: isDark ? colors.brand.primary : colors.brand.secondary }]}
                  onPress={handleSaveSecurity}
                  disabled={securityLoading}
                >
                  {securityLoading ? (
                    <ActivityIndicator color={colors.neutral.white} size="small" />
                  ) : (
                    <Text style={styles.saveBtnText}>Update Security Credentials</Text>
                  )}
                </TouchableOpacity>
              </AnimatedCard>
            )}

            {activeTab === "appearance" && (
              <AnimatedCard delay={0} padding={isMobile ? 16 : 28} style={styles.card}>
                <View style={styles.cardHeader}>
                  <Text style={[styles.cardTitle, { color: colors.text }]}>Appearance & Workspace Theme</Text>
                  <Text style={[styles.cardSubtitle, { color: colors.textMuted }]}>
                    Toggle between Light Mode (Slate 50) and Dark Mode (Slate 900) themes.
                  </Text>
                </View>

                <View style={[styles.switchRow, { borderColor: colors.border }]}>
                  <View style={styles.switchTextWrap}>
                    <Text style={[styles.switchTitle, { color: colors.text }]}>Dark Mode</Text>
                    <Text style={[styles.switchDesc, { color: colors.textMuted }]}>
                      Applies Slate 900 canvas, Slate 800 cards, and Slate 50 text.
                    </Text>
                  </View>
                  <ThemeToggle variant="segmented" size="sm" />
                </View>

                <View style={[styles.switchRow, { borderColor: colors.border }]}>
                  <View style={styles.switchTextWrap}>
                    <Text style={[styles.switchTitle, { color: colors.text }]}>Reduce Motion</Text>
                    <Text style={[styles.switchDesc, { color: colors.textMuted }]}>
                      Disable card entrance and transition animations.
                    </Text>
                  </View>
                  <Switch
                    value={reduceMotion}
                    onValueChange={setReduceMotion}
                    trackColor={{ false: colors.border, true: colors.brand.primary }}
                  />
                </View>
              </AnimatedCard>
            )}

            {activeTab === "printers" && (
              <AnimatedCard delay={0} padding={0}>
                <PrintSettingsTab />
              </AnimatedCard>
            )}

            {activeTab === "support" && (
              <HelpAndSupportTab
                reporterName={[firstName, lastName].filter((s) => s.trim().length > 0).join(" ") || username || email}
                reporterEmail={email}
                reporterRole={currentRole}
                tenantId={user?.tenantId}
                cardPadding={isMobile ? 16 : 28}
              />
            )}
          </View>
        </View>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  webShell: {
    flex: 1,
  },
  scrollContainer: {
    flexGrow: 1,
    padding: 32,
    paddingBottom: 60,
  },
  scrollContainerMobile: {
    padding: 16,
    paddingBottom: 48,
  },
  container: {
    width: "100%",
  },
  headerRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 12,
    marginBottom: 20,
  },
  backBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1,
  },
  backBtnText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    fontWeight: TYPOGRAPHY.weights.semibold,
  },
  screenTitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 26,
    fontWeight: TYPOGRAPHY.weights.bold,
    flexShrink: 1,
  },
  screenTitleMobile: {
    fontSize: 20,
  },
  layoutRow: {
    flexDirection: "row",
    gap: 28,
  },
  layoutRowMobile: {
    flexDirection: "column",
    gap: 16,
  },
  sidebar: {
    width: 240,
    gap: 6,
  },
  mobileTabBarScroll: {
    flexGrow: 0,
    width: "100%",
  },
  mobileTabBar: {
    flexDirection: "row",
    gap: 8,
    paddingBottom: 4,
  },
  mobileTabBtn: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 8,
    flexShrink: 0,
  },
  sideTabBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 10,
    borderWidth: 1,
  },
  sideTabBtnText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 14,
    fontWeight: TYPOGRAPHY.weights.medium,
  },
  sideTabBtnTextActive: {
    fontWeight: TYPOGRAPHY.weights.bold,
  },
  mainContent: {
    flex: 1,
  },
  card: {
    width: "100%",
    borderRadius: 16,
  },
  cardHeader: {
    marginBottom: 24,
  },
  cardTitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 20,
    fontWeight: TYPOGRAPHY.weights.bold,
    marginBottom: 4,
  },
  cardSubtitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
  },
  msgBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    padding: 12,
    borderRadius: 8,
    borderWidth: 1,
    marginBottom: 20,
  },
  msgText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    flex: 1,
  },
  gridRow: {
    flexDirection: "row",
    gap: 16,
  },
  gridRowStacked: {
    flexDirection: "column",
    gap: 0,
  },
  formGroupHalf: {
    flex: 1,
    marginBottom: 16,
  },
  formGroup: {
    marginBottom: 16,
  },
  label: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    fontWeight: TYPOGRAPHY.weights.medium,
    marginBottom: 6,
  },
  input: {
    height: 44,
    borderRadius: 8,
    borderWidth: 1,
    paddingHorizontal: 12,
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 14,
  },
  dropdownBtn: {
    height: 44,
    borderRadius: 8,
    borderWidth: 1,
    paddingHorizontal: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  dropdownBtnText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 14,
  },
  dropdownList: {
    marginTop: 4,
    borderRadius: 8,
    borderWidth: 1,
    overflow: "hidden",
  },
  dropdownItem: {
    padding: 12,
  },
  dropdownItemText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
  },
  readOnlyRoleBox: {
    padding: 12,
    borderRadius: 8,
    borderWidth: 1,
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  readOnlyRoleText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 14,
    fontWeight: TYPOGRAPHY.weights.semibold,
  },
  readOnlyRoleHint: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
  },
  saveBtn: {
    height: 44,
    borderRadius: 8,
    justifyContent: "center",
    alignItems: "center",
    marginTop: 12,
    maxWidth: 220,
  },
  saveBtnText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 14,
    fontWeight: TYPOGRAPHY.weights.semibold,
    color: COLORS.neutral.white,
  },
  strengthText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    marginTop: 4,
  },
  switchRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    paddingVertical: 18,
    borderBottomWidth: 1,
  },
  switchTextWrap: {
    flex: 1,
    minWidth: 180,
  },
  switchTitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 15,
    fontWeight: TYPOGRAPHY.weights.semibold,
  },
  switchDesc: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    marginTop: 2,
  },
  supportList: {
    gap: 16,
  },
  supportItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 16,
    padding: 20,
    borderRadius: 12,
    borderWidth: 1,
  },
  supportText: {
    flex: 1,
  },
  supportTitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 15,
    fontWeight: TYPOGRAPHY.weights.semibold,
  },
  supportDesc: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    marginTop: 2,
  },
});
