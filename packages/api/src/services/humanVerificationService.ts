import axios from 'axios';
import { apiClient } from '../apiClient';
import { safeAsync } from '../utils/safeAsync';

export interface HumanChallengeOptionDto {
  optionId: string;
  glyphCode: string;
}

export interface HumanChallengeDto {
  challengeToken: string;
  challengeType: string;
  prompt: string;
  options: HumanChallengeOptionDto[];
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

function normalizeOptions(raw: unknown): HumanChallengeOptionDto[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const result: HumanChallengeOptionDto[] = [];
  for (const item of raw) {
    if (
      isRecord(item) &&
      typeof item['optionId'] === 'string' &&
      typeof item['glyphCode'] === 'string'
    ) {
      result.push({
        optionId: item['optionId'],
        glyphCode: item['glyphCode'],
      });
    }
  }
  return result;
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
        '/api/v2/auth/human-challenge',
        { headers: { 'X-EDGE-Silent': 'true' } }
      );
      if (!response.data.succeeded || response.data.data === undefined) {
        throw new Error(response.data.message || 'Unable to load human verification challenge.');
      }
      const raw = response.data.data;
      return {
        challengeToken: typeof raw.challengeToken === 'string' ? raw.challengeToken : '',
        challengeType: typeof raw.challengeType === 'string' ? raw.challengeType : 'icon_select',
        prompt: typeof raw.prompt === 'string' ? raw.prompt : '',
        options: normalizeOptions(raw.options),
        expiresAtUtc: typeof raw.expiresAtUtc === 'string' ? raw.expiresAtUtc : '',
        minSolveSeconds: typeof raw.minSolveSeconds === 'number' ? raw.minSolveSeconds : 2,
        maxAttempts: typeof raw.maxAttempts === 'number' ? raw.maxAttempts : 3,
      };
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
          },
          { headers: { 'X-EDGE-Silent': 'true' } }
        );
        if (response.data.data !== undefined) {
          const raw = response.data.data;
          return {
            succeeded: raw.succeeded === true,
            errorCode: typeof raw.errorCode === 'string' ? raw.errorCode : null,
            message: typeof raw.message === 'string' ? raw.message : null,
            verificationId: typeof raw.verificationId === 'string' ? raw.verificationId : null,
            verificationToken:
              typeof raw.verificationToken === 'string' ? raw.verificationToken : null,
            verifiedUntilUtc:
              typeof raw.verifiedUntilUtc === 'string' ? raw.verifiedUntilUtc : null,
            attemptsRemaining:
              typeof raw.attemptsRemaining === 'number' ? raw.attemptsRemaining : null,
          };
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
