import { type ParamListBase, type RouteProp } from "@edge/ui";
import { DashboardScreen } from "../../features/dashboard/screens/DashboardScreen";
import { EmployeesScreen } from "../../features/employees/screens/EmployeesScreen";
import { UsersScreen } from "../../features/users/screens/UsersScreen";
import { SettingsScreen } from "../../features/settings/screens/SettingsScreen";
import { AdminSettingsScreen } from "../../features/settings/screens/AdminSettingsScreen";
import { RolesPermissionScreen } from "../../features/roles-permission/screens/RolesPermissionScreen";
import { FeedbackScreen } from "../../features/feedback/screens/FeedbackScreen";
import { FormBuilderScreen } from "../../features/form-builder/screens/FormBuilderScreen";
import { AnnouncementsScreen } from "../../features/announcements/screens/AnnouncementsScreen";
import { AuditLogsScreen } from "../../features/audit-logs/screens/AuditLogsScreen";
import { ActivitiesScreen } from "../../features/queue/screens/ActivitiesScreen";
import { LicenseVerificationScreen } from "../../features/verification/screens/LicenseVerificationScreen";
import { LegacyImportScreen } from "../../features/legacy-import/screens/LegacyImportScreen";
import { ScheduleScreen } from "../../features/schedule/screens/ScheduleScreen";
import { ReportsScreen } from "../../features/reports/screens/ReportsScreen";
import { ReceiptManagementScreen } from "../../features/receipts/screens/ReceiptManagementScreen";
import { ChatScreen } from "../../features/chat/screens/ChatScreen";
import { MeetScreen } from "../../features/meet/screens/MeetScreen";
import { PlaceholderScreen } from "../stacks/PlaceholderScreen";

// We keep these direct references for the route config.
// Wrapping in AppLayout will be handled by a Layout HOC or at the root component level.

export const authRoutes = {
  Dashboard: {
    screen: DashboardScreen,
    path: "dashboard",
    options: { title: "Dashboard" },
  },
  Feedback: {
    screen: FeedbackScreen,
    path: "feedback",
    options: { title: "User Feedback" },
  },
  FormBuilder: {
    screen: FormBuilderScreen,
    path: "form-builder",
    options: { title: "Form Builder" },
  },
  Announcements: {
    screen: AnnouncementsScreen,
    path: "announcements",
    options: { title: "Announcements" },
  },
  AuditLogs: {
    screen: AuditLogsScreen,
    path: "audit-logs",
    options: { title: "Audit Logs" },
  },
  Activities: {
    screen: ActivitiesScreen,
    path: "activities",
    options: { title: "Activities" },
  },
  LicenseVerification: {
    screen: LicenseVerificationScreen,
    path: "verify-document",
    options: { title: "Verify Document" },
  },
  LegacyImport: {
    screen: LegacyImportScreen,
    path: "legacy-import",
    options: { title: "Legacy Import" },
  },
  Chat: {
    screen: ChatScreen,
    path: "chat",
    options: { title: "Chat" },
  },
  Meet: {
    screen: MeetScreen,
    path: "meet",
    options: { title: "Meet" },
  },
  Reports: {
    screen: ReportsScreen,
    path: "reports",
    options: { title: "Reports" },
  },
  ReceiptManagement: {
    screen: ReceiptManagementScreen,
    path: "receipt-management",
    options: { title: "Receipt Management" },
  },
  RolesPermission: {
    screen: RolesPermissionScreen,
    path: "roles-permissions",
    options: { title: "Roles & Permission" },
  },
  Schedule: {
    screen: ScheduleScreen,
    path: "schedule",
    options: { title: "Schedule" },
  },
  Employees: {
    screen: EmployeesScreen,
    path: "employees",
    options: { title: "Employees" },
  },
  Users: {
    screen: UsersScreen,
    path: "users",
    options: { title: "Users" },
  },
  Settings: {
    screen: AdminSettingsScreen,
    path: "settings",
    options: { title: "Settings" },
  },
  AccountSettings: {
    screen: SettingsScreen,
    path: "account-settings",
    options: { title: "Account Settings" },
  },
};
