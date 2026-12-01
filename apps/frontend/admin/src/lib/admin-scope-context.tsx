"use client";

import React, { createContext, useContext, useState, ReactNode, useEffect, useRef, useCallback } from "react";
import { useAuth } from "@clerk/nextjs";
import { setTokenProvider, TokenProviderOptions } from "@edge/api";
import { useUserService, CurrentUserProfile } from "@/services/userService";

export type AdminRoleType = "system_admin";

export interface AdminScopeContextType {
  activeRole: AdminRoleType;
  setActiveRole: (role: AdminRoleType) => void;
  selectedRegionId: string | null;
  setSelectedRegionId: (regionId: string | null) => void;
  selectedTenantId: string | null;
  setSelectedTenantId: (tenantId: string | null) => void;
  currentUser: CurrentUserProfile | null;
  isLoadingUser: boolean;
  userProfileError: unknown;
  retryUserProfile: () => void;
  isSuperAdmin: boolean;
  isSystemAdmin: boolean;
  isRegionAdmin: boolean;
  isTenantAdmin: boolean;
  canManageTenants: boolean;
  canManageTenantMembers: boolean;
  canManageRegionSettings: boolean;
}

const AdminScopeContext = createContext<AdminScopeContextType | undefined>(undefined);

export function AdminScopeProvider({ children }: { children: ReactNode }) {
  const [activeRole, setActiveRole] = useState<AdminRoleType>("system_admin");
  const [selectedRegionId, setSelectedRegionId] = useState<string | null>(null);
  const [selectedTenantId, setSelectedTenantId] = useState<string | null>(null);
  const [verifiedProfileState, setVerifiedProfileState] = useState<{
    clerkUserId: string;
    profile: CurrentUserProfile;
  } | null>(null);

  const clerkAuth = useAuth();
  const getTokenRef = useRef(clerkAuth.getToken);
  getTokenRef.current = clerkAuth.getToken;

  const isClerkSignedIn = Boolean(clerkAuth.isLoaded && clerkAuth.isSignedIn);
  const currentClerkUserId = typeof clerkAuth.userId === "string" ? clerkAuth.userId : null;

  // Register a stable ref-backed token provider so Clerk re-renders never null out activeTokenProvider mid-request
  useEffect(() => {
    if (isClerkSignedIn) {
      setTokenProvider((opts?: TokenProviderOptions) => {
        const provider = getTokenRef.current;
        if (provider === undefined) {
          return Promise.resolve(null);
        }
        return provider(opts);
      });
    } else if (clerkAuth.isLoaded) {
      setTokenProvider(null);
    }
  }, [isClerkSignedIn, clerkAuth.isLoaded]);

  const { useCurrentUserProfile } = useUserService();
  const {
    data: fetchedUser,
    error: userProfileError,
    isLoading: isLoadingUserQuery,
    mutate: mutateUserProfile,
  } = useCurrentUserProfile(isClerkSignedIn);

  // Retain the last verified user profile for the active Clerk user across transient network/revalidation errors
  useEffect(() => {
    if (!isClerkSignedIn || currentClerkUserId === null) {
      setVerifiedProfileState(null);
      return;
    }

    if (fetchedUser !== undefined) {
      setVerifiedProfileState({
        clerkUserId: currentClerkUserId,
        profile: fetchedUser,
      });
    }
  }, [isClerkSignedIn, currentClerkUserId, fetchedUser]);

  const retainedProfile =
    verifiedProfileState !== null &&
    currentClerkUserId !== null &&
    verifiedProfileState.clerkUserId === currentClerkUserId
      ? verifiedProfileState.profile
      : null;

  const currentUser = fetchedUser ?? retainedProfile;
  const isLoadingUser = isClerkSignedIn && currentUser === null && isLoadingUserQuery;

  const retryUserProfile = useCallback(() => {
    void mutateUserProfile();
  }, [mutateUserProfile]);

  const isSuperAdmin = Boolean(currentUser?.isSuperAdmin);

  // Real permission evaluation based on super admin or active admin role
  const isSystemAdmin = isSuperAdmin || activeRole === "system_admin";
  const isRegionAdmin = isSuperAdmin || isSystemAdmin;
  const isTenantAdmin = isSuperAdmin || isSystemAdmin;

  const canManageTenants = isSuperAdmin || isSystemAdmin;
  const canManageTenantMembers = isSuperAdmin || isSystemAdmin;
  const canManageRegionSettings = isSuperAdmin || isSystemAdmin;

  return (
    <AdminScopeContext.Provider
      value={{
        activeRole,
        setActiveRole,
        selectedRegionId,
        setSelectedRegionId,
        selectedTenantId,
        setSelectedTenantId,
        currentUser,
        isLoadingUser,
        userProfileError,
        retryUserProfile,
        isSuperAdmin,
        isSystemAdmin,
        isRegionAdmin,
        isTenantAdmin,
        canManageTenants,
        canManageTenantMembers,
        canManageRegionSettings,
      }}
    >
      {children}
    </AdminScopeContext.Provider>
  );
}

export function useAdminScope() {
  const context = useContext(AdminScopeContext);
  if (context === undefined) {
    throw new Error("useAdminScope must be used within an AdminScopeProvider");
  }
  return context;
}

