import { apiClient } from '../apiClient';
import { safeAsync } from '../utils/safeAsync';

export interface HumanChallengeDto {
  challengeToken: string;
  prompt: string;
  expiresAtUtc: string;
  minSolveSeconds: number;
}

export interface HumanChallengeVerifyDto {
  succeeded: boolean;
  errorCode: string | null;
  message: string | null;
  verificationToken: string | null;
  verifiedUntilUtc: string | null;
}

interface ApiEnvelope<T> {
  succeeded: boolean;
  message?: string;
  data?: T;
}

export const humanVerificationService = {
  async issueChallenge() {
    return safeAsync(async () => {
      const response = await apiClient.get<ApiEnvelope<HumanChallengeDto>>(
        '/api/v2/auth/human-challenge'
      );
      if (!response.data.succeeded || response.data.data === undefined) {
        throw new Error(response.data.message || 'Unable to load human verification challenge.');
      }
      return response.data.data;
    });
  },

  async verifyChallenge(payload: {
    challengeToken: string;
    answer: string;
    honeypot?: string;
  }) {
    return safeAsync(async () => {
      const response = await apiClient.post<ApiEnvelope<HumanChallengeVerifyDto>>(
        '/api/v2/auth/human-challenge/verify',
        {
          challengeToken: payload.challengeToken,
          answer: payload.answer,
          honeypot: payload.honeypot ?? '',
        }
      );
      if (!response.data.succeeded || response.data.data === undefined || !response.data.data.succeeded) {
        throw new Error(
          response.data.data?.message ||
            response.data.message ||
            'Human verification failed. Please try again.'
        );
      }
      return response.data.data;
    });
  },
};
