import { apiClient } from '../apiClient';
import {
  ApiResponse,
  ApplicationFeedbackStatusDto,
  FeedbackDto,
  NtcCsmClientType,
  NtcCsmLikertValue,
  NtcCsmSurveyRatings,
  SubmitFeedbackPayload,
} from '../types';
import { safeAsync } from '../utils/safeAsync';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isApplicationFeedbackStatusDto(value: unknown): value is ApplicationFeedbackStatusDto {
  if (!isRecord(value)) return false;
  return (
    typeof value.applicationId === 'string' &&
    typeof value.requireFeedbackBeforeRelease === 'boolean' &&
    typeof value.hasSubmittedFeedback === 'boolean'
  );
}

function isClientType(value: unknown): value is NtcCsmClientType {
  return value === 'Citizen' || value === 'Business' || value === 'Government';
}

function isLikertValue(value: unknown): value is NtcCsmLikertValue {
  return (
    value === 1 ||
    value === 2 ||
    value === 3 ||
    value === 4 ||
    value === 5 ||
    value === 'NA'
  );
}

function isOneToFour(value: unknown): value is 1 | 2 | 3 | 4 {
  return value === 1 || value === 2 || value === 3 || value === 4;
}

function isOneToFive(value: unknown): value is 1 | 2 | 3 | 4 | 5 {
  return value === 1 || value === 2 || value === 3 || value === 4 || value === 5;
}

export function parseNtcCsmSurveyRatings(json?: string | null): NtcCsmSurveyRatings | null {
  if (typeof json !== 'string' || json.trim().length === 0) return null;
  try {
    const parsed: unknown = JSON.parse(json);
    if (!isRecord(parsed)) return null;
    if (
      !isClientType(parsed.clientType) ||
      !isOneToFour(parsed.cc1) ||
      !isOneToFive(parsed.cc2) ||
      !isOneToFour(parsed.cc3) ||
      !isOneToFive(parsed.sqd0) ||
      !isLikertValue(parsed.sqd1) ||
      !isLikertValue(parsed.sqd2) ||
      !isLikertValue(parsed.sqd3) ||
      !isLikertValue(parsed.sqd4) ||
      !isLikertValue(parsed.sqd5) ||
      !isLikertValue(parsed.sqd6) ||
      !isLikertValue(parsed.sqd7) ||
      !isLikertValue(parsed.sqd8)
    ) {
      return null;
    }

    const sexVal =
      parsed.sex === 'Male' || parsed.sex === 'Female' || parsed.sex === 'PreferNotToSay'
        ? parsed.sex
        : '';

    const channelVal =
      parsed.channel === 'Online' || parsed.channel === 'WalkIn' ? parsed.channel : undefined;

    return {
      clientType: parsed.clientType,
      sex: sexVal,
      age: typeof parsed.age === 'string' ? parsed.age : undefined,
      regionOfResidence:
        typeof parsed.regionOfResidence === 'string' ? parsed.regionOfResidence : undefined,
      cc1: parsed.cc1,
      cc2: parsed.cc2,
      cc3: parsed.cc3,
      sqd0: parsed.sqd0,
      sqd1: parsed.sqd1,
      sqd2: parsed.sqd2,
      sqd3: parsed.sqd3,
      sqd4: parsed.sqd4,
      sqd5: parsed.sqd5,
      sqd6: parsed.sqd6,
      sqd7: parsed.sqd7,
      sqd8: parsed.sqd8,
      channel: channelVal,
    };
  } catch {
    return null;
  }
}

export const feedbackService = {
  getApplicationFeedbackStatus: async (
    applicationId: string
  ): Promise<[ApplicationFeedbackStatusDto | null, string | null]> => {
    const cleanId = applicationId.trim();
    if (cleanId.length === 0) {
      return [null, 'Application ID is required.'];
    }

    return safeAsync(async () => {
      const response = await apiClient.get<
        ApiResponse<ApplicationFeedbackStatusDto> | ApplicationFeedbackStatusDto
      >(`/api/v2/feedback/application/${encodeURIComponent(cleanId)}/status`);
      const payload = response.data;
      if (isRecord(payload) && 'data' in payload && isApplicationFeedbackStatusDto(payload.data)) {
        return payload.data;
      }
      if (isApplicationFeedbackStatusDto(payload)) {
        return payload;
      }
      return {
        applicationId: cleanId,
        requireFeedbackBeforeRelease: true,
        hasSubmittedFeedback: false,
      };
    });
  },

  submitApplicationReleaseFeedback: async (
    payload: SubmitFeedbackPayload
  ): Promise<[FeedbackDto | null, string | null]> => {
    return safeAsync(async () => {
      const response = await apiClient.post<FeedbackDto>('/api/v2/feedback', payload);
      return response.data;
    });
  },
};
