import axios from 'axios';
import { apiClient } from '../apiClient';
import { safeAsync } from '../utils/safeAsync';

export interface HumanChallengeDto {
  challengeToken: string;
  prompt: string;
  expiresAtUtc: string;
  minSolveSeconds: number;
  maxAttempts?: number;
}

export interface HumanChallengeVerifyDto {
  succeeded: boolean;
  errorCode: string | null;
  message: string | null;
  verificationId: string | null;
  verificationToken: string | null;
  verifiedUntilUtc: string | null;
  attemptsRemaining: number | null;
}

interface ApiEnvelope<T> {
  succeeded: boolean;
  message?: string;
  data?: T;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function extractVerifyPayloadFromError(err: unknown): HumanChallengeVerifyDto | null {
  if (!axios.isAxiosError(err)) {
    return null;
  }
  const responseData: unknown = err.response?.data;
  if (!isRecord(responseData)) {
    return null;
  }
  const inner = isRecord(responseData['data']) ? responseData['data'] : null;
  if (inner === null) {
    return null;
  }
  return {
    succeeded: inner['succeeded'] === true,
    errorCode: typeof inner['errorCode'] === 'string' ? inner['errorCode'] : null,
    message:
      typeof inner['message'] === 'string'
        ? inner['message']
        : typeof responseData['message'] === 'string'
          ? responseData['message']
          : null,
    verificationId: typeof inner['verificationId'] === 'string' ? inner['verificationId'] : null,
    verificationToken: typeof inner['verificationToken'] === 'string' ? inner['verificationToken'] : null,
    verifiedUntilUtc: typeof inner['verifiedUntilUtc'] === 'string' ? inner['verifiedUntilUtc'] : null,
    attemptsRemaining:
      typeof inner['attemptsRemaining'] === 'number' ? inner['attemptsRemaining'] : null,
  };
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
      try {
        const response = await apiClient.post<ApiEnvelope<HumanChallengeVerifyDto>>(
          '/api/v2/auth/human-challenge/verify',
          {
            challengeToken: payload.challengeToken,
            answer: payload.answer,
            honeypot: payload.honeypot ?? '',
          }
        );
        if (response.data.data !== undefined) {
          return response.data.data;
        }
        throw new Error(response.data.message || 'Human verification failed. Please try again.');
      } catch (err: unknown) {
        const structured = extractVerifyPayloadFromError(err);
        if (structured !== null) {
          return structured;
        }
        throw err;
      }
    });
  },
};
