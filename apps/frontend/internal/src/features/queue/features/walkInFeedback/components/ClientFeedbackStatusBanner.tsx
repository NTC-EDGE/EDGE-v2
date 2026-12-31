import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from 'react-native';
import { Icon as Lucide, RADIUS, SPACING, TYPOGRAPHY, toast, useTheme } from '@edge/ui';
import { ApplicationFeedbackStatusDto, feedbackService, NtcCsmClientType } from '@edge/api';
import { WalkInFeedbackModal } from './WalkInFeedbackModal';

export interface ClientFeedbackStatusBannerProps {
  visible: boolean;
  applicationId?: string;
  tenantId?: string | null;
  referenceNumber?: string;
  serviceName?: string;
  applicantName?: string;
  applicantEmail?: string;
  defaultClientType?: NtcCsmClientType;
  hideWhileLoading?: boolean;
  onStatusChange?: (status: ApplicationFeedbackStatusDto | null) => void;
  openModalTrigger?: number;
}

export function ClientFeedbackStatusBanner({
  visible,
  applicationId,
  tenantId,
  referenceNumber,
  serviceName,
  applicantName,
  applicantEmail,
  defaultClientType = 'Citizen',
  hideWhileLoading = false,
  onStatusChange,
  openModalTrigger,
}: ClientFeedbackStatusBannerProps) {
  const { isDark } = useTheme();
  const { width } = useWindowDimensions();
  const isCompact = width < 720;

  const [status, setStatus] = useState<ApplicationFeedbackStatusDto | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [showWalkInModal, setShowWalkInModal] = useState(false);

  const loadStatus = useCallback(async () => {
    if (!visible || typeof applicationId !== 'string' || applicationId.trim().length === 0) {
      return;
    }
    setIsLoading(true);
    const [data, err] = await feedbackService.getApplicationFeedbackStatus(applicationId);
    setIsLoading(false);
    if (err === null && data !== null) {
      setStatus(data);
      if (onStatusChange !== undefined) {
        onStatusChange(data);
      }
    }
  }, [visible, applicationId, onStatusChange]);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  useEffect(() => {
    if (typeof openModalTrigger === 'number' && openModalTrigger > 0) {
      setShowWalkInModal(true);
    }
  }, [openModalTrigger]);

  if (!visible || typeof applicationId !== 'string' || applicationId.trim().length === 0) {
    return null;
  }

  if (isLoading && status === null) {
    if (hideWhileLoading) {
      return null;
    }
    return (
      <View
        style={[
          styles.banner,
          styles.loadingBanner,
          {
            backgroundColor: isDark ? '#1E293B' : '#F8FAFC',
            borderColor: isDark ? '#334155' : '#E2E8F0',
          },
        ]}
      >
        <ActivityIndicator size="small" color="#2563EB" />
        <Text style={[styles.text, { color: isDark ? '#CBD5E1' : '#475569' }]}>
          Checking client NTC CSM feedback status...
        </Text>
      </View>
    );
  }

  if (status === null) return null;

  const isCompleted = status.hasSubmittedFeedback;
  const isRequired = status.requireFeedbackBeforeRelease;

  return (
    <>
      <View
        style={[
          styles.banner,
          {
            flexDirection: isCompact ? 'column' : 'row',
            alignItems: isCompact ? 'flex-start' : 'center',
            backgroundColor: isCompleted
              ? isDark
                ? 'rgba(16, 185, 129, 0.14)'
                : '#ECFDF5'
              : isRequired
                ? isDark
                  ? 'rgba(245, 158, 11, 0.14)'
                  : '#FFFBEB'
                : isDark
                  ? '#1E293B'
                  : '#F8FAFC',
            borderColor: isCompleted
              ? isDark
                ? 'rgba(16, 185, 129, 0.35)'
                : '#A7F3D0'
              : isRequired
                ? isDark
                  ? 'rgba(245, 158, 11, 0.35)'
                  : '#FDE68A'
                : isDark
                  ? '#334155'
                  : '#E2E8F0',
          },
        ]}
      >
        <View style={styles.leftRow}>
          <Lucide
            name={isCompleted ? 'check-circle' : isRequired ? 'alert-circle' : 'clipboard'}
            size={16}
            color={isCompleted ? '#059669' : isRequired ? '#D97706' : '#64748B'}
          />
          <View style={{ flex: 1 }}>
            <Text
              style={[
                styles.title,
                {
                  color: isCompleted
                    ? isDark
                      ? '#6EE7B7'
                      : '#065F46'
                    : isRequired
                      ? isDark
                        ? '#FCD34D'
                        : '#92400E'
                      : isDark
                        ? '#E2E8F0'
                        : '#334155',
                },
              ]}
            >
              {isCompleted
                ? `NTC CSM Feedback Completed (${status.rating ?? 5}/5 ★) — Cleared for Release`
                : isRequired
                  ? 'Client NTC CSM Feedback Pending (Required Before Release)'
                  : 'Client NTC CSM Feedback Not Yet Submitted (Optional for this Region)'}
            </Text>
            {!isCompleted && (
              <Text
                style={[
                  styles.subtitle,
                  {
                    color: isDark ? '#CBD5E1' : isRequired ? '#78350F' : '#64748B',
                  },
                ]}
              >
                Online clients will be prompted before downloading their accountable form. For walk-in counter pickups, record their CSM feedback below before physical release.
              </Text>
            )}
          </View>
        </View>

        {!isCompleted && (
          <TouchableOpacity
            onPress={() => setShowWalkInModal(true)}
            activeOpacity={0.85}
            style={styles.captureBtn}
          >
            <Lucide name="edit-3" size={13} color="#FFFFFF" />
            <Text style={styles.captureBtnText}>Capture Walk-In CSM</Text>
          </TouchableOpacity>
        )}
      </View>

      <WalkInFeedbackModal
        visible={showWalkInModal}
        applicationId={applicationId}
        tenantId={tenantId ?? status.tenantId ?? null}
        referenceNumber={referenceNumber ?? status.referenceNumber ?? undefined}
        serviceName={serviceName ?? status.serviceName ?? undefined}
        applicantName={applicantName}
        applicantEmail={applicantEmail}
        defaultClientType={defaultClientType}
        onClose={() => setShowWalkInModal(false)}
        onSubmitted={(feedback) => {
          setShowWalkInModal(false);
          const nextStatus: ApplicationFeedbackStatusDto = {
            applicationId,
            tenantId: status.tenantId ?? tenantId ?? null,
            referenceNumber: status.referenceNumber ?? referenceNumber ?? null,
            serviceName: status.serviceName ?? serviceName ?? null,
            requireFeedbackBeforeRelease: status.requireFeedbackBeforeRelease,
            hasSubmittedFeedback: true,
            feedbackId: feedback.id,
            rating: feedback.rating,
            submittedAt: feedback.createdAt,
          };
          setStatus(nextStatus);
          if (onStatusChange !== undefined) {
            onStatusChange(nextStatus);
          }
          toast.success(
            'Walk-In CSM Feedback Recorded — Client satisfaction feedback has been saved and linked to this application.'
          );
        }}
      />
    </>
  );
}

const styles = StyleSheet.create({
  banner: {
    marginHorizontal: SPACING[20],
    marginTop: SPACING[10],
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: RADIUS.button,
    borderWidth: 1,
    justifyContent: 'space-between',
    gap: 10,
  },
  loadingBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-start',
  },
  leftRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    flex: 1,
  },
  title: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12.5,
    fontWeight: '700',
  },
  subtitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11.5,
    lineHeight: 16,
    marginTop: 2,
  },
  text: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
  },
  captureBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#0F2C59',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: RADIUS.button,
  },
  captureBtnText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    fontWeight: '700',
    color: '#FFFFFF',
  },
});
