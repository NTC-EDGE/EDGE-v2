import { apiClient } from '../apiClient';
import { safeAsync } from '../utils/safeAsync';
import { PaginatedApiResponse } from '../types';

export interface CreateUserApiRequest {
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

export interface CreateUserApiResponse {
  id: string;
  authUserId: string;
  email: string;
  firstName: string;
  lastName: string;
  middleName?: string;
  suffix?: string;
  contactNumber?: string;
  roleKey: string;
  tenantId?: string;
  jobTitle?: string;
  level?: string;
  division?: string;
  position?: string;
  designation?: string;
  isSuperAdmin: boolean;
  invitationSent?: boolean;
  welcomeEmailSent?: boolean;
  emailDeliveryMessage?: string | null;
  temporaryPassword?: string | null;
  resolvedRedirectUrl?: string | null;
  hasTransactions?: boolean;
  createdAt: string;
}

export interface AdminChangeUserPasswordRequest {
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

export interface ResendOnboardingEmailRequest {
  tenantId?: string;
  resetTemporaryPassword?: boolean;
  redirectUrl?: string;
}

export interface ResendOnboardingEmailResponse {
  userId: string;
  email: string;
  succeeded: boolean;
  simulated: boolean;
  message: string;
  errorDetail?: string | null;
  temporaryPassword?: string | null;
  resolvedRedirectUrl?: string | null;
}

export interface UpdateUserApiRequest {
  id: string;
  firstName: string;
  lastName: string;
  email?: string;
  middleName?: string;
  suffix?: string;
  contactNumber?: string;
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
}

export interface CurrentUserDetailedProfileDto {
  id: string;
  authUserId: string;
  email: string;
  firstName: string;
  lastName: string;
  middleName?: string;
  suffix?: string;
  contactNumber?: string;
  dateOfBirth?: string;
  sex?: string;
  nationality?: string;
  height?: number;
  weight?: number;
  schoolAttended?: string;
  courseTaken?: string;
  profilePicture?: string;
  eSignature?: string;
  isSuperAdmin: boolean;
  isInternalUser?: boolean;
  canSubmitApplication?: boolean;
  staffAssignment?: {
    tenantId?: string;
    roleName?: string;
    division?: string;
    position?: string;
    designation?: string;
    jobTitle?: string;
    level?: string;
  } | null;
  address?: {
    street?: string;
    unit?: string;
    zipCode?: string;
    barangayId?: string;
  };
  company?: {
    id?: string;
    name?: string;
    registrationNumber?: string;
    address?: string;
    contactNumber?: string;
    email?: string;
    entityType?: string;
  } | null;
}

export interface UpdateMyProfileApiRequest {
  firstName?: string;
  lastName?: string;
  middleName?: string;
  suffix?: string;
  contactNumber?: string;
  dateOfBirth?: string | null;
  sex?: string;
  nationality?: string;
  height?: number | null;
  weight?: number | null;
  schoolAttended?: string;
  courseTaken?: string;
  street?: string;
  unit?: string;
  zipCode?: string;
  barangayId?: string | null;
  eSignature?: string;
  companyName?: string;
  companyRegistrationNumber?: string;
  companyAddress?: string;
  companyContactNumber?: string;
  companyEmail?: string;
}

function isCreateUserApiResponse(item: unknown): item is CreateUserApiResponse {
  return typeof item === 'object' && item !== null && 'id' in item;
}

export const userService = {
  /**
   * Fetch the currently authenticated user's own detailed profile
   */
  async getMyProfile() {
    return safeAsync(async () => {
      const response = await apiClient.get<CurrentUserDetailedProfileDto>('/api/v2/users/me/profile');
      return response.data;
    }, 'Failed to fetch current user profile');
  },

  /**
   * Update the currently authenticated user's own personal profile details
   */
  async updateMyProfile(data: UpdateMyProfileApiRequest) {
    return safeAsync(async () => {
      const response = await apiClient.patch<CreateUserApiResponse>('/api/v2/users/me/profile', data);
      return response.data;
    }, 'Failed to update profile details');
  },
  /**
   * Create a new employee / staff user via Clerk and sync database records
   */
  async createUser(data: CreateUserApiRequest) {
    return safeAsync(async () => {
      const response = await apiClient.post<CreateUserApiResponse>('/api/v2/users', data);
      return response.data;
    }, 'Failed to create user account');
  },

  /**
   * Update an existing user / employee record and tenant membership
   */
  async updateUser(id: string, data: UpdateUserApiRequest) {
    return safeAsync(async () => {
      const response = await apiClient.put<CreateUserApiResponse>(`/api/v2/users/${id}`, data);
      return response.data;
    }, 'Failed to update user account');
  },

  /**
   * Resend staff onboarding email (optionally issuing a fresh temporary password)
   */
  async resendOnboardingEmail(id: string, data?: ResendOnboardingEmailRequest) {
    return safeAsync(async () => {
      const response = await apiClient.post<ResendOnboardingEmailResponse>(
        `/api/v2/users/${id}/resend-onboarding`,
        data ?? { resetTemporaryPassword: true }
      );
      return response.data;
    }, 'Failed to resend onboarding email');
  },

  /**
   * Change a user's primary login email in database and identity provider
   */
  async changeUserEmail(id: string, newEmail: string, newPassword?: string) {
    return safeAsync(async () => {
      const response = await apiClient.post<
        CreateUserApiResponse & {
          passwordProvisioned?: boolean;
          temporaryPassword?: string | null;
          emailNotificationSent?: boolean;
          message?: string;
        }
      >(`/api/v2/users/${id}/change-email`, {
        newEmail,
        newPassword: newPassword && newPassword.trim().length > 0 ? newPassword.trim() : undefined,
      });
      return response.data;
    }, 'Failed to change login email');
  },

  /**
   * Request a 6-digit verification code sent to the new email address for self-service email change
   */
  async requestMyEmailChangeCode(newEmail: string) {
    return safeAsync(async () => {
      const response = await apiClient.post<{
        newEmail: string;
        codeSent: boolean;
        expiresInMinutes: number;
        message: string;
      }>('/api/v2/users/me/change-email/request-code', {
        newEmail,
      });
      return response.data;
    }, 'Failed to send verification code');
  },

  /**
   * Confirm self-service login email change using the 6-digit verification code
   */
  async confirmMyEmailChange(newEmail: string, code: string, newPassword?: string) {
    return safeAsync(async () => {
      const response = await apiClient.post<
        CreateUserApiResponse & {
          passwordProvisioned?: boolean;
          temporaryPassword?: string | null;
          emailNotificationSent?: boolean;
          message?: string;
        }
      >('/api/v2/users/me/change-email/confirm', {
        newEmail,
        code,
        newPassword: newPassword && newPassword.trim().length > 0 ? newPassword.trim() : undefined,
      });
      return response.data;
    }, 'Failed to update login email');
  },

  /**
   * Fetch all users from database
   */
  async getUsers() {
    return safeAsync(async () => {
      const response = await apiClient.get<PaginatedApiResponse<CreateUserApiResponse> | CreateUserApiResponse[]>('/api/v2/users?pageSize=100');
      const data = response.data;
      if (Array.isArray(data)) {
        return data.filter(isCreateUserApiResponse);
      }
      if (typeof data === 'object' && data !== null) {
        if ('data' in data && Array.isArray(data.data)) {
          return data.data.filter(isCreateUserApiResponse);
        }
        if ('items' in data && Array.isArray(data.items)) {
          return data.items.filter(isCreateUserApiResponse);
        }
      }
      return [];
    }, 'Failed to fetch users');
  },

  /**
   * Set a new sign-in password for a user account (write-only; never reveals existing password)
   */
  async adminChangeUserPassword(id: string, payload: AdminChangeUserPasswordRequest) {
    return safeAsync(async () => {
      const response = await apiClient.post<AdminChangeUserPasswordResult>(
        `/api/v2/users/${id}/change-password`,
        {
          newPassword: payload.newPassword,
          confirmPassword: payload.confirmPassword,
          signOutOtherSessions: payload.signOutOtherSessions ?? true,
        }
      );
      return response.data;
    }, 'Failed to update user password');
  },

  /**
   * Delete a user by ID
   */
  async deleteUser(id: string) {
    return safeAsync(async () => {
      const response = await apiClient.delete(`/api/v2/users/${id}`);
      return response.data;
    }, 'Failed to delete user');
  },
};
