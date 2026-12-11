import { apiClient } from '../apiClient';
import type {
  ReportLogoMetadataDto,
  ReportLogosConfigurationDto,
  ReportLogoSlot,
} from '../utils/reportLogos';

export const reportLogoService = {
  getConfiguration: async (): Promise<ReportLogosConfigurationDto> => {
    const response = await apiClient.get<ReportLogosConfigurationDto>(
      '/api/v2/system-config/report-logos'
    );
    return response.data;
  },

  uploadLogo: async (
    slot: ReportLogoSlot,
    file: File
  ): Promise<ReportLogoMetadataDto> => {
    const formData = new FormData();
    formData.append('file', file);

    const response = await apiClient.post<ReportLogoMetadataDto>(
      `/api/v2/system-config/report-logos/${slot}`,
      formData,
      {
        headers: {
          'Content-Type': 'multipart/form-data',
        },
      }
    );
    return response.data;
  },

  resetLogo: async (slot: ReportLogoSlot): Promise<ReportLogoMetadataDto> => {
    const response = await apiClient.delete<ReportLogoMetadataDto>(
      `/api/v2/system-config/report-logos/${slot}`
    );
    return response.data;
  },
};
