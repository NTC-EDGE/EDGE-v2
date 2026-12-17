"use client";

import React, { useState, useMemo, useEffect } from "react";
import Link from "next/link";
import {
  Users,
  UserPlus,
  UserMinus,
  Mail,
  ShieldCheck,
  Building,
  Edit2,
  Trash2,
  Loader2,
  Eye,
  UserCheck,
  Key,
  EyeOff,
  Search,
  Clock,
  AlertTriangle,
  CheckCircle2,
  Copy,
  Check,
  Send,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { ActionMenu, ActionMenuItem } from "@/components/ui/action-menu";
import { SearchableSelect, SelectOption } from "@/components/ui/searchable-select";
import { showToast, getErrorMessage } from "@/components/ui/toast-notification";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Tenant,
  TenantMember,
  Role,
  FieldOffice,
  User,
  VacateTenantMemberPositionCommand,
  FillVacantPositionCommand,
  usePublicSystemConfig,
} from "@edge/api";
import { useTenantMemberService } from "@/services/tenantMemberService";
import { useFieldOfficeService } from "@/services/fieldOfficeService";
import { useRoleService } from "@/services/roleService";
import { useUserService } from "@/services/userService";
import { useAdminScope } from "@/lib/admin-scope-context";
import { VacatePositionModal } from "./VacatePositionModal";
import { FillVacantPositionModal } from "./FillVacantPositionModal";
import { ChangeUserPasswordModal, ChangePasswordTargetUser } from "@/components/users/ChangeUserPasswordModal";

interface MembersTabProps {
  currentTenant: Tenant;
  fieldOfficesList: FieldOffice[];
  showToast?: (msg: string) => void;
}

interface NewEmployeeFormData {
  email: string;
  firstName: string;
  lastName: string;
  middleName: string;
  suffix: string;
  contactNumber: string;
  roleId: string;
  fieldOfficeId: string;
  jobTitle: string;
  level: string;
  division: string;
  position: string;
  designation: string;
  provisioningMethod: "email" | "manual";
  password: string;
  confirmPassword: string;
  sendWelcomeEmail: boolean;
  redirectUrl: string;
}

interface ProvisioningSummaryState {
  title: string;
  fullName: string;
  email: string;
  emailSent: boolean;
  emailMessage: string;
  temporaryPassword: string | null;
  portalUrl: string | null;
}

function isLocalhostUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname.toLowerCase();
    return host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "0.0.0.0";
  } catch {
    return false;
  }
}

function computeDefaultInvitationRedirectUrl(configuredInternalBaseUrl: string | undefined): string {
  const currentOrigin =
    typeof window !== "undefined" && typeof window.location?.origin === "string"
      ? window.location.origin
      : "";
  const envInternalUrl = (process.env.NEXT_PUBLIC_INTERNAL_APP_URL ?? "").trim();
  const candidateInternal =
    envInternalUrl.length > 0 ? envInternalUrl : (configuredInternalBaseUrl ?? "").trim();

  if (candidateInternal.length > 0) {
    try {
      const parsed = new URL(candidateInternal);
      const isHttp = parsed.protocol === "http:" || parsed.protocol === "https:";
      const candidateIsLocal = isLocalhostUrl(candidateInternal);
      const currentIsNonLocal = currentOrigin.length > 0 && !isLocalhostUrl(currentOrigin);

      if (isHttp && (!candidateIsLocal || !currentIsNonLocal)) {
        const cleanBase = candidateInternal.replace(/\/+$/, "");
        return parsed.pathname === "/" || parsed.pathname === ""
          ? `${cleanBase}/internal/login`
          : cleanBase;
      }
    } catch {
      // Fall through and let backend resolve INTERNAL_PORTAL_BASE_URL
    }
  }

  // Never fall back to the Admin portal origin (/sign-in) for internal regional staff.
  return "";
}

function isRecord(val: unknown): val is Record<string, unknown> {
  return typeof val === "object" && val !== null;
}

function isUser(val: unknown): val is User {
  return isRecord(val) && typeof val.id === "string";
}

function extractUsers(response: unknown): User[] {
  if (Array.isArray(response)) {
    return response.filter(isUser);
  }
  if (isRecord(response)) {
    if (Array.isArray(response.data)) {
      return response.data.filter(isUser);
    }
    if (Array.isArray(response.items)) {
      return response.items.filter(isUser);
    }
  }
  return [];
}

