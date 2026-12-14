import { useApi } from './api';
import type {
  ReportLogoMetadataDto,
  ReportLogosConfigurationDto,
  ReportLogoSlot,
} from '@edge/api';

export interface SystemConfig {
  id: string;
  category: string;
  key: string;
  value: string;
  description: string;
  dataType: string;
  isPublic: boolean;
}

export interface PaginatedApiResponse<T> {
  succeeded: boolean;
  message?: string;
  data: T[];
  pageNumber: number;
  pageSize: number;
  totalPages: number;
  totalCount: number;
}

export interface UpdateSystemConfigRequest {
  key: string;
  value: string;
  category: string;
  description: string;
}

export interface SendTestEmailRequest {
  recipientEmail: string;
  emailEnabled?: boolean;
  smtpServer?: string;
  smtpPort?: number;
  useSsl?: boolean;
  smtpUsername?: string;
  smtpPassword?: string;
  fromEmail?: string;
  fromName?: string;
}

export interface SendTestEmailResult {
  succeeded: boolean;
  simulated: boolean;
  message: string;
  errorDetail: string | null;
  resolvedHost: string | null;
  resolvedPort: number;
  useSsl: boolean;
  fromAddress: string | null;
  hasCredentials: boolean;
  durationMs: number;
}

export function useSystemConfigService() {
  const { useQuery, post, put, del } = useApi();

  const useSystemConfigs = (pageNumber = 1, pageSize = 50, searchTerm?: string, category?: string) => {
    const params = new URLSearchParams();
    params.append('pageNumber', pageNumber.toString());
    params.append('pageSize', pageSize.toString());
    if (searchTerm !== undefined && searchTerm !== null && searchTerm.trim().length > 0) {
      params.append('searchTerm', searchTerm.trim());
    }
    if (category !== undefined && category !== null && category.trim().length > 0 && category !== 'ALL') {
      params.append('category', category.trim());
    }
    return useQuery<PaginatedApiResponse<SystemConfig>>(`/api/v2/system-config?${params.toString()}`);
  };

  const updateSystemConfig = async (request: UpdateSystemConfigRequest): Promise<SystemConfig> => {
    return put<SystemConfig, UpdateSystemConfigRequest>('/api/v2/system-config', request);
  };

  const useReportLogosConfiguration = () => {
    return useQuery<ReportLogosConfigurationDto>('/api/v2/system-config/report-logos');
  };

  const uploadReportLogo = async (
    slot: ReportLogoSlot,
    file: File
  ): Promise<ReportLogoMetadataDto> => {
    const formData = new FormData();
    formData.append('file', file, file.name);
    return post<ReportLogoMetadataDto, FormData>(
      `/api/v2/system-config/report-logos/${slot}`,
      formData
    );
  };

  const resetReportLogo = async (slot: ReportLogoSlot): Promise<ReportLogoMetadataDto> => {
    return del<ReportLogoMetadataDto>(`/api/v2/system-config/report-logos/${slot}`);
  };

  const sendTestEmail = async (request: SendTestEmailRequest): Promise<SendTestEmailResult> => {
    return post<SendTestEmailResult, SendTestEmailRequest>('/api/v2/system-config/email/test', request);
  };

  return {
    useSystemConfigs,
    updateSystemConfig,
    useReportLogosConfiguration,
    uploadReportLogo,
    resetReportLogo,
    sendTestEmail,
  };
}
