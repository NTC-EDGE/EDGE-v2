import { useApi } from './api';
import { User, PaginatedApiResponse } from '@edge/api';

export interface AdminUpdateUserRequest {
  id: string;
  firstName: string;
  lastName: string;
  isSuperAdmin?: boolean;
}

export interface CurrentUserProfile {
  id: string;
  authUserId: string;
  email: string;
  firstName: string;
  lastName: string;
  isSuperAdmin: boolean;
}

export interface CreateUserRequest {
  email: string;
  firstName: string;
  lastName: string;
  middleName?: string;
  suffix?: string;
  contactNumber?: string;
  password?: string;
  roleKey?: string;
  roleId?: string;
  tenantId?: string;
  fieldOfficeId?: string;
  jobTitle?: string;
  level?: string;
  division?: string;
  position?: string;
  designation?: string;
  eSignature?: string;
  isSuperAdmin?: boolean;
  sendInvitation?: boolean;
  sendWelcomeEmail?: boolean;
  redirectUrl?: string;
}

export interface CreateUserResponse extends User {
  invitationSent?: boolean;
  welcomeEmailSent?: boolean;
  emailDeliveryMessage?: string | null;
  temporaryPassword?: string | null;
  resolvedRedirectUrl?: string | null;
}

export interface ResendOnboardingEmailPayload {
  tenantId?: string;
  resetTemporaryPassword?: boolean;
  redirectUrl?: string;
}

export interface ResendOnboardingEmailResult {
  userId: string;
  email: string;
  succeeded: boolean;
  simulated: boolean;
  message: string;
  errorDetail?: string | null;
  temporaryPassword?: string | null;
  resolvedRedirectUrl?: string | null;
}

export interface ChangeUserEmailResult {
  id: string;
  authUserId: string;
  email: string;
  firstName: string;
  lastName: string;
  isSuperAdmin: boolean;
  passwordProvisioned?: boolean;
  temporaryPassword?: string | null;
  emailNotificationSent?: boolean;
  message?: string;
}

export interface AdminChangeUserPasswordPayload {
  newPassword: string;
  confirmPassword: string;
  signOutOtherSessions?: boolean;
}

export interface AdminChangeUserPasswordResult {
  userId: string;
  email: string;
  fullName: string;
  passwordUpdated: boolean;
  sessionsRevoked: boolean;
  identityAccountProvisioned: boolean;
  message: string;
}

export interface SyncedUserSummary {
  id: string;
  authUserId: string;
  email: string;
  firstName: string;
  lastName: string;
  isSuperAdmin: boolean;
  tenantId?: string | null;
  tenantName?: string | null;
  roleKey?: string | null;
  action: string;
}

export interface SyncClerkUsersResultDto {
  totalClerkUsers: number;
  createdUsers: number;
  updatedUsers: number;
  tenantMembershipsCreated: number;
  message: string;
  syncedUsers: SyncedUserSummary[];
}

export function useUserService() {
  const { useQuery, post, put, patch, del } = useApi();

  const useUsers = (enabled: boolean = true) => {
    return useQuery<PaginatedApiResponse<User> | User[]>(enabled ? '/api/v2/users?pageSize=100' : null);
  };

  const useUser = (id: string | null) => {
    return useQuery<User>(id !== null && id.length > 0 ? `/api/v2/users/${id}` : null);
  };

  const useCurrentUserProfile = (enabled: boolean = true) => {
    return useQuery<CurrentUserProfile>(enabled ? '/api/v2/users/me' : null, {
      revalidateOnFocus: false,
      revalidateOnReconnect: true,
      keepPreviousData: true,
      shouldRetryOnError: true,
    });
  };

  /**
   * Creates a new user account via Clerk and syncs database & tenant membership.
   */
  const createUser = async (data: CreateUserRequest): Promise<CreateUserResponse> => {
    return post<CreateUserResponse, CreateUserRequest>('/api/v2/users', data);
  };

  /**
   * Synchronizes all registered users from Clerk into the database.
   */
  const syncClerkUsers = async (assignDefaultTenant: boolean = true): Promise<SyncClerkUsersResultDto> => {
    return post<SyncClerkUsersResultDto, { assignDefaultTenantIfMissing: boolean }>(
      '/api/v2/users/sync-clerk',
      { assignDefaultTenantIfMissing: assignDefaultTenant }
    );
  };

  /**
   * Updates user profile via PUT /api/v2/users/{id}
   * Accepts: firstName, lastName, and optionally isSuperAdmin.
   */
  const updateUser = async (id: string, data: Omit<AdminUpdateUserRequest, 'id'>): Promise<User> => {
    return put<User, AdminUpdateUserRequest>(`/api/v2/users/${id}`, { id, ...data });
  };

  /**
   * Updates SuperAdmin status via PATCH /api/v2/users/{id}/super-admin
   */
  const updateUserSuperAdmin = async (id: string, isSuperAdmin: boolean): Promise<User> => {
    return patch<User, { isSuperAdmin: boolean }>(`/api/v2/users/${id}/super-admin`, { isSuperAdmin });
  };

  const deleteUser = async (id: string): Promise<void> => {
    return del<void>(`/api/v2/users/${id}`);
  };

  const changeUserEmail = async (
    id: string,
    newEmail: string,
    newPassword?: string
  ): Promise<ChangeUserEmailResult> => {
    return post<ChangeUserEmailResult, { newEmail: string; newPassword?: string }>(
      `/api/v2/users/${id}/change-email`,
      {
        newEmail,
        newPassword: newPassword && newPassword.trim().length > 0 ? newPassword.trim() : undefined,
      }
    );
  };

  const changeUserPassword = async (
    id: string,
    payload: AdminChangeUserPasswordPayload
  ): Promise<AdminChangeUserPasswordResult> => {
    return post<AdminChangeUserPasswordResult, AdminChangeUserPasswordPayload>(
      `/api/v2/users/${id}/change-password`,
      {
        newPassword: payload.newPassword,
        confirmPassword: payload.confirmPassword,
        signOutOtherSessions: payload.signOutOtherSessions ?? true,
      }
    );
  };

  const resendOnboardingEmail = async (
    id: string,
    payload: ResendOnboardingEmailPayload = { resetTemporaryPassword: true }
  ): Promise<ResendOnboardingEmailResult> => {
    return post<ResendOnboardingEmailResult, ResendOnboardingEmailPayload>(
      `/api/v2/users/${id}/resend-onboarding`,
      payload
    );
  };

  return {
    useUsers,
    useUser,
    useCurrentUserProfile,
    createUser,
    syncClerkUsers,
    updateUser,
    updateUserSuperAdmin,
    deleteUser,
    changeUserEmail,
    changeUserPassword,
    resendOnboardingEmail,
  };
}
