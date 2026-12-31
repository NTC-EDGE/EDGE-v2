import React, { useEffect, useState, useCallback } from 'react';
import { StyleSheet, View } from 'react-native';
import { apiClient, sanitizeUserFacingMessage } from '@edge/api';
import { AlertToast } from '@edge/ui';

function isRecord(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null;
}

const DEFAULT_FORBIDDEN_MSG =
  'Access Denied: You do not have permission to perform this action. Please contact your system administrator.';

function parseForbiddenActionDetails(error: unknown): string {
  if (isRecord(error)) {
    const response = Reflect.get(error, 'response');
    if (isRecord(response)) {
      const data = Reflect.get(response, 'data');
      if (isRecord(data)) {
        const detail = Reflect.get(data, 'detail');
        if (typeof detail === 'string' && detail.trim().length > 0) {
          return sanitizeUserFacingMessage(detail, DEFAULT_FORBIDDEN_MSG);
        }
        const message = Reflect.get(data, 'message');
        if (typeof message === 'string' && message.trim().length > 0) {
          return sanitizeUserFacingMessage(message, DEFAULT_FORBIDDEN_MSG);
        }
        const title = Reflect.get(data, 'title');
        if (
          typeof title === 'string' &&
          title.trim().length > 0 &&
          !title.toLowerCase().includes('forbidden')
        ) {
          return sanitizeUserFacingMessage(title, DEFAULT_FORBIDDEN_MSG);
        }
      }
    }
  }
  return DEFAULT_FORBIDDEN_MSG;
}

export function ForbiddenToastProvider({ children }: { readonly children: React.ReactNode }) {
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const handleDismiss = useCallback(() => {
    setToastMessage(null);
  }, []);

  useEffect(() => {
    const interceptorId = apiClient.interceptors.response.use(
      (response) => response,
      (error: unknown) => {
        if (typeof error === 'object' && error !== null) {
          const response = (error as Record<string, unknown>)['response'];
          if (typeof response === 'object' && response !== null) {
            const status = (response as Record<string, unknown>)['status'];
            if (status === 403) {
              const details = parseForbiddenActionDetails(error);
              setToastMessage(details);
            }
          }
        }
        return Promise.reject(error);
      }
    );

    return () => {
      apiClient.interceptors.response.eject(interceptorId);
    };
  }, []);

  return (
    <View style={styles.root}>
      {toastMessage !== null && (
        <View style={styles.toastContainer}>
          <AlertToast
            message={toastMessage}
            variant="error"
            onDismiss={handleDismiss}
          />
        </View>
      )}
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  toastContainer: {
    position: 'absolute',
    top: 16,
    right: 16,
    zIndex: 9999,
    maxWidth: 400,
  },
});