export function MembersTab({ currentTenant, fieldOfficesList }: MembersTabProps) {
  const tenantId = currentTenant.id;
  const { canManageTenantMembers, isSuperAdmin, isSystemAdmin, currentUser } = useAdminScope();
  const canDeleteAccounts = isSuperAdmin || isSystemAdmin;
  const {
    useTenantMembers,
    useMemberDetails,
    assignUserToTenant,
    updateMemberDetails,
    removeUserFromTenant,
    vacateMemberPosition,
    fillVacantPosition,
  } = useTenantMemberService();
  const { useFieldOffices } = useFieldOfficeService();
  const { useRoles } = useRoleService();
  const { useUsers, createUser, deleteUser, resendOnboardingEmail, changeUserEmail } = useUserService();
  const { config: publicSystemConfig } = usePublicSystemConfig({ revalidateOnFocus: false });

  const defaultInvitationRedirectUrl = useMemo(
    () => computeDefaultInvitationRedirectUrl(publicSystemConfig.internalPortalBaseUrl),
    [publicSystemConfig.internalPortalBaseUrl]
  );

  const [isAddEmployeeOpen, setIsAddEmployeeOpen] = useState(false);
  const [addMode, setAddMode] = useState<"create" | "assign">("create");
  const [isEditMemberOpen, setIsEditMemberOpen] = useState(false);
  const [isRemoveMemberOpen, setIsRemoveMemberOpen] = useState(false);
  const [isDeleteAccountOpen, setIsDeleteAccountOpen] = useState(false);
  const [isChangeEmailOpen, setIsChangeEmailOpen] = useState(false);
  const [changeEmailValue, setChangeEmailValue] = useState("");
  const [changeEmailConfirm, setChangeEmailConfirm] = useState("");
  const [changeEmailTempPassword, setChangeEmailTempPassword] = useState<string | null>(null);
  const [changeEmailUpdatedTo, setChangeEmailUpdatedTo] = useState<string | null>(null);
  const [isViewMemberOpen, setIsViewMemberOpen] = useState(false);
  const [isVacateModalOpen, setIsVacateModalOpen] = useState(false);
  const [isFillModalOpen, setIsFillModalOpen] = useState(false);
  const [statusFilter, setStatusFilter] = useState<"all" | "occupied" | "vacant">("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [selectedMember, setSelectedMember] = useState<TenantMember | null>(null);
  const [viewingMemberId, setViewingMemberId] = useState<string | null>(null);
  const [provisioningSummary, setProvisioningSummary] = useState<ProvisioningSummaryState | null>(null);
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [resendingUserId, setResendingUserId] = useState<string | null>(null);

  const isFormOpen = isAddEmployeeOpen || isEditMemberOpen || isVacateModalOpen || isFillModalOpen;
  const isAssignMode = (isAddEmployeeOpen && addMode === "assign") || isFillModalOpen;

  const { data: fetchedMembers, mutate: mutateMembers, isLoading: loadingMembers } = useTenantMembers(tenantId, true);
  const { data: fetchedRoles, isLoading: loadingRoles } = useRoles(isFormOpen ? tenantId : null);
  const { data: allUsers, isLoading: loadingUsers } = useUsers(isAssignMode);
  const rolesList: Role[] = fetchedRoles ?? [];

  const {
    data: localFieldOffices,
    mutate: mutateFieldOffices,
    isLoading: loadingFieldOffices,
  } = useFieldOffices(isFormOpen ? tenantId : null);
  const activeFieldOfficesList = localFieldOffices ?? fieldOfficesList ?? [];
  const hasFieldOffices = activeFieldOfficesList.length > 0;

  const { data: memberDetails, isLoading: loadingMemberDetails } = useMemberDetails(
    tenantId,
    viewingMemberId
  );

  const handleOpenViewMember = (member: TenantMember) => {
    setViewingMemberId(member.id);
    setIsViewMemberOpen(true);
  };

  // Form state for creating a new employee account (with automatic tenant membership)
  const [newEmployeeData, setNewEmployeeData] = useState<NewEmployeeFormData>({
    email: "",
    firstName: "",
    lastName: "",
    middleName: "",
    suffix: "",
    contactNumber: "",
    roleId: "",
    fieldOfficeId: "",
    jobTitle: "",
    level: "",
    division: "",
    position: "",
    designation: "",
    provisioningMethod: "email",
    password: "",
    confirmPassword: "",
    sendWelcomeEmail: true,
    redirectUrl: "",
  });

  // Form state for assigning an existing user or editing an existing member
  const [memberFormData, setMemberFormData] = useState({
    userId: "",
    roleId: "",
    fieldOfficeId: "",
    jobTitle: "",
    level: "",
    division: "",
    position: "",
    designation: "",
  });

  const tenantMembersList: TenantMember[] = fetchedMembers ?? [];
  const occupiedMembers = useMemo(
    () => tenantMembersList.filter((m) => !m.isVacant && m.userId !== null),
    [tenantMembersList]
  );
  const vacantSeats = useMemo(
    () => tenantMembersList.filter((m) => Boolean(m.isVacant) || m.userId === null),
    [tenantMembersList]
  );
  const filteredMembers = useMemo(() => {
    const base =
      statusFilter === "occupied"
        ? occupiedMembers
        : statusFilter === "vacant"
          ? vacantSeats
          : tenantMembersList;
    const q = searchQuery.trim().toLowerCase();
    if (q.length === 0) return base;
    return base.filter((m) => {
      const fullName = `${m.userFirstName} ${m.userLastName}`.toLowerCase();
      return (
        fullName.includes(q) ||
        (m.userEmail || "").toLowerCase().includes(q) ||
        (m.position || "").toLowerCase().includes(q) ||
        (m.division || "").toLowerCase().includes(q) ||
        (m.roleName || "").toLowerCase().includes(q) ||
        (m.previousOccupantName || "").toLowerCase().includes(q) ||
        (m.fieldOfficeName || "").toLowerCase().includes(q)
      );
    });
  }, [tenantMembersList, occupiedMembers, vacantSeats, statusFilter, searchQuery]);
  const userList: User[] = useMemo(() => extractUsers(allUsers), [allUsers]);

  // Form options
  const userOptions: SelectOption[] = useMemo(() => {
    return userList.map((u) => {
      const isAlreadyMember = occupiedMembers.some((tm) => tm.userId === u.id);
      const fullName = `${u.firstName || ""} ${u.lastName || ""}`.trim() || "Platform User";
      return {
        value: u.id,
        label: `${fullName} (${u.email || "No email"})`,
        description: u.email ? `Email: ${u.email}` : `User ID: ${u.id.substring(0, 8)}...`,
        badge: isAlreadyMember ? "Assigned" : undefined,
        disabled: isAlreadyMember,
      };
    });
  }, [userList, tenantMembersList]);

  const roleOptions: SelectOption[] = useMemo(() => {
    return rolesList.map((r) => ({
      value: r.id,
      label: r.name,
      description: r.description || undefined,
    }));
  }, [rolesList]);

  const fieldOfficeOptions: SelectOption[] = useMemo(() => {
    return (activeFieldOfficesList || []).map((fo) => {
      const details = [fo.provinceName, fo.address].filter(Boolean).join(" • ");
      return {
        value: fo.id,
        label: fo.code ? `${fo.name} (${fo.code})` : fo.name,
        description: details || undefined,
        badge: fo.isActive ? "Active" : "Inactive",
      };
    });
  }, [activeFieldOfficesList]);

  const defaultFieldOfficeId = useMemo(() => {
    const list = activeFieldOfficesList || [];
    const mainOffice = list.find(
      (fo) => fo.category === "Main" || fo.code?.toUpperCase().endsWith("-MAIN")
    );
    return mainOffice?.id ?? list[0]?.id ?? "";
  }, [activeFieldOfficesList]);

  // Sync default roleId once roles are fetched on-demand
  useEffect(() => {
    if (rolesList.length > 0) {
      setNewEmployeeData((prev) => (prev.roleId ? prev : { ...prev, roleId: rolesList[0].id }));
      setMemberFormData((prev) => (prev.roleId ? prev : { ...prev, roleId: rolesList[0].id }));
    }
  }, [rolesList]);

  // Sync default fieldOfficeId once field offices are fetched on-demand
  useEffect(() => {
    if (defaultFieldOfficeId) {
      setNewEmployeeData((prev) => (prev.fieldOfficeId ? prev : { ...prev, fieldOfficeId: defaultFieldOfficeId }));
      setMemberFormData((prev) => (prev.fieldOfficeId ? prev : { ...prev, fieldOfficeId: defaultFieldOfficeId }));
    }
  }, [defaultFieldOfficeId]);

  // Sync default userId once users are fetched in assign mode
  useEffect(() => {
    if (userOptions.length > 0) {
      const firstAvailable = userOptions.find((u) => !u.disabled);
      if (firstAvailable) {
        setMemberFormData((prev) => (prev.userId ? prev : { ...prev, userId: firstAvailable.value }));
      }
    }
  }, [userOptions]);

  const handleOpenAddEmployee = () => {
    const defaultRoleId = rolesList.length > 0 ? rolesList[0].id : "";
    const availableUser = userOptions.find((u) => !u.disabled);

    setAddMode("create");
    setShowPassword(false);

    setNewEmployeeData({
      email: "",
      firstName: "",
      lastName: "",
      middleName: "",
      suffix: "",
      contactNumber: "",
      roleId: defaultRoleId,
      fieldOfficeId: defaultFieldOfficeId,
      jobTitle: "",
      level: "",
      division: "",
      position: "",
      designation: "",
      provisioningMethod: "email",
      password: "",
      confirmPassword: "",
      sendWelcomeEmail: true,
      redirectUrl: defaultInvitationRedirectUrl,
    });

    setMemberFormData({
      userId: availableUser ? availableUser.value : "",
      roleId: defaultRoleId,
      fieldOfficeId: defaultFieldOfficeId,
      jobTitle: "",
      level: "",
      division: "",
      position: "",
      designation: "",
    });

    setIsAddEmployeeOpen(true);
  };

  const handleOpenEditMember = (member: TenantMember) => {
    setSelectedMember(member);
    setMemberFormData({
      userId: member.userId ?? "",
      roleId: member.roleId,
      fieldOfficeId: member.fieldOfficeId ?? defaultFieldOfficeId,
      jobTitle: member.jobTitle ?? "",
      level: member.level ?? "",
      division: member.division ?? "",
      position: member.position ?? "",
      designation: member.designation ?? "",
    });
    setIsEditMemberOpen(true);
  };

  const handleOpenRemoveMember = (member: TenantMember) => {
    setSelectedMember(member);
    setIsRemoveMemberOpen(true);
  };

  const handleOpenChangeEmail = (member: TenantMember) => {
    setSelectedMember(member);
    setChangeEmailValue("");
    setChangeEmailConfirm("");
    setChangeEmailTempPassword(null);
    setChangeEmailUpdatedTo(null);
    setIsChangeEmailOpen(true);
  };

  const handleChangeEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedMember === null || !selectedMember.userId) return;

    const trimmed = changeEmailValue.trim();
    const confirmTrimmed = changeEmailConfirm.trim();
    if (!trimmed || !trimmed.includes("@") || !trimmed.includes(".")) {
      showToast.error("Enter a valid email address.");
      return;
    }
    if (trimmed.toLowerCase() !== confirmTrimmed.toLowerCase()) {
      showToast.error("Email addresses do not match.");
      return;
    }
    if (
      selectedMember.userEmail &&
      trimmed.toLowerCase() === selectedMember.userEmail.trim().toLowerCase()
    ) {
      showToast.error("New email must be different from the current email.");
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await changeUserEmail(selectedMember.userId, trimmed);
      await mutateMembers();
      const resolvedEmail = result.email || trimmed;

      if (result.passwordProvisioned && result.temporaryPassword) {
        setChangeEmailUpdatedTo(resolvedEmail);
        setChangeEmailTempPassword(result.temporaryPassword);
        showToast.success(`Login email updated to ${resolvedEmail}. Copy the temporary password below.`);
      } else {
        setIsChangeEmailOpen(false);
        showToast.success(`Login email updated to ${resolvedEmail}.`);
      }
    } catch (err: unknown) {
      showToast.error(getErrorMessage(err, "Failed to change login email."));
    } finally {
      setIsSubmitting(false);
    }
  };

  const [passwordTargetMember, setPasswordTargetMember] = useState<ChangePasswordTargetUser | null>(null);

  const isMemberCurrentUser = (member: TenantMember): boolean => {
    if (!member.userId || currentUser === null) return false;
    const memberEmail = (member.userEmail ?? "").toLowerCase();
    return (
      member.userId === currentUser.id ||
      (memberEmail.length > 0 && memberEmail === currentUser.email.toLowerCase())
    );
  };

  const handleOpenChangePassword = (member: TenantMember) => {
    if (!member.userId) return;
    const fullName = `${member.userFirstName ?? ""} ${member.userLastName ?? ""}`.trim() || member.userEmail;
    setPasswordTargetMember({
      id: member.userId,
      name: fullName,
      email: member.userEmail,
    });
  };

  const canDeleteMemberAccount = (member: TenantMember): boolean => {
    if (!canDeleteAccounts || !member.userId) return false;
    const memberEmail = (member.userEmail ?? "").toLowerCase();
    if (memberEmail === "superadmin@ntcedge.com") return false;
    if (currentUser !== null) {
      if (member.userId === currentUser.id) return false;
      if (memberEmail.length > 0 && memberEmail === currentUser.email.toLowerCase()) return false;
    }
    return true;
  };

  const handleOpenDeleteAccount = (member: TenantMember) => {
    setSelectedMember(member);
    setIsDeleteAccountOpen(true);
  };

  const handleDeleteAccountConfirm = async () => {
    if (selectedMember === null || !selectedMember.userId) return;
    setIsSubmitting(true);
    try {
      await deleteUser(selectedMember.userId);
      await mutateMembers();
      await mutateFieldOffices();
      setIsDeleteAccountOpen(false);
      const displayName = `${selectedMember.userFirstName ?? ""} ${selectedMember.userLastName ?? ""}`.trim() || selectedMember.userEmail;
      showToast.success(`Account deleted for ${displayName}.`);
    } catch (err: unknown) {
      showToast.error(getErrorMessage(err, "Failed to delete user account."));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleOpenVacatePosition = (member: TenantMember) => {
    setSelectedMember(member);
    setIsVacateModalOpen(true);
  };

  const handleOpenFillPosition = (member: TenantMember) => {
    setSelectedMember(member);
    setIsFillModalOpen(true);
  };

  const handleAddEmployeeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (addMode === "create") {
      // 1. Validation for New Account Creation
      if (!newEmployeeData.email.trim() || !newEmployeeData.firstName.trim() || !newEmployeeData.lastName.trim()) {
        showToast.error("Email address, first name, and last name are required.");
        return;
      }
      if (!newEmployeeData.roleId) {
        showToast.error("Please select a security role for the employee.");
        return;
      }
      const resolvedFieldOfficeId = newEmployeeData.fieldOfficeId || defaultFieldOfficeId;
      if (hasFieldOffices && !resolvedFieldOfficeId) {
        showToast.error("Please select a field office for the employee.");
        return;
      }
      if (!newEmployeeData.division.trim() || !newEmployeeData.position.trim()) {
        showToast.error("Division and position are required.");
        return;
      }

      const matchedRole = rolesList.find((r) => r.id === newEmployeeData.roleId);
      const isEmailInvitation = newEmployeeData.provisioningMethod === "email";
      const rawManualPassword = newEmployeeData.password.trim();
      if (!isEmailInvitation && rawManualPassword.length > 0) {
        if (rawManualPassword.length < 8) {
          showToast.error("Password must be at least 8 characters long.");
          return;
        }
        if (rawManualPassword !== newEmployeeData.confirmPassword.trim()) {
          showToast.error("Passwords do not match.");
          return;
        }
      }

      const manualPassword =
        !isEmailInvitation && rawManualPassword.length > 0 ? rawManualPassword : undefined;
      const resolvedRedirect =
        newEmployeeData.redirectUrl.trim() || defaultInvitationRedirectUrl || undefined;

      setIsSubmitting(true);
      try {
        const created = await createUser({
          email: newEmployeeData.email.trim().toLowerCase(),
          firstName: newEmployeeData.firstName.trim(),
          lastName: newEmployeeData.lastName.trim(),
          middleName: newEmployeeData.middleName.trim() || undefined,
          suffix: newEmployeeData.suffix.trim() || undefined,
          contactNumber: newEmployeeData.contactNumber.trim() || undefined,
          roleKey: matchedRole?.key || "evaluator",
          roleId: newEmployeeData.roleId,
          tenantId: tenantId,
          fieldOfficeId: resolvedFieldOfficeId || undefined,
          jobTitle: newEmployeeData.jobTitle.trim() || undefined,
          level: newEmployeeData.level.trim() || undefined,
          division: newEmployeeData.division.trim(),
          position: newEmployeeData.position.trim(),
          designation: newEmployeeData.designation.trim() || undefined,
          sendInvitation: isEmailInvitation,
          sendWelcomeEmail: isEmailInvitation ? true : newEmployeeData.sendWelcomeEmail,
          password: manualPassword,
          redirectUrl: resolvedRedirect,
        });

        await mutateMembers();
        await mutateFieldOffices();
        setIsAddEmployeeOpen(false);

        const fullName = `${newEmployeeData.firstName} ${newEmployeeData.lastName}`.trim();
        const emailSent = created.welcomeEmailSent === true || created.invitationSent === true;
        const tempPwd =
          typeof created.temporaryPassword === "string" && created.temporaryPassword.length > 0
            ? created.temporaryPassword
            : null;
        const emailMsg =
          typeof created.emailDeliveryMessage === "string" && created.emailDeliveryMessage.trim().length > 0
            ? created.emailDeliveryMessage
            : emailSent
              ? `Onboarding email delivered to ${created.email}.`
              : "Onboarding email could not be delivered. Check System Configuration > Email.";

        setProvisioningSummary({
          title: "Account Created",
          fullName,
          email: created.email,
          emailSent,
          emailMessage: emailMsg,
          temporaryPassword: tempPwd,
          portalUrl: created.resolvedRedirectUrl ?? resolvedRedirect ?? null,
        });

        if (emailSent) {
          showToast.success(`Account created for ${fullName}. Onboarding email sent.`);
        } else if (isEmailInvitation || newEmployeeData.sendWelcomeEmail) {
          showToast.error(`Account created for ${fullName}, but email delivery failed. Copy the credentials from the dialog.`);
        } else {
          showToast.success(`Account created for ${fullName} and assigned to ${currentTenant.name}.`);
        }
      } catch (err: unknown) {
        showToast.error(getErrorMessage(err, "Failed to create employee account."));
      } finally {
        setIsSubmitting(false);
      }
    } else {
      // 2. Assigning Existing User Account
      if (!memberFormData.userId || !memberFormData.roleId) {
        showToast.error("Please select a user account and security role.");
        return;
      }
      const resolvedFieldOfficeId = memberFormData.fieldOfficeId || defaultFieldOfficeId;
      if (hasFieldOffices && !resolvedFieldOfficeId) {
        showToast.error("Please select a field office for the employee.");
        return;
      }

      setIsSubmitting(true);
      try {
        await assignUserToTenant(tenantId, {
          tenantId: tenantId,
          userId: memberFormData.userId,
          roleId: memberFormData.roleId,
          fieldOfficeId: resolvedFieldOfficeId || null,
          jobTitle: memberFormData.jobTitle || null,
          level: memberFormData.level || null,
          division: memberFormData.division,
          position: memberFormData.position,
          designation: memberFormData.designation || null,
        });
        await mutateMembers();
        await mutateFieldOffices();
        setIsAddEmployeeOpen(false);
        showToast.success("Employee assigned to tenant branch successfully!");
      } catch (err: unknown) {
        showToast.error(getErrorMessage(err, "Failed to assign employee to tenant."));
      } finally {
        setIsSubmitting(false);
      }
    }
  };

  const handleEditMemberSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedMember === null) return;

    const resolvedFieldOfficeId = memberFormData.fieldOfficeId || defaultFieldOfficeId;
    if (hasFieldOffices && !resolvedFieldOfficeId) {
      showToast.error("Please select a field office for the employee.");
      return;
    }

    setIsSubmitting(true);
    try {
      await updateMemberDetails(tenantId, selectedMember.id, {
        memberId: selectedMember.id,
        tenantId: tenantId,
        roleId: memberFormData.roleId,
        fieldOfficeId: resolvedFieldOfficeId || null,
        jobTitle: memberFormData.jobTitle || null,
        level: memberFormData.level || null,
        division: memberFormData.division,
        position: memberFormData.position,
        designation: memberFormData.designation || null,
      });
      await mutateMembers();
      setIsEditMemberOpen(false);
      showToast.success("Employee details updated successfully.");
    } catch (err: unknown) {
      showToast.error(getErrorMessage(err, "Failed to update employee details."));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRemoveMemberConfirm = async () => {
    if (selectedMember === null) return;

    setIsSubmitting(true);
    try {
      await removeUserFromTenant(tenantId, selectedMember.id);
      await mutateMembers();
      setIsRemoveMemberOpen(false);
      showToast.success(
        selectedMember.isVacant
          ? "Vacant position removed successfully."
          : "Employee unassigned from tenant successfully."
      );
    } catch (err: unknown) {
      showToast.error(getErrorMessage(err, "Failed to remove position assignment."));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleVacatePositionConfirm = async (command: VacateTenantMemberPositionCommand) => {
    setIsSubmitting(true);
    try {
      const result = await vacateMemberPosition(tenantId, command.memberId, command);
      await mutateMembers();
      setIsVacateModalOpen(false);
      const clearedNote =
        result.clearedSignatorySlots && result.clearedSignatorySlots.length > 0
          ? ` Cleared signatory: ${result.clearedSignatorySlots.join(", ")}.`
          : "";
      if (result.reassignedPosition) {
        showToast.success(
          `Position "${result.vacatedPosition.position}" is now vacant and employee moved to "${result.reassignedPosition.position}".${clearedNote}`
        );
      } else {
        showToast.success(
          `Position "${result.vacatedPosition.position}" has been marked vacant.${clearedNote}`
        );
      }
    } catch (err: unknown) {
      showToast.error(getErrorMessage(err, "Failed to vacate employee position."));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleFillPositionConfirm = async (command: FillVacantPositionCommand) => {
    setIsSubmitting(true);
    try {
      const result = await fillVacantPosition(tenantId, command.memberId, command);
      await mutateMembers();
      setIsFillModalOpen(false);
      const occupant = `${result.filledPosition.userFirstName} ${result.filledPosition.userLastName}`.trim();
      if (result.vacatedPreviousPosition) {
        showToast.success(
          `${occupant} now occupies "${result.filledPosition.position}". Previous position "${result.vacatedPreviousPosition.position}" is now vacant.`
        );
      } else {
        showToast.success(
          `${occupant} has been assigned to fill "${result.filledPosition.position}".`
        );
      }
    } catch (err: unknown) {
      showToast.error(getErrorMessage(err, "Failed to fill vacant position."));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCopyValue = async (field: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(field);
      setTimeout(() => setCopiedField((prev) => (prev === field ? null : prev)), 2000);
    } catch {
      showToast.error("Unable to copy to clipboard.");
    }
  };

  const handleResendOnboarding = async (member: TenantMember) => {
    if (!member.userId) return;
    setResendingUserId(member.userId);
    try {
      const result = await resendOnboardingEmail(member.userId, {
        tenantId,
        resetTemporaryPassword: true,
        redirectUrl: defaultInvitationRedirectUrl || undefined,
      });

      const fullName = `${member.userFirstName || ""} ${member.userLastName || ""}`.trim() || result.email;
      const delivered = result.succeeded && !result.simulated;
      const detail =
        result.errorDetail && result.errorDetail.trim().length > 0
          ? `${result.message} ${result.errorDetail}`
          : result.message;

      setProvisioningSummary({
        title: "Onboarding Email Status",
        fullName,
        email: result.email,
        emailSent: delivered,
        emailMessage: detail,
        temporaryPassword: result.temporaryPassword ?? null,
        portalUrl: result.resolvedRedirectUrl ?? defaultInvitationRedirectUrl ?? null,
      });

      if (delivered) {
        showToast.success(`Onboarding email resent to ${result.email}.`);
      } else {
        showToast.error("Onboarding email could not be delivered. Copy the temporary password from the dialog.");
      }
    } catch (err: unknown) {
      showToast.error(getErrorMessage(err, "Failed to resend onboarding email."));
    } finally {
      setResendingUserId(null);
    }
  };

  return (
    <div className="space-y-4 min-w-0">
      {!currentTenant.isActive && (
        <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-800 dark:text-amber-200 text-xs flex items-center gap-2.5">
          <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
          <span>
            This regional office is <strong>Inactive</strong>. Activate it so assigned staff can sign in to the Internal Portal.
          </span>
        </div>
      )}

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h3 className="text-base font-bold text-slate-900 dark:text-white">Tenant Employees &amp; Positions</h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Manage active regional employees, vacate positions upon promotion or transfer, and fill open seats.
          </p>
        </div>
        {canManageTenantMembers && (
          <Button
            onClick={handleOpenAddEmployee}
            className="w-full sm:w-auto bg-indigo-600 hover:bg-indigo-500 text-white font-semibold px-4 py-2 rounded-xl text-xs flex items-center justify-center gap-2 shadow-lg shadow-indigo-600/20 shrink-0"
          >
            <UserPlus className="w-4 h-4" />
            <span>Add Employee</span>
          </Button>
        )}
      </div>

      {/* Filter Pills + Search */}
      {tenantMembersList.length > 0 && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 self-start max-w-full">
            <button
              type="button"
              onClick={() => setStatusFilter("all")}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                statusFilter === "all"
                  ? "bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm"
                  : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
              }`}
            >
              All ({tenantMembersList.length})
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter("occupied")}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                statusFilter === "occupied"
                  ? "bg-white dark:bg-slate-800 text-emerald-700 dark:text-emerald-400 shadow-sm"
                  : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
              }`}
            >
              Occupied ({occupiedMembers.length})
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter("vacant")}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all flex items-center gap-1.5 ${
                statusFilter === "vacant"
                  ? "bg-white dark:bg-slate-800 text-amber-700 dark:text-amber-400 shadow-sm"
                  : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
              }`}
            >
              <span>Vacant</span>
              <span
                className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold ${
                  vacantSeats.length > 0
                    ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                    : "bg-slate-200 dark:bg-slate-800 text-slate-500"
                }`}
              >
                {vacantSeats.length}
              </span>
            </button>
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search name, position, role..."
              className="w-full pl-8 pr-3 py-1.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-xs text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>
        </div>
      )}

      {loadingMembers && !fetchedMembers ? (
        <div className="p-12 text-center text-slate-500 dark:text-slate-400 flex flex-col items-center justify-center border border-slate-200 dark:border-slate-800 rounded-2xl bg-slate-50/50 dark:bg-slate-950/40">
          <Loader2 className="w-8 h-8 animate-spin text-indigo-500 mb-3" />
          <span className="text-xs font-semibold">Loading assigned employees...</span>
        </div>
      ) : filteredMembers.length === 0 ? (
        <div className="p-12 text-center flex flex-col items-center justify-center border border-dashed border-slate-300 dark:border-slate-800 rounded-2xl bg-slate-50/50 dark:bg-slate-950/40 min-w-0">
          <div className="w-12 h-12 rounded-2xl bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 flex items-center justify-center mb-3 border border-indigo-500/20 shadow-sm">
            <Users className="w-6 h-6" />
          </div>
          <h4 className="text-sm font-bold text-slate-900 dark:text-white mb-1">
            {statusFilter === "vacant"
              ? "No Vacant Positions"
              : searchQuery.trim().length > 0
                ? "No Matching Positions"
                : "No Employees Assigned"}
          </h4>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm">
            {statusFilter === "vacant"
              ? "All configured positions in this regional tenant office are currently occupied."
              : searchQuery.trim().length > 0
                ? "Try clearing your search filter to view all regional positions."
                : "There are currently no employees assigned to this regional tenant office. Click the button above to create a new employee account."}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 min-w-0">
          {filteredMembers.map((member) => {
            const isSeatVacant = Boolean(member.isVacant) || member.userId === null;
            const roleLabel =
              member.roleName && member.roleName.length > 0
                ? member.roleName
                : member.jobTitle ?? "Employee";

            if (isSeatVacant) {
              return (
                <div
                  key={member.id}
                  className="p-4 rounded-xl bg-amber-50/40 dark:bg-amber-950/20 border-2 border-dashed border-amber-300/90 dark:border-amber-700/60 hover:border-amber-400 dark:hover:border-amber-600 transition-colors space-y-3 shadow-sm min-w-0 overflow-hidden"
                >
                  <div className="flex items-start justify-between gap-2 min-w-0">
                    <div className="flex items-center gap-3 min-w-0 overflow-hidden">
                      <div className="h-10 w-10 sm:h-11 sm:w-11 rounded-full bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-700 dark:text-amber-300 shrink-0">
                        <UserMinus className="w-5 h-5" />
                      </div>
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-1.5">
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-amber-500/20 text-amber-800 dark:text-amber-300 border border-amber-500/30">
                            Vacant
                          </span>
                        </div>
                        <h4 className="text-sm font-bold text-slate-900 dark:text-white truncate">
                          {member.position || roleLabel}
                        </h4>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {roleLabel}
                        </p>
                      </div>
                    </div>

                    <ActionMenu
                      items={[
                        {
                          label: "View Position Details",
                          icon: Eye,
                          onClick: () => handleOpenViewMember(member),
                        },
                        ...(canManageTenantMembers
                          ? [
                              {
                                label: "Fill Position",
                                icon: UserCheck,
                                onClick: () => handleOpenFillPosition(member),
                              },
                              {
                                label: "Edit Position Details",
                                icon: Edit2,
                                onClick: () => handleOpenEditMember(member),
                              },
                              {
                                label: "Remove Vacant Seat",
                                icon: Trash2,
                                onClick: () => handleOpenRemoveMember(member),
                                variant: "destructive" as const,
                              },
                            ]
                          : []),
                      ]}
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2 pt-2 border-t border-amber-200/70 dark:border-amber-800/40 text-xs min-w-0">
                    <div className="min-w-0">
                      <span className="text-[10px] text-slate-500 dark:text-slate-400 uppercase font-bold block truncate">
                        Division
                      </span>
                      <span className="text-slate-800 dark:text-slate-200 font-medium block truncate">
                        {member.division}
                      </span>
                    </div>
                    <div className="min-w-0">
                      <span className="text-[10px] text-slate-500 dark:text-slate-400 uppercase font-bold block truncate">
                        Office Location
                      </span>
                      <span className="text-slate-800 dark:text-slate-200 font-medium flex items-center gap-1 truncate">
                        <Building className="w-3 h-3 text-slate-400 dark:text-slate-500 shrink-0" />
                        <span className="truncate">{member.fieldOfficeName ?? "Headquarters"}</span>
                      </span>
                    </div>
                  </div>

                  <div className="p-2.5 rounded-lg bg-white/80 dark:bg-slate-900/70 border border-amber-200/60 dark:border-amber-800/40 space-y-1 text-[11px]">
                    {member.previousOccupantName && (
                      <p className="text-slate-700 dark:text-slate-300 truncate">
                        Previously: <span className="font-semibold">{member.previousOccupantName}</span>
                      </p>
                    )}
                    <div className="flex items-center justify-between gap-2 text-slate-500 dark:text-slate-400">
                      <span className="truncate font-medium text-amber-800 dark:text-amber-300">
                        {member.vacatedReason ?? "Position Vacated"}
                      </span>
                      {member.vacatedAt && (
                        <span className="flex items-center gap-1 shrink-0 text-[10px]">
                          <Clock className="w-3 h-3" />
                          {new Date(member.vacatedAt).toLocaleDateString()}
                        </span>
                      )}
                    </div>
                    {member.vacatedRemarks && (
                      <p className="text-slate-500 dark:text-slate-400 line-clamp-2 italic">
                        &ldquo;{member.vacatedRemarks}&rdquo;
                      </p>
                    )}
                  </div>

                  {canManageTenantMembers && (
                    <Button
                      type="button"
                      onClick={() => handleOpenFillPosition(member)}
                      className="w-full bg-emerald-600 hover:bg-emerald-500 text-white font-semibold py-1.5 rounded-lg text-xs flex items-center justify-center gap-1.5"
                    >
                      <UserCheck className="w-3.5 h-3.5" />
                      <span>Fill Position</span>
                    </Button>
                  )}
                </div>
              );
            }

            const memberActionItems: ActionMenuItem[] = [
              {
                label: "View Employee Details",
                icon: Eye,
                onClick: () => handleOpenViewMember(member),
              },
            ];
            if (canManageTenantMembers) {
              if (member.userId) {
                memberActionItems.push({
                  label: "Change Login Email",
                  icon: Mail,
                  onClick: () => handleOpenChangeEmail(member),
                });
                if (!isMemberCurrentUser(member)) {
                  memberActionItems.push({
                    label: "Change Password",
                    icon: Key,
                    onClick: () => handleOpenChangePassword(member),
                  });
                }
                memberActionItems.push({
                  label:
                    resendingUserId === member.userId
                      ? "Sending Onboarding Email..."
                      : "Resend Onboarding Email",
                  icon: Send,
                  onClick: () => void handleResendOnboarding(member),
                });
              }
              memberActionItems.push(
                {
                  label: "Edit Employee Details",
                  icon: Edit2,
                  onClick: () => handleOpenEditMember(member),
                },
                {
                  label: "Vacate Position",
                  icon: UserMinus,
                  onClick: () => handleOpenVacatePosition(member),
                },
                {
                  label: "Unassign Employee",
                  icon: Trash2,
                  onClick: () => handleOpenRemoveMember(member),
                  variant: "destructive",
                }
              );
              if (canDeleteMemberAccount(member)) {
                const hasTx = member.hasTransactions === true;
                memberActionItems.push({
                  label: "Delete Account",
                  icon: Trash2,
                  onClick: () => handleOpenDeleteAccount(member),
                  variant: "destructive",
                  disabled: hasTx,
                  title: hasTx ? "Cannot delete — account has existing transactions" : undefined,
                });
              }
            }

            return (
            <div
              key={member.id}
              className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 transition-colors space-y-3 shadow-sm min-w-0 overflow-hidden"
            >
              <div className="flex items-start justify-between gap-2 min-w-0">
                <div className="flex items-center gap-3 min-w-0 overflow-hidden">
                  <div className="h-10 w-10 sm:h-11 sm:w-11 rounded-full bg-gradient-to-tr from-sky-500 to-indigo-600 flex items-center justify-center text-white font-bold text-sm shadow shrink-0">
                    {(member.userFirstName || "U").charAt(0)}{(member.userLastName || "S").charAt(0)}
                  </div>
                  <div className="min-w-0 space-y-0.5">
                    <h4 className="text-sm font-bold text-slate-900 dark:text-white truncate">{member.userFirstName} {member.userLastName}</h4>
                    <p className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1 truncate">
                      <Mail className="w-3 h-3 text-slate-400 dark:text-slate-500 shrink-0" />
                      <span className="truncate">{member.userEmail}</span>
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <span className="hidden sm:inline-flex px-2 py-0.5 rounded-full text-[10px] font-medium bg-sky-500/10 text-sky-700 dark:text-sky-300 border border-sky-500/20 items-center gap-1 shrink-0">
                    <ShieldCheck className="w-3 h-3 text-sky-500 dark:text-sky-400 shrink-0" /> <span className="truncate max-w-[100px]">{roleLabel}</span>
                  </span>

                  <ActionMenu items={memberActionItems} />
                </div>
              </div>

              <div className="sm:hidden">
                <span className="inline-flex px-2 py-0.5 rounded-full text-[10px] font-medium bg-sky-500/10 text-sky-700 dark:text-sky-300 border border-sky-500/20 items-center gap-1">
                  <ShieldCheck className="w-3 h-3 text-sky-500 dark:text-sky-400 shrink-0" /> {roleLabel}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-200 dark:border-slate-800/80 text-xs min-w-0">
                <div className="min-w-0">
                  <span className="text-[10px] text-slate-500 dark:text-slate-400 uppercase font-bold block truncate">Division &amp; Position</span>
                  <span className="text-slate-800 dark:text-slate-300 font-medium block truncate">{member.position}</span>
                  <span className="text-slate-500 dark:text-slate-400 block text-[11px] truncate">{member.division}</span>
                </div>

                <div className="min-w-0">
                  <span className="text-[10px] text-slate-500 dark:text-slate-400 uppercase font-bold block truncate">Office Location</span>
                  <span className="text-slate-800 dark:text-slate-300 font-medium flex items-center gap-1 truncate">
                    <Building className="w-3 h-3 text-slate-400 dark:text-slate-500 shrink-0" />
                    <span className="truncate">{member.fieldOfficeName ?? "Headquarters"}</span>
                  </span>
                </div>
              </div>
            </div>
            );
          })}
        </div>
      )}

      {/* Add / Create Employee Modal */}
      <Dialog open={isAddEmployeeOpen} onOpenChange={setIsAddEmployeeOpen}>
        <DialogContent className="w-[calc(100vw-24px)] sm:w-full sm:max-w-[620px] max-h-[92vh] overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white p-5 sm:p-6">
          <DialogHeader>
            <DialogTitle className="text-xl font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <UserPlus className="w-5 h-5 text-indigo-500 dark:text-indigo-400" />
              {addMode === "create" ? "Create Employee Account" : "Assign Existing Platform User"}
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500 dark:text-slate-400">
              {addMode === "create"
                ? `Create a new staff user account with automatic membership in ${currentTenant.name}.`
                : `Select an existing platform user account and configure their deployment in ${currentTenant.name}.`}
            </DialogDescription>
          </DialogHeader>

          {/* Mode Switcher Tabs */}
          <div className="flex flex-wrap sm:flex-nowrap items-center gap-1.5 sm:gap-2 p-1 bg-slate-100 dark:bg-slate-950 rounded-xl border border-slate-200 dark:border-slate-800 mt-2">
            <button
              type="button"
              onClick={() => setAddMode("create")}
              className={`flex-1 py-1.5 px-3 rounded-lg text-xs font-bold transition-all ${
                addMode === "create"
                  ? "bg-white dark:bg-slate-800 text-indigo-600 dark:text-indigo-400 shadow-sm"
                  : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
              }`}
            >
              Create New Employee Account
            </button>
            <button
              type="button"
              onClick={() => setAddMode("assign")}
              className={`flex-1 py-1.5 px-3 rounded-lg text-xs font-bold transition-all ${
                addMode === "assign"
                  ? "bg-white dark:bg-slate-800 text-indigo-600 dark:text-indigo-400 shadow-sm"
                  : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
              }`}
            >
              Assign Existing User
            </button>
          </div>

          <form onSubmit={handleAddEmployeeSubmit} className="space-y-4 pt-2">
            {addMode === "create" ? (
              <>
                {/* Basic Personal Information */}
                <div className="space-y-3 p-3.5 bg-slate-50 dark:bg-slate-950/60 rounded-xl border border-slate-200 dark:border-slate-800">
                  <h4 className="text-xs font-bold text-slate-800 dark:text-slate-200 uppercase tracking-wider">
                    Basic Information
                  </h4>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                        First Name <span className="text-rose-500">*</span>
                      </label>
                      <input
                        type="text"
                        required
                        placeholder="First Name"
                        value={newEmployeeData.firstName}
                        onChange={(e) => setNewEmployeeData({ ...newEmployeeData, firstName: e.target.value })}
                        className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-xs text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                    </div>

                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                        Last Name <span className="text-rose-500">*</span>
                      </label>
                      <input
                        type="text"
                        required
                        placeholder="Last Name"
                        value={newEmployeeData.lastName}
                        onChange={(e) => setNewEmployeeData({ ...newEmployeeData, lastName: e.target.value })}
                        className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-xs text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Middle Name</label>
                      <input
                        type="text"
                        placeholder="Middle Name"
                        value={newEmployeeData.middleName}
                        onChange={(e) => setNewEmployeeData({ ...newEmployeeData, middleName: e.target.value })}
                        className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-xs text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                    </div>

                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Suffix</label>
                      <input
                        type="text"
                        placeholder="e.g. Jr., III"
                        value={newEmployeeData.suffix}
                        onChange={(e) => setNewEmployeeData({ ...newEmployeeData, suffix: e.target.value })}
                        className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-xs text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                        Email Address <span className="text-rose-500">*</span>
                      </label>
                      <input
                        type="email"
                        required
                        placeholder="staff.email@ntc.gov.ph"
                        value={newEmployeeData.email}
                        onChange={(e) => setNewEmployeeData({ ...newEmployeeData, email: e.target.value })}
                        className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-xs text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                    </div>

                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Contact Number</label>
                      <input
                        type="tel"
                        placeholder="+63 900 000 0000"
                        value={newEmployeeData.contactNumber}
                        onChange={(e) => setNewEmployeeData({ ...newEmployeeData, contactNumber: e.target.value })}
                        className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-xs text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                    </div>
                  </div>
                </div>

                {/* Provisioning / Signup Method Selection */}
                <div className="space-y-3 p-3.5 bg-slate-50 dark:bg-slate-950/60 rounded-xl border border-slate-200 dark:border-slate-800">
                  <h4 className="text-xs font-bold text-slate-800 dark:text-slate-200 uppercase tracking-wider">
                    Signup & Account Provisioning
                  </h4>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div
                      onClick={() => setNewEmployeeData({ ...newEmployeeData, provisioningMethod: "email" })}
                      className={`p-3 rounded-xl border cursor-pointer transition-all ${
                        newEmployeeData.provisioningMethod === "email"
                          ? "border-indigo-600 bg-indigo-50/50 dark:bg-indigo-950/30"
                          : "border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                      }`}
                    >
                      <div className="flex items-center justify-between mb-1">
                        <div className="flex items-center gap-2">
                          <Mail className={`w-4 h-4 ${newEmployeeData.provisioningMethod === "email" ? "text-indigo-600 dark:text-indigo-400" : "text-slate-500"}`} />
                          <span className="text-xs font-bold text-slate-900 dark:text-white">Email Invitation</span>
                        </div>
                        <span className={`w-3.5 h-3.5 rounded-full border flex items-center justify-center ${newEmployeeData.provisioningMethod === "email" ? "border-indigo-600" : "border-slate-400"}`}>
                          {newEmployeeData.provisioningMethod === "email" && <span className="w-1.5 h-1.5 rounded-full bg-indigo-600" />}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-tight">
                        Dispatches an official email invitation link for the employee to choose their password.
                      </p>
                    </div>

                    <div
                      onClick={() => setNewEmployeeData({ ...newEmployeeData, provisioningMethod: "manual" })}
                      className={`p-3 rounded-xl border cursor-pointer transition-all ${
                        newEmployeeData.provisioningMethod === "manual"
                          ? "border-indigo-600 bg-indigo-50/50 dark:bg-indigo-950/30"
                          : "border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                      }`}
                    >
                      <div className="flex items-center justify-between mb-1">
                        <div className="flex items-center gap-2">
                          <Key className={`w-4 h-4 ${newEmployeeData.provisioningMethod === "manual" ? "text-indigo-600 dark:text-indigo-400" : "text-slate-500"}`} />
                          <span className="text-xs font-bold text-slate-900 dark:text-white">Manual Setup</span>
                        </div>
                        <span className={`w-3.5 h-3.5 rounded-full border flex items-center justify-center ${newEmployeeData.provisioningMethod === "manual" ? "border-indigo-600" : "border-slate-400"}`}>
                          {newEmployeeData.provisioningMethod === "manual" && <span className="w-1.5 h-1.5 rounded-full bg-indigo-600" />}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-tight">
                        Provisions account credentials immediately without waiting for invitation email delivery.
                      </p>
                    </div>
                  </div>

                  {newEmployeeData.provisioningMethod === "email" && (
                    <div className="space-y-1 pt-1">
                      <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 flex items-center justify-between">
                        <span>Invitation Redirect URL</span>
                        <span className="text-[10px] font-normal text-slate-500 dark:text-slate-400">
                          Destination when invitee clicks Accept Invitation
                        </span>
                      </label>
                      <input
                        type="url"
                        placeholder={defaultInvitationRedirectUrl || "https://portal.ntc.gov.ph/internal/login"}
                        value={newEmployeeData.redirectUrl}
                        onChange={(e) => setNewEmployeeData({ ...newEmployeeData, redirectUrl: e.target.value })}
                        className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-xs text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 font-mono"
                      />
                    </div>
                  )}

                  {newEmployeeData.provisioningMethod === "manual" && (
                    <div className="space-y-3 pt-1">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="space-y-1">
                          <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                            Password <span className="text-slate-400 font-normal">(Optional)</span>
                          </label>
                          <div className="relative">
                            <input
                              type={showPassword ? "text" : "password"}
                              placeholder="Blank = auto-generated"
                              value={newEmployeeData.password}
                              onChange={(e) => setNewEmployeeData({ ...newEmployeeData, password: e.target.value })}
                              className="w-full px-3 py-2 pr-9 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-xs text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                            />
                            <button
                              type="button"
                              onClick={() => setShowPassword(!showPassword)}
                              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                            >
                              {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                            </button>
                          </div>
                        </div>

                        <div className="space-y-1">
                          <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                            Confirm Password
                          </label>
                          <input
                            type={showPassword ? "text" : "password"}
                            placeholder="Re-enter password"
                            disabled={newEmployeeData.password.trim().length === 0}
                            value={newEmployeeData.confirmPassword}
                            onChange={(e) => setNewEmployeeData({ ...newEmployeeData, confirmPassword: e.target.value })}
                            className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-xs text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:opacity-50"
                          />
                        </div>
                      </div>

                      <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={newEmployeeData.sendWelcomeEmail}
                          onChange={(e) =>
                            setNewEmployeeData({ ...newEmployeeData, sendWelcomeEmail: e.target.checked })
                          }
                          className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                        />
                        <span>Send welcome email with sign-in instructions</span>
                      </label>
                    </div>
                  )}
                </div>

                {/* Role and Office Assignment */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Security Role <span className="text-rose-500">*</span>
                    </label>
                    <SearchableSelect
                      value={newEmployeeData.roleId}
                      onChange={(val) => setNewEmployeeData({ ...newEmployeeData, roleId: val })}
                      options={roleOptions}
                      placeholder={loadingRoles ? "Loading security roles..." : "Select Security Role..."}
                      searchPlaceholder="Filter roles..."
                      maxHeight="max-h-48"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Field Office Assignment {hasFieldOffices ? <span className="text-rose-500">*</span> : null}
                    </label>
                    {!loadingFieldOffices && !hasFieldOffices ? (
                      <div className="w-full px-3.5 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-xs text-slate-500 dark:text-slate-400">
                        Main Office will be created automatically.
                      </div>
                    ) : (
                      <SearchableSelect
                        value={newEmployeeData.fieldOfficeId}
                        onChange={(val) => setNewEmployeeData({ ...newEmployeeData, fieldOfficeId: val })}
                        options={fieldOfficeOptions}
                        placeholder={loadingFieldOffices ? "Loading field offices..." : "Select Field Office..."}
                        searchPlaceholder="Filter offices..."
                        maxHeight="max-h-48"
                      />
                    )}
                  </div>
                </div>

                {/* Employment Details */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Job Title</label>
                    <input
                      type="text"
                      placeholder="e.g. Senior Spectrum Officer"
                      value={newEmployeeData.jobTitle}
                      onChange={(e) => setNewEmployeeData({ ...newEmployeeData, jobTitle: e.target.value })}
                      className="w-full px-3.5 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-lg text-xs text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Salary Grade Level</label>
                    <input
                      type="text"
                      placeholder="e.g. SG-18"
                      value={newEmployeeData.level}
                      onChange={(e) => setNewEmployeeData({ ...newEmployeeData, level: e.target.value })}
                      className="w-full px-3.5 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-lg text-xs text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Division <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. Operations & Enforcement"
                      value={newEmployeeData.division}
                      onChange={(e) => setNewEmployeeData({ ...newEmployeeData, division: e.target.value })}
                      className="w-full px-3.5 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-lg text-xs text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Position <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. Engineer III"
                      value={newEmployeeData.position}
                      onChange={(e) => setNewEmployeeData({ ...newEmployeeData, position: e.target.value })}
                      className="w-full px-3.5 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-lg text-xs text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Designation</label>
                  <input
                    type="text"
                    placeholder="e.g. Chief Spectrum Audit Investigator"
                    value={newEmployeeData.designation}
                    onChange={(e) => setNewEmployeeData({ ...newEmployeeData, designation: e.target.value })}
                    className="w-full px-3.5 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-lg text-xs text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              </>
            ) : (
              <>
                {/* Assign Existing Platform User Mode */}
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Select User Account *</label>
                  {loadingUsers ? (
                    <div className="flex items-center gap-2 p-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-xs text-slate-500">
                      <Loader2 className="w-4 h-4 animate-spin text-indigo-500" />
                      <span>Loading platform users...</span>
                    </div>
                  ) : (
                    <SearchableSelect
                      value={memberFormData.userId}
                      onChange={(val) => setMemberFormData({ ...memberFormData, userId: val })}
                      options={userOptions}
                      placeholder="Search user by name or email..."
                      searchPlaceholder="Type name or email..."
                      maxHeight="max-h-56"
                    />
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Security Role *</label>
                    <SearchableSelect
                      value={memberFormData.roleId}
                      onChange={(val) => setMemberFormData({ ...memberFormData, roleId: val })}
                      options={roleOptions}
                      placeholder={loadingRoles ? "Loading security roles..." : "Select Security Role..."}
                      searchPlaceholder="Filter roles..."
                      maxHeight="max-h-48"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Field Office Assignment {hasFieldOffices ? <span className="text-rose-500">*</span> : null}
                    </label>
                    {!loadingFieldOffices && !hasFieldOffices ? (
                      <div className="w-full px-3.5 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-xs text-slate-500 dark:text-slate-400">
                        Main Office will be created automatically.
                      </div>
                    ) : (
                      <SearchableSelect
                        value={memberFormData.fieldOfficeId}
                        onChange={(val) => setMemberFormData({ ...memberFormData, fieldOfficeId: val })}
                        options={fieldOfficeOptions}
                        placeholder={loadingFieldOffices ? "Loading field offices..." : "Select Field Office..."}
                        searchPlaceholder="Filter offices..."
                        maxHeight="max-h-48"
                      />
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Job Title</label>
                    <input
                      type="text"
                      placeholder="e.g. Senior Spectrum Officer"
                      value={memberFormData.jobTitle}
                      onChange={(e) => setMemberFormData({ ...memberFormData, jobTitle: e.target.value })}
                      className="w-full px-3.5 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-lg text-xs text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Salary Grade Level</label>
                    <input
                      type="text"
                      placeholder="e.g. SG-18"
                      value={memberFormData.level}
                      onChange={(e) => setMemberFormData({ ...memberFormData, level: e.target.value })}
                      className="w-full px-3.5 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-lg text-xs text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Division *</label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. Operations & Enforcement"
                      value={memberFormData.division}
                      onChange={(e) => setMemberFormData({ ...memberFormData, division: e.target.value })}
                      className="w-full px-3.5 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-lg text-xs text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Position *</label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. Engineer III"
                      value={memberFormData.position}
                      onChange={(e) => setMemberFormData({ ...memberFormData, position: e.target.value })}
                      className="w-full px-3.5 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-lg text-xs text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Designation</label>
                  <input
                    type="text"
                    placeholder="e.g. Chief Spectrum Audit Investigator"
                    value={memberFormData.designation}
                    onChange={(e) => setMemberFormData({ ...memberFormData, designation: e.target.value })}
                    className="w-full px-3.5 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-lg text-xs text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              </>
            )}

            <DialogFooter className="pt-4 border-t border-slate-200 dark:border-slate-800 flex-col-reverse sm:flex-row gap-2">
              <Button type="button" variant="outline" disabled={isSubmitting} onClick={() => setIsAddEmployeeOpen(false)}>
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={isSubmitting || (addMode === "assign" && !memberFormData.userId)}
                className="bg-indigo-600 hover:bg-indigo-500 text-white font-semibold"
              >
                {isSubmitting ? (
                  <span className="flex items-center gap-2">
                    <Loader2 className="w-4 h-4 animate-spin" /> {addMode === "create" ? "Creating Account..." : "Assigning..."}
                  </span>
                ) : (
                  addMode === "create" ? "Create Employee Account" : "Assign Employee"
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Edit Member Modal */}
      <Dialog open={isEditMemberOpen} onOpenChange={setIsEditMemberOpen}>
        <DialogContent className="w-[calc(100vw-24px)] sm:w-full sm:max-w-[540px] max-h-[92vh] overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white p-5 sm:p-6">
          <DialogHeader>
            <DialogTitle className="text-xl font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <Edit2 className="w-5 h-5 text-indigo-500 dark:text-indigo-400" /> Edit Employee Details
            </DialogTitle>
          </DialogHeader>

          <form onSubmit={handleEditMemberSubmit} className="space-y-4 pt-2">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                {selectedMember?.isVacant ? "Position Status" : "Assigned User"}
              </label>
              <div className="px-3.5 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-xl text-xs font-medium text-slate-800 dark:text-slate-300 flex items-center gap-2">
                {selectedMember?.isVacant ? (
                  <>
                    <UserMinus className="w-4 h-4 text-amber-500" />
                    <span>
                      Vacant Position
                      {selectedMember.previousOccupantName
                        ? ` (Previously: ${selectedMember.previousOccupantName})`
                        : ""}
                    </span>
                  </>
                ) : (
                  <>
                    <UserCheck className="w-4 h-4 text-emerald-500" />
                    <span>
                      {selectedMember
                        ? `${selectedMember.userFirstName} ${selectedMember.userLastName} (${selectedMember.userEmail})`
                        : ""}
                    </span>
                  </>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Security Role *</label>
                <SearchableSelect
                  value={memberFormData.roleId}
                  onChange={(val) => setMemberFormData({ ...memberFormData, roleId: val })}
                  options={roleOptions}
                  placeholder={loadingRoles ? "Loading security roles..." : "Select Security Role..."}
                  searchPlaceholder="Filter roles..."
                  maxHeight="max-h-48"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Field Office Assignment <span className="text-rose-500">*</span>
                </label>
                <SearchableSelect
                  value={memberFormData.fieldOfficeId}
                  onChange={(val) => setMemberFormData({ ...memberFormData, fieldOfficeId: val })}
                  options={fieldOfficeOptions}
                  placeholder={loadingFieldOffices ? "Loading field offices..." : "Select Field Office..."}
                  searchPlaceholder="Filter offices..."
                  maxHeight="max-h-48"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Job Title</label>
                <input
                  type="text"
                  placeholder="e.g. Senior Spectrum Officer"
                  value={memberFormData.jobTitle}
                  onChange={(e) => setMemberFormData({ ...memberFormData, jobTitle: e.target.value })}
                  className="w-full px-3.5 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-lg text-xs text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Salary Grade Level</label>
                <input
                  type="text"
                  placeholder="e.g. SG-18"
                  value={memberFormData.level}
                  onChange={(e) => setMemberFormData({ ...memberFormData, level: e.target.value })}
                  className="w-full px-3.5 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-lg text-xs text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Division *</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Operations & Enforcement"
                  value={memberFormData.division}
                  onChange={(e) => setMemberFormData({ ...memberFormData, division: e.target.value })}
                  className="w-full px-3.5 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-lg text-xs text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Position *</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Engineer III"
                  value={memberFormData.position}
                  onChange={(e) => setMemberFormData({ ...memberFormData, position: e.target.value })}
                  className="w-full px-3.5 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-lg text-xs text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Designation</label>
              <input
                type="text"
                placeholder="e.g. Chief Spectrum Audit Investigator"
                value={memberFormData.designation}
                onChange={(e) => setMemberFormData({ ...memberFormData, designation: e.target.value })}
                className="w-full px-3.5 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-lg text-xs text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <DialogFooter className="pt-4 border-t border-slate-200 dark:border-slate-800 flex-col-reverse sm:flex-row gap-2">
              <Button type="button" variant="outline" disabled={isSubmitting} onClick={() => setIsEditMemberOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={isSubmitting} className="bg-indigo-600 hover:bg-indigo-500 text-white font-semibold">
                {isSubmitting ? (
                  <span className="flex items-center gap-2">
                    <Loader2 className="w-4 h-4 animate-spin" /> Saving...
                  </span>
                ) : (
                  "Save Employee Details"
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Remove Member / Vacant Seat Modal */}
      <Dialog open={isRemoveMemberOpen} onOpenChange={setIsRemoveMemberOpen}>
        <DialogContent className="w-[calc(100vw-24px)] sm:w-full sm:max-w-[440px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white p-5 sm:p-6">
          <DialogHeader>
            <DialogTitle className="text-xl font-extrabold text-slate-900 dark:text-white flex items-center gap-2 text-rose-500 dark:text-rose-400">
              <Trash2 className="w-5 h-5" />{" "}
              {selectedMember?.isVacant ? "Remove Vacant Position" : "Unassign Employee"}
            </DialogTitle>
            <DialogDescription className="text-slate-600 dark:text-slate-400 text-xs">
              {selectedMember?.isVacant ? (
                <>
                  Are you sure you want to permanently remove the vacant position{" "}
                  <span className="text-slate-900 dark:text-white font-bold">
                    {selectedMember.position}
                  </span>{" "}
                  from this tenant branch?
                </>
              ) : (
                <>
                  Are you sure you want to unassign{" "}
                  <span className="text-slate-900 dark:text-white font-bold">
                    {selectedMember?.userFirstName} {selectedMember?.userLastName}
                  </span>{" "}
                  from this tenant branch? If you want to keep the seat open for a replacement, use{" "}
                  <span className="font-semibold text-amber-600 dark:text-amber-400">
                    Vacate Position
                  </span>{" "}
                  instead.
                </>
              )}
            </DialogDescription>
          </DialogHeader>

          <DialogFooter className="pt-4 border-t border-slate-200 dark:border-slate-800 flex-col-reverse sm:flex-row gap-2">
            <Button type="button" variant="outline" disabled={isSubmitting} onClick={() => setIsRemoveMemberOpen(false)}>Cancel</Button>
            <Button type="button" disabled={isSubmitting} onClick={handleRemoveMemberConfirm} className="bg-rose-600 hover:bg-rose-500 text-white font-semibold">
              {isSubmitting ? (
                <span className="flex items-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin" /> Removing...
                </span>
              ) : selectedMember?.isVacant ? (
                "Remove Vacant Position"
              ) : (
                "Unassign Employee"
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete User Account Modal (System Admin) */}
      <Dialog
        open={isDeleteAccountOpen}
        onOpenChange={(open) => {
          if (!open && !isSubmitting) setIsDeleteAccountOpen(false);
        }}
      >
        <DialogContent className="w-[calc(100vw-24px)] sm:w-full sm:max-w-[440px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white p-5 sm:p-6">
          <DialogHeader>
            <DialogTitle className="text-lg font-extrabold flex items-center gap-2 text-rose-500 dark:text-rose-400">
              <Trash2 className="w-5 h-5" /> Delete Account
            </DialogTitle>
            <DialogDescription className="text-slate-600 dark:text-slate-400 text-xs">
              Delete{" "}
              <span className="text-slate-900 dark:text-white font-bold">
                {selectedMember?.userFirstName} {selectedMember?.userLastName}
              </span>{" "}
              ({selectedMember?.userEmail}) and revoke their sign-in access.
            </DialogDescription>
          </DialogHeader>

          <DialogFooter className="pt-4 border-t border-slate-200 dark:border-slate-800 flex-col-reverse sm:flex-row gap-2">
            <Button type="button" variant="outline" disabled={isSubmitting} onClick={() => setIsDeleteAccountOpen(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              disabled={isSubmitting}
              onClick={() => void handleDeleteAccountConfirm()}
              className="bg-rose-600 hover:bg-rose-500 text-white font-semibold"
            >
              {isSubmitting ? (
                <span className="flex items-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin" /> Deleting...
                </span>
              ) : (
                "Delete Account"
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* View Member Details Modal */}
      <Dialog open={isViewMemberOpen} onOpenChange={setIsViewMemberOpen}>
        <DialogContent className="w-[calc(100vw-24px)] sm:w-full sm:max-w-[550px] max-h-[92vh] overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white p-5 sm:p-6 rounded-2xl">
          <DialogHeader className="pb-4 border-b border-slate-200 dark:border-slate-800/80">
            <DialogTitle className="text-xl font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <Eye className="w-5 h-5 text-sky-500 dark:text-sky-400" /> Employee Details
            </DialogTitle>
            <DialogDescription className="text-slate-600 dark:text-slate-400 text-xs">
              Detailed employment and deployment profile information.
            </DialogDescription>
          </DialogHeader>

          {loadingMemberDetails && !memberDetails ? (
            <div className="flex flex-col items-center justify-center py-12 text-slate-500 dark:text-slate-400">
              <Loader2 className="w-8 h-8 animate-spin text-sky-500 dark:text-sky-400 mb-3" />
              <span className="text-xs font-semibold">Fetching details from API...</span>
            </div>
          ) : (memberDetails !== undefined && memberDetails !== null) || (viewingMemberId !== null && tenantMembersList.find((m) => m.id === viewingMemberId) !== undefined) ? (() => {
            const fallbackMember = viewingMemberId !== null ? tenantMembersList.find((m) => m.id === viewingMemberId) : undefined;
            const displayedMember = (memberDetails !== undefined && memberDetails !== null)
              ? memberDetails
              : fallbackMember;
            if (!displayedMember) return null;
            return (
              <div className="space-y-6 pt-4">
                {/* Header profile details */}
                <div className="flex items-center gap-4 p-4 rounded-xl bg-slate-50 dark:bg-slate-950/40 border border-slate-200 dark:border-slate-800/50">
                  {displayedMember.isVacant || displayedMember.userId === null ? (
                    <>
                      <div className="h-16 w-16 rounded-full bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-600 dark:text-amber-400 shrink-0">
                        <UserMinus className="w-7 h-7" />
                      </div>
                      <div className="space-y-1">
                        <span className="inline-flex px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-amber-500/20 text-amber-800 dark:text-amber-300 border border-amber-500/30">
                          Vacant Position
                        </span>
                        <h4 className="text-lg font-bold text-slate-900 dark:text-white leading-snug">
                          {displayedMember.position}
                        </h4>
                        {displayedMember.previousOccupantName && (
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            Previously held by <span className="font-semibold text-slate-700 dark:text-slate-200">{displayedMember.previousOccupantName}</span>
                            {displayedMember.vacatedReason ? ` — ${displayedMember.vacatedReason}` : ""}
                          </p>
                        )}
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="h-16 w-16 rounded-full bg-gradient-to-tr from-sky-500 via-indigo-500 to-purple-600 flex items-center justify-center text-white font-black text-xl shadow-lg shrink-0">
                        {(displayedMember.userFirstName || "U").charAt(0)}{(displayedMember.userLastName || "S").charAt(0)}
                      </div>
                      <div className="space-y-1">
                        <h4 className="text-lg font-bold text-slate-900 dark:text-white leading-snug">
                          {displayedMember.userFirstName} {displayedMember.userLastName}
                        </h4>
                        <p className="text-xs text-sky-600 dark:text-sky-400 font-semibold">{displayedMember.jobTitle ?? displayedMember.roleName ?? "Employee"}</p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                          <Mail className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500" /> {displayedMember.userEmail}
                        </p>
                      </div>
                    </>
                  )}
                </div>

                {/* Grid properties */}
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-1 bg-slate-50 dark:bg-slate-950/30 p-3 rounded-lg border border-slate-200 dark:border-slate-800/40">
                    <span className="text-[10px] text-slate-500 uppercase font-bold block tracking-wider">Salary Grade Level</span>
                    <span className="text-sm font-semibold text-slate-800 dark:text-slate-200">{displayedMember.level ?? "N/A"}</span>
                  </div>
                  <div className="space-y-1 bg-slate-50 dark:bg-slate-950/30 p-3 rounded-lg border border-slate-200 dark:border-slate-800/40">
                    <span className="text-[10px] text-slate-500 uppercase font-bold block tracking-wider">Security Role</span>
                    <span className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                      {rolesList.find(r => r.id === displayedMember.roleId)?.name ?? "Member"}
                    </span>
                  </div>
                  <div className="space-y-1 bg-slate-50 dark:bg-slate-950/30 p-3 rounded-lg border border-slate-200 dark:border-slate-800/40">
                    <span className="text-[10px] text-slate-500 uppercase font-bold block tracking-wider">Division</span>
                    <span className="text-sm font-semibold text-slate-800 dark:text-slate-200">{displayedMember.division}</span>
                  </div>
                  <div className="space-y-1 bg-slate-50 dark:bg-slate-950/30 p-3 rounded-lg border border-slate-200 dark:border-slate-800/40">
                    <span className="text-[10px] text-slate-500 uppercase font-bold block tracking-wider">Position</span>
                    <span className="text-sm font-semibold text-slate-800 dark:text-slate-200">{displayedMember.position}</span>
                  </div>
                </div>

                <div className="space-y-4 border-t border-slate-200 dark:border-slate-800/60 pt-4">
                  <div className="space-y-1">
                    <span className="text-[10px] text-slate-500 uppercase font-bold block tracking-wider">Designation</span>
                    <p className="text-xs text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-950/20 p-2.5 rounded-lg border border-slate-200 dark:border-slate-800/30">
                      {displayedMember.designation ?? "No specific designation assigned."}
                    </p>
                  </div>
                  <div className="space-y-1">
                    <span className="text-[10px] text-slate-500 uppercase font-bold block tracking-wider">Field Office Assignment</span>
                    <div className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-950/20 p-2.5 rounded-lg border border-slate-200 dark:border-slate-800/30">
                      <Building className="w-4 h-4 text-emerald-500 dark:text-emerald-400 shrink-0" />
                      <span>{displayedMember.fieldOfficeName ?? "Regional Headquarters / Unassigned"}</span>
                    </div>
                  </div>
                </div>

                {/* Metadata if available */}
                {(displayedMember.createdAt || displayedMember.createdBy) && (
                  <div className="pt-3 border-t border-slate-200 dark:border-slate-800/40 text-[10px] text-slate-500 flex flex-wrap justify-between gap-2">
                    {displayedMember.createdAt && (
                      <span>Created: {new Date(displayedMember.createdAt).toLocaleDateString()}</span>
                    )}
                    {displayedMember.createdBy && (
                      <span>By: {displayedMember.createdBy}</span>
                    )}
                  </div>
                )}

                <DialogFooter className="pt-4 border-t border-slate-200 dark:border-slate-800">
                  <Button type="button" onClick={() => setIsViewMemberOpen(false)} className="bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-white font-semibold">
                    Close
                  </Button>
                </DialogFooter>
              </div>
            );
          })() : (
            <div className="py-8 text-center text-slate-500 dark:text-slate-400 text-sm">
              Failed to load employee details.
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Vacate Position Modal */}
      <VacatePositionModal
        open={isVacateModalOpen}
        onOpenChange={setIsVacateModalOpen}
        tenantId={tenantId}
        tenantName={currentTenant.name}
        member={selectedMember}
        vacantSeats={vacantSeats}
        rolesList={rolesList}
        fieldOfficesList={activeFieldOfficesList}
        loadingRoles={loadingRoles}
        loadingFieldOffices={loadingFieldOffices}
        isSubmitting={isSubmitting}
        onConfirm={handleVacatePositionConfirm}
      />

      {/* Fill Vacant Position Modal */}
      <FillVacantPositionModal
        open={isFillModalOpen}
        onOpenChange={setIsFillModalOpen}
        tenantId={tenantId}
        tenantName={currentTenant.name}
        vacantSeat={selectedMember}
        occupiedMembers={occupiedMembers}
        allUsers={userList}
        rolesList={rolesList}
        loadingUsers={loadingUsers}
        isSubmitting={isSubmitting}
        onConfirm={handleFillPositionConfirm}
      />

      {/* Change Login Email Dialog */}
      <Dialog
        open={isChangeEmailOpen}
        onOpenChange={(open) => {
          if (!isSubmitting) {
            setIsChangeEmailOpen(open);
            if (!open) {
              setChangeEmailTempPassword(null);
              setChangeEmailUpdatedTo(null);
            }
          }
        }}
      >
        <DialogContent className="w-[calc(100vw-24px)] sm:max-w-[440px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white p-5">
          <DialogHeader>
            <DialogTitle className="text-base font-bold flex items-center gap-2">
              <Mail className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
              <span>Change Login Email</span>
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500 dark:text-slate-400">
              {selectedMember
                ? `Update the sign-in email for ${`${selectedMember.userFirstName || ""} ${selectedMember.userLastName || ""}`.trim() || selectedMember.userEmail || "this employee"}.`
                : "Update this employee's sign-in email."}
            </DialogDescription>
          </DialogHeader>

          {changeEmailTempPassword !== null ? (
            <div className="space-y-3 pt-1">
              <div className="p-3 rounded-xl border bg-amber-500/10 border-amber-500/30 text-amber-800 dark:text-amber-200 text-xs space-y-1">
                <p className="font-semibold">Temporary Password Generated</p>
                <p className="opacity-90">
                  This account had no password configured. Share these updated sign-in credentials securely.
                </p>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                  <div className="min-w-0">
                    <p className="text-[10px] font-bold uppercase text-slate-500">New Email</p>
                    <p className="text-xs font-mono truncate">{changeEmailUpdatedTo ?? changeEmailValue}</p>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => void handleCopyValue("changed-email", changeEmailUpdatedTo ?? changeEmailValue)}
                    className="h-7 px-2 text-xs shrink-0"
                  >
                    {copiedField === "changed-email" ? (
                      <Check className="w-3.5 h-3.5 text-emerald-500" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </Button>
                </div>

                <div className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                  <div className="min-w-0">
                    <p className="text-[10px] font-bold uppercase text-slate-500">Temporary Password</p>
                    <p className="text-xs font-mono font-semibold truncate">{changeEmailTempPassword}</p>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => void handleCopyValue("changed-password", changeEmailTempPassword)}
                    className="h-7 px-2 text-xs shrink-0"
                  >
                    {copiedField === "changed-password" ? (
                      <Check className="w-3.5 h-3.5 text-emerald-500" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </Button>
                </div>
              </div>

              <DialogFooter className="pt-2">
                <Button
                  type="button"
                  onClick={() => {
                    setIsChangeEmailOpen(false);
                    setChangeEmailTempPassword(null);
                    setChangeEmailUpdatedTo(null);
                  }}
                  className="w-full sm:w-auto"
                >
                  Done
                </Button>
              </DialogFooter>
            </div>
          ) : (
            <form onSubmit={(e) => void handleChangeEmailSubmit(e)} className="space-y-3.5 pt-1">
              {selectedMember?.userEmail && (
                <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                  <p className="text-[10px] font-bold uppercase text-slate-500">Current Email</p>
                  <p className="text-xs font-mono text-slate-700 dark:text-slate-300 truncate">
                    {selectedMember.userEmail}
                  </p>
                </div>
              )}

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block">
                  New Login Email
                </label>
                <input
                  type="email"
                  required
                  value={changeEmailValue}
                  onChange={(e) => setChangeEmailValue(e.target.value)}
                  placeholder="name@ntc.gov.ph"
                  disabled={isSubmitting}
                  className="w-full px-3 py-2 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-sm text-slate-900 dark:text-white placeholder:text-slate-400/70 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block">
                  Confirm New Email
                </label>
                <input
                  type="email"
                  required
                  value={changeEmailConfirm}
                  onChange={(e) => setChangeEmailConfirm(e.target.value)}
                  placeholder="Re-enter new email"
                  disabled={isSubmitting}
                  className="w-full px-3 py-2 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-sm text-slate-900 dark:text-white placeholder:text-slate-400/70 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <DialogFooter className="pt-2 gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setIsChangeEmailOpen(false)}
                  disabled={isSubmitting}
                  className="w-full sm:w-auto"
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  disabled={isSubmitting}
                  className="w-full sm:w-auto bg-indigo-600 hover:bg-indigo-500 text-white"
                >
                  {isSubmitting ? (
                    <span className="inline-flex items-center gap-1.5">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      Updating...
                    </span>
                  ) : (
                    "Update Email"
                  )}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>

      {/* Account Provisioning & Email Status Dialog */}
      <Dialog
        open={provisioningSummary !== null}
        onOpenChange={(open) => {
          if (!open) setProvisioningSummary(null);
        }}
      >
        <DialogContent className="w-[calc(100vw-24px)] sm:max-w-[440px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white p-5">
          <DialogHeader>
            <DialogTitle className="text-base font-bold flex items-center gap-2">
              {provisioningSummary?.emailSent ? (
                <CheckCircle2 className="w-5 h-5 text-emerald-500 shrink-0" />
              ) : (
                <AlertTriangle className="w-5 h-5 text-amber-500 shrink-0" />
              )}
              <span>{provisioningSummary?.title ?? "Account Created"}</span>
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500 dark:text-slate-400">
              {provisioningSummary?.fullName}
            </DialogDescription>
          </DialogHeader>

          {provisioningSummary !== null && (
            <div className="space-y-3 pt-1">
              <div
                className={`p-3 rounded-xl border text-xs space-y-1.5 ${
                  provisioningSummary.emailSent
                    ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-800 dark:text-emerald-200"
                    : "bg-amber-500/10 border-amber-500/30 text-amber-800 dark:text-amber-200"
                }`}
              >
                <p className="font-semibold">
                  {provisioningSummary.emailSent ? "Onboarding Email Sent" : "Email Not Delivered"}
                </p>
                <p className="leading-snug opacity-90">{provisioningSummary.emailMessage}</p>
                {!provisioningSummary.emailSent && (
                  <Link
                    href="/system-config"
                    className="inline-block underline font-semibold hover:opacity-80"
                  >
                    Open Email Configuration
                  </Link>
                )}
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                  <div className="min-w-0">
                    <p className="text-[10px] font-bold uppercase text-slate-500">Email</p>
                    <p className="text-xs font-mono truncate">{provisioningSummary.email}</p>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => void handleCopyValue("email", provisioningSummary.email)}
                    className="h-7 px-2 text-xs shrink-0"
                  >
                    {copiedField === "email" ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                  </Button>
                </div>

                {provisioningSummary.temporaryPassword !== null && (
                  <div className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                    <div className="min-w-0">
                      <p className="text-[10px] font-bold uppercase text-slate-500">Temporary Password</p>
                      <p className="text-xs font-mono font-semibold truncate">{provisioningSummary.temporaryPassword}</p>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        void handleCopyValue("password", provisioningSummary.temporaryPassword ?? "")
                      }
                      className="h-7 px-2 text-xs shrink-0"
                    >
                      {copiedField === "password" ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                    </Button>
                  </div>
                )}

                {provisioningSummary.portalUrl !== null && provisioningSummary.portalUrl.length > 0 && (
                  <div className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                    <div className="min-w-0">
                      <p className="text-[10px] font-bold uppercase text-slate-500">Portal URL</p>
                      <p className="text-xs font-mono truncate">{provisioningSummary.portalUrl}</p>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => void handleCopyValue("url", provisioningSummary.portalUrl ?? "")}
                      className="h-7 px-2 text-xs shrink-0"
                    >
                      {copiedField === "url" ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                    </Button>
                  </div>
                )}
              </div>
            </div>
          )}

          <DialogFooter className="pt-3">
            <Button type="button" onClick={() => setProvisioningSummary(null)} className="w-full sm:w-auto">
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ChangeUserPasswordModal
        open={passwordTargetMember !== null}
        targetUser={passwordTargetMember}
        onOpenChange={(open) => {
          if (!open) setPasswordTargetMember(null);
        }}
        onSuccess={(result) => {
          showToast.success(result.message || `Password updated for ${result.email}.`);
        }}
      />
    </div>
  );
}
