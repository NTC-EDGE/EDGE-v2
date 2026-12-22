import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as DocumentPicker from 'expo-document-picker';
import {
  InternalLicenseVerificationItemDto,
  InternalLicenseVerificationSearchResultDto,
  InternalVerificationStatusFilter,
  isGuid,
  useRegions,
  verificationService,
} from '@edge/api';
import {
  decodeQrFromImageBlob,
  normalizeScannedVerificationCode,
  useWebCameraQrScanner,
} from '../../../shared/qr';
import {
  DocumentTypeFilter,
  licenseVerificationSearchSchema,
  LicenseVerificationSearchValues,
  VerificationPageSize,
} from '../schemas/licenseVerificationSchema';

export interface UseLicenseVerificationOptions {
  initialQuery?: string;
  autoSearchInitial?: boolean;
  isActive?: boolean;
}

const DEFAULT_PAGE_SIZE: VerificationPageSize = 10;

export function useLicenseVerification(options: UseLicenseVerificationOptions = {}) {
  const { initialQuery = '', autoSearchInitial = false, isActive = true } = options;

  const { options: regionOptions } = useRegions(true);

  const form = useForm<LicenseVerificationSearchValues>({
    resolver: zodResolver(licenseVerificationSearchSchema),
    defaultValues: {
      query: initialQuery,
      documentType: 'All',
      status: 'All',
      regionId: '',
    },
  });

  const [result, setResult] = useState<InternalLicenseVerificationSearchResultDto | null>(null);
  const [selectedItem, setSelectedItem] = useState<InternalLicenseVerificationItemDto | null>(null);
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [hasSearched, setHasSearched] = useState(false);
  const [isScanningImage, setIsScanningImage] = useState(false);
  const [scannerFeedback, setScannerFeedback] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<VerificationPageSize>(DEFAULT_PAGE_SIZE);

  const cameraHostId = useRef(`edge-verify-qr-${Math.random().toString(36).slice(2, 9)}`).current;
  const autoSearchedRef = useRef<string | null>(null);

  const executeSearch = useCallback(
    async (
      rawQuery: string,
      overrides?: {
        documentType?: DocumentTypeFilter;
        status?: InternalVerificationStatusFilter;
        regionId?: string;
        page?: number;
        pageSize?: VerificationPageSize;
      }
    ) => {
      const cleaned = rawQuery.trim();
      if (cleaned.length < 2) {
        form.setError('query', {
          type: 'manual',
          message: 'Enter at least 2 characters (license, permit, certificate, call sign, QR code, or name).',
        });
        return;
      }

      form.clearErrors('query');
      const currentValues = form.getValues();
      const effectiveDocType = overrides?.documentType ?? currentValues.documentType;
      const effectiveStatus = overrides?.status ?? currentValues.status;
      const effectiveRegionId = overrides?.regionId ?? currentValues.regionId;
      const effectivePage = overrides?.page ?? 1;
      const effectivePageSize = overrides?.pageSize ?? pageSize;

      setIsSearching(true);
      setSearchError(null);
      setScannerFeedback(null);

      const [data, err] = await verificationService.searchIssuedDocuments({
        query: cleaned,
        documentType: effectiveDocType !== 'All' ? effectiveDocType : undefined,
        status: effectiveStatus !== 'All' ? effectiveStatus : undefined,
        regionId: isGuid(effectiveRegionId) ? effectiveRegionId : undefined,
        page: effectivePage,
        pageSize: effectivePageSize,
      });

      setIsSearching(false);
      setHasSearched(true);
      setPage(effectivePage);
      setPageSize(effectivePageSize);

      if (err !== null || data === null) {
        setSearchError(err ?? 'Unable to search official issued records right now.');
        setResult(null);
        setSelectedItem(null);
        return;
      }

      setResult(data);
      setSelectedItem(data.items.length > 0 ? data.items[0] : null);
    },
    [form, pageSize]
  );

  const handleCameraQrDetected = useCallback(
    (scannedCode: string) => {
      const normalized = normalizeScannedVerificationCode(scannedCode);
      if (normalized.length === 0) return;
      form.setValue('query', normalized, { shouldDirty: true, shouldValidate: false });
      setScannerFeedback(`QR code detected: ${normalized}`);
      void executeSearch(normalized, { page: 1 });
    },
    [form, executeSearch]
  );

  const camera = useWebCameraQrScanner({
    hostElementId: cameraHostId,
    onQrDetected: handleCameraQrDetected,
  });

  useEffect(() => {
    if (!isActive) {
      camera.stopCamera();
    }
  }, [isActive, camera.stopCamera]);

  useEffect(() => {
    const trimmed = initialQuery.trim();
    if (!isActive || trimmed.length === 0) {
      return;
    }

    form.setValue('query', trimmed, { shouldDirty: false, shouldValidate: false });
    if (autoSearchInitial && trimmed.length >= 2 && autoSearchedRef.current !== trimmed) {
      autoSearchedRef.current = trimmed;
      void executeSearch(trimmed, { page: 1 });
    }
  }, [isActive, initialQuery, autoSearchInitial, form, executeSearch]);

  const onSubmit = form.handleSubmit((values) => {
    void executeSearch(values.query, {
      documentType: values.documentType,
      status: values.status,
      regionId: values.regionId,
      page: 1,
    });
  });

  const handleSetDocumentType = useCallback(
    (docType: DocumentTypeFilter) => {
      form.setValue('documentType', docType);
      const currentQuery = form.getValues('query').trim();
      if (hasSearched && currentQuery.length >= 2) {
        void executeSearch(currentQuery, { documentType: docType, page: 1 });
      }
    },
    [form, hasSearched, executeSearch]
  );

  const handleSetStatus = useCallback(
    (status: InternalVerificationStatusFilter) => {
      form.setValue('status', status);
      const currentQuery = form.getValues('query').trim();
      if (hasSearched && currentQuery.length >= 2) {
        void executeSearch(currentQuery, { status, page: 1 });
      }
    },
    [form, hasSearched, executeSearch]
  );

  const handleSetRegionId = useCallback(
    (regionId: string) => {
      form.setValue('regionId', regionId);
      const currentQuery = form.getValues('query').trim();
      if (hasSearched && currentQuery.length >= 2) {
        void executeSearch(currentQuery, { regionId, page: 1 });
      }
    },
    [form, hasSearched, executeSearch]
  );

  const handlePageChange = useCallback(
    (nextPage: number) => {
      const currentQuery = form.getValues('query').trim();
      if (nextPage < 1 || currentQuery.length < 2) return;
      void executeSearch(currentQuery, { page: nextPage });
    },
    [form, executeSearch]
  );

  const handlePageSizeChange = useCallback(
    (nextSize: VerificationPageSize) => {
      setPageSize(nextSize);
      const currentQuery = form.getValues('query').trim();
      if (hasSearched && currentQuery.length >= 2) {
        void executeSearch(currentQuery, { page: 1, pageSize: nextSize });
      }
    },
    [form, hasSearched, executeSearch]
  );

  const handleUploadQrImage = useCallback(async () => {
    if (Platform.OS !== 'web') {
      setScannerFeedback('QR image scanning is available on web browsers. Enter the code manually above.');
      return;
    }

    setIsScanningImage(true);
    setScannerFeedback(null);
    setSearchError(null);

    try {
      const picked = await DocumentPicker.getDocumentAsync({
        type: ['image/*'],
        copyToCacheDirectory: true,
        multiple: false,
      });

      if (picked.canceled || !Array.isArray(picked.assets) || picked.assets.length === 0) {
        setIsScanningImage(false);
        return;
      }

      const asset = picked.assets[0];
      let imageBlob: Blob | null = null;
      if (asset.file instanceof Blob) {
        imageBlob = asset.file;
      } else if (typeof asset.uri === 'string' && asset.uri.length > 0) {
        const res = await fetch(asset.uri);
        imageBlob = await res.blob();
      }

      if (imageBlob === null) {
        setSearchError('Could not read the selected image file.');
        setIsScanningImage(false);
        return;
      }

      const decoded = await decodeQrFromImageBlob(imageBlob);
      if (decoded === null || decoded.normalizedCode.trim().length === 0) {
        setSearchError('No QR code was detected in that image. Try a clearer crop or enter the number manually.');
        setIsScanningImage(false);
        return;
      }

      const normalized = normalizeScannedVerificationCode(decoded.normalizedCode);
      form.setValue('query', normalized, { shouldDirty: true, shouldValidate: false });
      setScannerFeedback(`Decoded QR code: ${normalized}`);
      setIsScanningImage(false);
      await executeSearch(normalized, { page: 1 });
    } catch {
      setSearchError('Unable to decode QR code from the selected image.');
      setIsScanningImage(false);
    }
  }, [form, executeSearch]);

  const handleClear = useCallback(() => {
    camera.stopCamera();
    form.reset({
      query: '',
      documentType: 'All',
      status: 'All',
      regionId: '',
    });
    setResult(null);
    setSelectedItem(null);
    setSearchError(null);
    setScannerFeedback(null);
    setHasSearched(false);
    setPage(1);
    autoSearchedRef.current = null;
  }, [camera, form]);

  const totalPages =
    result !== null
      ? result.totalPages > 0
        ? result.totalPages
        : Math.max(1, Math.ceil(result.totalCount / Math.max(1, result.pageSize)))
      : 1;

  const hasPreviousPage = result !== null ? result.hasPreviousPage : page > 1;
  const hasNextPage = result !== null ? result.hasNextPage : page < totalPages;
  const rangeStart =
    result !== null && result.totalCount > 0
      ? (result.page - 1) * result.pageSize + 1
      : 0;
  const rangeEnd =
    result !== null && result.totalCount > 0
      ? Math.min(result.totalCount, rangeStart + result.items.length - 1)
      : 0;

  return {
    form,
    result,
    selectedItem,
    setSelectedItem,
    isSearching,
    searchError,
    hasSearched,
    isScanningImage,
    scannerFeedback,
    page,
    pageSize,
    totalPages,
    hasPreviousPage,
    hasNextPage,
    rangeStart,
    rangeEnd,
    regionOptions,
    cameraHostId,
    camera,
    onSubmit,
    executeSearch,
    handleSetDocumentType,
    handleSetStatus,
    handleSetRegionId,
    handlePageChange,
    handlePageSizeChange,
    handleUploadQrImage,
    handleClear,
  };
}
