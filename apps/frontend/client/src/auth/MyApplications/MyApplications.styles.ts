import { StyleSheet, Platform } from "react-native";
import { COLORS, SPACING, TYPOGRAPHY } from "@edge/ui";

export const styles = StyleSheet.create({
  // ── Root ──────────────────────────────────────────────────────────────
  rootContainer: {
    flex: 1,
    backgroundColor: "#F8FAFC",
    flexDirection: "column",
  },

  // ── Top Header ────────────────────────────────────────────────────────
  topHeader: {
    height: 64,
    backgroundColor: "#0F2C59",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: SPACING[20],
    zIndex: 100,
    borderBottomWidth: 3,
    borderBottomColor: "#D97706",
    ...Platform.select({
      web: {
        backgroundImage: "linear-gradient(135deg, #0F2C59 0%, #1E3E62 60%, #1E40AF 100%)",
        boxShadow: "0 4px 16px rgba(15, 44, 89, 0.25)",
      },
    }),
  },
  logoWrapper: {
    flexDirection: "row",
    alignItems: "center",
  },
  circularLogo: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: "#FFFFFF",
    borderWidth: 2,
    borderColor: "#F59E0B",
    justifyContent: "center",
    alignItems: "center",
    marginRight: 10,
  },
  brandTitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 17,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: "#FFFFFF",
    letterSpacing: 0.8,
  },
  goldBadgePill: {
    backgroundColor: "rgba(217, 119, 6, 0.25)",
    borderColor: "#F59E0B",
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 8,
    paddingVertical: 2,
    marginLeft: 8,
  },
  goldBadgeText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 10,
    fontWeight: "800",
    color: "#FCD34D",
    letterSpacing: 0.8,
  },
  brandAgencySubtext: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 10,
    color: "rgba(255, 255, 255, 0.75)",
    letterSpacing: 0.3,
    marginTop: 1,
  },
  brandSubtitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    fontWeight: TYPOGRAPHY.weights.medium,
    color: "rgba(255, 255, 255, 0.7)",
    marginLeft: 6,
    borderLeftWidth: 1,
    borderLeftColor: "rgba(255, 255, 255, 0.3)",
    paddingLeft: 6,
  },
  headerRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  headerUserName: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    color: "rgba(255, 255, 255, 0.9)",
    fontWeight: TYPOGRAPHY.weights.semibold,
  },
  topLogoutBtn: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: "rgba(255,255,255,0.12)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.2)",
  },
  topLogoutText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    color: COLORS.neutral.white,
    fontWeight: TYPOGRAPHY.weights.semibold,
  },

  // ── Main Layout (Left Sidebar + Content) ─────────────────────────────
  mainLayout: {
    flex: 1,
    flexDirection: "row",
  },

  // ── Left Sidebar Panel ────────────────────────────────────────────────
  sidebar: {
    width: 210,
    backgroundColor: "#FAFAFC",
    borderRightWidth: 1,
    borderRightColor: "#E2E8F0",
    paddingTop: SPACING[20],
    position: "relative",
    zIndex: 10,
  },
  sidebarCollapsed: {
    width: 64,
    overflow: "visible",
  },
  collapseToggle: {
    position: "absolute",
    right: -12,
    top: 20,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: COLORS.neutral.white,
    borderWidth: 1,
    borderColor: "#CBD5E1",
    justifyContent: "center",
    alignItems: "center",
    zIndex: 20,
    ...Platform.select({
      web: {
        cursor: "pointer",
        boxShadow: "0 1px 3px rgba(0,0,0,0.1)",
      },
    }),
  },
  sidebarItems: {
    flexDirection: "column",
    paddingHorizontal: 10,
    gap: 8,
  },
  sidebarItem: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: 10,
    ...Platform.select({ web: { cursor: "pointer" } }),
  },
  sidebarItemActive: {
    backgroundColor: "#0F2C59",
    borderLeftWidth: 4,
    borderLeftColor: "#F59E0B",
    ...Platform.select({
      web: {
        boxShadow: "0 4px 12px rgba(15, 44, 89, 0.18)",
      },
    }),
  },
  sidebarItemText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 14,
    fontWeight: TYPOGRAPHY.weights.medium,
    color: "#475569",
    marginLeft: 12,
  },
  sidebarItemTextActive: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 14,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: "#FFFFFF",
    marginLeft: 12,
  },

  // ── Content Column ────────────────────────────────────────────────────
  contentColumn: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: SPACING[16],
    paddingTop: SPACING[16],
    paddingBottom: 40,
    width: "100%",
    maxWidth: 1200,
    alignSelf: "center",
  },

  // Hero Section
  heroHeader: {
    marginBottom: SPACING[20],
  },
  heroTitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 24,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: "#0F2C59",
    letterSpacing: -0.3,
  },
  heroSubtitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    color: "#64748B",
    marginTop: 4,
  },

  // Stats Grid
  statsGrid: {
    flexDirection: "row",
    gap: 16,
    marginBottom: SPACING[20],
    flexWrap: "wrap",
  },
  statCard: {
    flex: 1,
    minWidth: 140,
    backgroundColor: "#FFFFFF",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    padding: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    ...Platform.select({
      web: { boxShadow: "0 1px 3px rgba(0,0,0,0.04)" },
    }),
  },
  statIconWrap: {
    width: 40,
    height: 40,
    borderRadius: 10,
    justifyContent: "center",
    alignItems: "center",
  },
  statContent: {
    flex: 1,
  },
  statLabel: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 10,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: "#64748B",
    letterSpacing: 0.5,
  },
  statValue: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 22,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: "#0F172A",
  },
  statSubtext: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    color: "#94A3B8",
  },

  // Dropdown Toolbar Panel
  toolbarPanel: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginBottom: SPACING[20],
    flexWrap: "wrap",
    zIndex: 50,
  },

  searchInputContainer: {
    flex: 1,
    minWidth: 200,
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#FFFFFF",
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    paddingHorizontal: 14,
    height: 44,
    ...Platform.select({
      web: {
        boxShadow: "0 1px 3px rgba(15, 23, 42, 0.04)",
      },
    }),
  },
  searchInputContainerFocused: {
    borderColor: "#2563EB",
    backgroundColor: "#FFFFFF",
    ...Platform.select({
      web: {
        boxShadow:
          "0 0 0 3px rgba(37, 99, 235, 0.12), 0 1px 2px rgba(0, 0, 0, 0.05)",
      },
    }),
  },
  searchInputContainerActive: {
    borderColor: "#3B82F6",
  },
  searchIcon: {
    marginRight: 10,
  },
  searchInput: {
    flex: 1,
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 14,
    color: "#0F172A",
    padding: 0,
    ...Platform.select({
      web: {
        outlineWidth: 0,
      },
    }),
  },
  clearSearchBtn: {
    padding: 4,
    borderRadius: 4,
  },

  dropdownsGroup: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    flexWrap: "wrap",
    zIndex: 50,
  },

  dropdownWrap: {
    position: "relative",
    zIndex: 50,
  },
  dropdownTrigger: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#FFFFFF",
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    paddingHorizontal: 14,
    height: 44,
    gap: 8,
    ...Platform.select({
      web: {
        boxShadow: "0 1px 3px rgba(15, 23, 42, 0.04)",
      },
    }),
  },
  dropdownTriggerActive: {
    borderColor: "#2563EB",
    backgroundColor: "#EFF6FF",
  },
  dropdownLabelText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    fontWeight: TYPOGRAPHY.weights.semibold,
    color: "#334155",
  },

  dropdownMenu: {
    position: "absolute",
    top: 46,
    left: 0,
    minWidth: 200,
    maxWidth: 280,
    backgroundColor: "#FFFFFF",
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "#CBD5E1",
    paddingVertical: 4,
    zIndex: 1000,
    ...Platform.select({
      web: {
        boxShadow:
          "0 10px 15px -3px rgba(0, 0, 0, 0.1), 0 4px 6px -2px rgba(0, 0, 0, 0.05)",
      },
    }),
  },
  dropdownMenuRight: {
    left: undefined,
    right: 0,
  },
  dropdownScroll: {
    maxHeight: 220,
  },
  mobileFilterScroll: {
    maxHeight: 260,
  },
  mobileFilterModalCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    width: "100%",
    maxWidth: 360,
    maxHeight: "75%",
    overflow: "hidden",
    ...Platform.select({
      web: {
        boxShadow: "0 20px 25px -5px rgba(0, 0, 0, 0.15)",
      },
    }),
  },
  mobileFilterModalHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: "#E2E8F0",
    backgroundColor: "#F8FAFC",
  },
  mobileFilterModalTitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 14,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: "#0F172A",
  },
  dropdownOption: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  dropdownOptionSelected: {
    backgroundColor: "#EFF6FF",
  },
  dropdownOptionText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    color: "#334155",
  },
  dropdownOptionTextSelected: {
    color: COLORS.brand[700],
    fontWeight: TYPOGRAPHY.weights.bold,
  },

  // Cards List / Grid
  cardsContainer: {
    gap: 16,
  },

  emptyStateCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    padding: SPACING[32],
    alignItems: "center",
    justifyContent: "center",
  },
  emptyStateTitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 16,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: "#0F172A",
    marginTop: 12,
  },
  emptyStateSub: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    color: "#64748B",
    marginTop: 4,
  },

  // Pagination
  paginationBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: SPACING[20],
    paddingTop: SPACING[16],
    borderTopWidth: 1,
    borderTopColor: "#E2E8F0",
    flexWrap: "wrap",
    gap: 12,
  },
  paginationSummary: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    color: "#64748B",
  },
  paginationBtns: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  pageNavBtn: {
    width: 32,
    height: 32,
    borderRadius: 6,
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#CBD5E1",
    justifyContent: "center",
    alignItems: "center",
  },
  pageNavBtnDisabled: {
    backgroundColor: "#F1F5F9",
    borderColor: "#E2E8F0",
  },
  pageNumberBtn: {
    width: 32,
    height: 32,
    borderRadius: 6,
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#CBD5E1",
    justifyContent: "center",
    alignItems: "center",
  },
  pageNumberBtnActive: {
    backgroundColor: COLORS.brand[700],
    borderColor: COLORS.brand[700],
  },
  pageNumberBtnText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    fontWeight: TYPOGRAPHY.weights.semibold,
    color: "#334155",
  },
  pageNumberBtnTextActive: {
    color: "#FFFFFF",
  },

  // Toast
  toastContainer: {
    position: "absolute",
    bottom: 24,
    left: 16,
    right: 16,
    maxWidth: 420,
    alignSelf: "center",
    backgroundColor: "#0F172A",
    borderRadius: 10,
    paddingHorizontal: 16,
    paddingVertical: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    zIndex: 2000,
    ...Platform.select({
      web: { boxShadow: "0 10px 15px -3px rgba(0,0,0,0.2)" },
    }),
  },
  toastText: {
    flex: 1,
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    color: "#FFFFFF",
    fontWeight: TYPOGRAPHY.weights.medium,
  },
  profileAvatarBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 20,
    backgroundColor: "rgba(37, 99, 235, 0.08)",
  },
  avatarCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: "#2563EB",
    justifyContent: "center",
    alignItems: "center",
  },
  avatarText: {
    color: "#FFFFFF",
    fontSize: 14,
    fontWeight: "bold",
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(15, 23, 42, 0.4)",
    justifyContent: "center",
    alignItems: "center",
    padding: 20,
  },
  profileCard: {
    backgroundColor: "#FFFFFF",
    borderColor: "rgba(226, 232, 240, 0.8)",
    borderWidth: 1,
    borderRadius: 20,
    width: "100%",
    maxWidth: 420,
    padding: 32,
    position: "relative",
    overflow: "hidden",
    ...Platform.select({
      web: {
        boxShadow: "0 20px 25px -5px rgba(0, 0, 0, 0.1), 0 10px 10px -5px rgba(0, 0, 0, 0.04)",
      },
    }),
  },
  profileAccentLine: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    height: 4,
    backgroundColor: "#2563eb",
  },
  profileHeader: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 24,
    gap: 16,
  },
  profileIconContainer: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: "#eff6ff",
    justifyContent: "center",
    alignItems: "center",
  },
  profileTitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 20,
    fontWeight: TYPOGRAPHY.weights.bold,
    color: "#0f172a",
    flex: 1,
  },
  profileDetails: {
    flexDirection: "column",
    gap: 16,
    marginBottom: 28,
  },
  profileDetailRow: {
    flexDirection: "column",
    gap: 4,
    borderBottomWidth: 1,
    borderBottomColor: "#F1F5F9",
    paddingBottom: 10,
  },
  profileDetailLabel: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    color: "#64748b",
    fontWeight: TYPOGRAPHY.weights.medium,
  },
  profileDetailValue: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 14,
    color: "#334155",
    fontWeight: TYPOGRAPHY.weights.semibold,
  },
  profileCloseButton: {
    height: 46,
    borderRadius: 8,
    backgroundColor: "#1d4ed8",
    alignItems: "center",
    justifyContent: "center",
    ...Platform.select({
      web: {
        cursor: "pointer",
      },
    }),
  },
  profileCloseButtonText: {
    color: "#FFFFFF",
    fontWeight: TYPOGRAPHY.weights.semibold,
    fontSize: 14,
  },
});
