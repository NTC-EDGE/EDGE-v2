import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Platform } from 'react-native';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as DocumentPicker from 'expo-document-picker';
import {
  buildLegacyErrorRowsCsv,
  buildLegacyImportXlsxTemplate,
  legacyImportService,
  LegacyImportBatchesPageDto,
  LegacyImportCommitResultDto,
  LegacyImportFailedRowDto,
  LegacyImportOrphanChildRowDto,
  LegacyImportRowInputDto,
  LegacyImportRowValidationDto,
  LegacyImportServiceSchemaDto,
  LegacyImportValidationResultDto,
  parseLegacyImportFileBytes,
  resolveEffectiveTenantId,
  useAdminServices,
} from '@edge/api';
import { toast } from '@edge/ui';
import { useAuthContext } from '../../auth/context/AuthContext';
import {
  legacyImportConfigSchema,
  LegacyImportConfigValues,
  LegacyPageSize,
  LegacyPreviewStatusFilter,
} from '../schemas/legacyImportSchema';

const CHUNK_SIZE = 250;

export interface LegacyImportServiceOption {
  id: string;
  code: string;
  name: string;
  label: string;
}

function triggerBrowserDownload(bytesOrText: Uint8Array | string, filename: string, mimeType: string): void {
  if (Platform.OS !== 'web' || typeof window === 'undefined' || typeof document === 'undefined') {
    return;
  }
  const part: BlobPart =
    typeof bytesOrText === 'string'
      ? bytesOrText
      : bytesOrText.slice().buffer;
  const blob = new Blob([part], { type: mimeType });
  const url = window.URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => window.URL.revokeObjectURL(url), 10000);
}

export function useLegacyImport() {
  const { user } = useAuthContext();
  const activeTenantId = resolveEffectiveTenantId(user?.tenantId) ?? undefined;

  const { services } = useAdminServices({ pageSize: 200 });

  const form = useForm<LegacyImportConfigValues>({
    resolver: zodResolver(legacyImportConfigSchema),
    defaultValues: {
      sourceSystem: 'MS Access',
      serviceId: '',
      serviceVariantId: '',
      skipDuplicates: true,
    },
  });

  const watchedServiceId = form.watch('serviceId');
  const watchedVariantId = form.watch('serviceVariantId');

  const [activeTab, setActiveTab] = useState<'upload' | 'history'>('upload');
  const [templateSchema, setTemplateSchema] = useState<LegacyImportServiceSchemaDto | null>(null);
  const [isLoadingSchema, setIsLoadingSchema] = useState(false);
  const [schemaError, setSchemaError] = useState<string | null>(null);

  const [uploadedFileName, setUploadedFileName] = useState<string | null>(null);
  const [parsedRows, setParsedRows] = useState<LegacyImportRowInputDto[]>([]);
  const [orphanChildRows, setOrphanChildRows] = useState<LegacyImportOrphanChildRowDto[]>([]);
  const [validation, setValidation] = useState<LegacyImportValidationResultDto | null>(null);
  const [isValidating, setIsValidating] = useState(false);
  const [isCommitting, setIsCommitting] = useState(false);
  const [progressLabel, setProgressLabel] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [commitResult, setCommitResult] = useState<LegacyImportCommitResultDto | null>(null);

  // Preview pagination & status filter
  const [statusFilter, setStatusFilter] = useState<LegacyPreviewStatusFilter>('All');
  const [previewPage, setPreviewPage] = useState(1);
  const [previewPageSize, setPreviewPageSize] = useState<LegacyPageSize>(10);

  // Import batch history state
  const [batchesPage, setBatchesPage] = useState<LegacyImportBatchesPageDto | null>(null);
  const [isLoadingBatches, setIsLoadingBatches] = useState(false);
  const [historyPage, setHistoryPage] = useState(1);
  const [historyPageSize, setHistoryPageSize] = useState<LegacyPageSize>(10);

  const schemaRequestSeqRef = useRef(0);

  const serviceOptions = useMemo<LegacyImportServiceOption[]>(() => {
    return services
      .map((s) => {
        const code = typeof s.code === 'string' ? s.code.trim() : '';
        const name = s.name.trim();
        return {
          id: s.id,
          code,
          name,
          label: code.length > 0 ? `${code} - ${name}` : name,
        };
      })
      .filter((opt) => opt.id.length > 0 && opt.name.length > 0)
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [services]);

  // Fetch Form Builder template schema whenever Service or Variant changes
  useEffect(() => {
    const trimmedServiceId = watchedServiceId.trim();
    if (trimmedServiceId.length === 0) {
      setTemplateSchema(null);
      setSchemaError(null);
      setIsLoadingSchema(false);
      return;
    }

    const reqSeq = ++schemaRequestSeqRef.current;
    setIsLoadingSchema(true);
    setSchemaError(null);

    void (async () => {
      const [schema, err] = await legacyImportService.getTemplateSchema({
        serviceId: trimmedServiceId,
        serviceVariantId: watchedVariantId.trim() || undefined,
        tenantId: activeTenantId,
      });

      if (reqSeq !== schemaRequestSeqRef.current) return;

      setIsLoadingSchema(false);
      if (err !== null || schema === null) {
        setTemplateSchema(null);
        setSchemaError(err ?? 'Unable to load Form Builder template schema for this service.');
        return;
      }

      setTemplateSchema(schema);
      if (
        watchedVariantId.trim().length === 0 &&
        typeof schema.selectedVariantId === 'string' &&
        schema.selectedVariantId.length > 0
      ) {
        form.setValue('serviceVariantId', schema.selectedVariantId);
      }
    })();
  }, [watchedServiceId, watchedVariantId, activeTenantId, form]);

  const handleSelectService = useCallback(
    (nextServiceId: string) => {
      form.setValue('serviceId', nextServiceId, { shouldValidate: true });
      form.setValue('serviceVariantId', '');
      // Reset any uploaded preview from a different service
      setUploadedFileName(null);
      setParsedRows([]);
      setOrphanChildRows([]);
      setValidation(null);
      setCommitResult(null);
      setErrorBanner(null);
      setStatusFilter('All');
      setPreviewPage(1);
    },
    [form]
  );

  const handleSelectVariant = useCallback(
    (nextVariantId: string) => {
      form.setValue('serviceVariantId', nextVariantId);
      setUploadedFileName(null);
      setParsedRows([]);
      setOrphanChildRows([]);
      setValidation(null);
      setCommitResult(null);
      setErrorBanner(null);
      setStatusFilter('All');
      setPreviewPage(1);
    },
    [form]
  );

  const loadBatches = useCallback(
    async (page = historyPage, pageSize = historyPageSize) => {
      setIsLoadingBatches(true);
      const [data, err] = await legacyImportService.getBatches({
        tenantId: activeTenantId,
        page,
        pageSize,
      });
      setIsLoadingBatches(false);
      if (err === null && data !== null) {
        setBatchesPage(data);
        setHistoryPage(page);
        setHistoryPageSize(pageSize);
      }
    },
    [activeTenantId, historyPage, historyPageSize]
  );

  useEffect(() => {
    if (activeTab === 'history') {
      void loadBatches(historyPage, historyPageSize);
    }
  }, [activeTab, historyPage, historyPageSize, loadBatches]);

  const handleDownloadTemplate = useCallback(() => {
    if (templateSchema === null) {
      toast.info('Select a service first to download its formatted Excel template.');
      return;
    }

    const values = form.getValues();
    const template = buildLegacyImportXlsxTemplate(templateSchema, {
      defaultSourceSystem: values.sourceSystem || 'MS Access',
    });

    if (Platform.OS === 'web') {
      triggerBrowserDownload(
        template.bytes,
        template.filename,
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      toast.success(`Downloaded ${template.filename}`);
    } else {
      toast.info('Excel template download is available on web browsers.');
    }
  }, [form, templateSchema]);

  const validateParsedWorkbook = useCallback(
    async (
      rows: LegacyImportRowInputDto[],
      orphans: LegacyImportOrphanChildRowDto[],
      filename: string,
      schema: LegacyImportServiceSchemaDto
    ) => {
      setIsValidating(true);
      setErrorBanner(null);
      setCommitResult(null);
      setUploadedFileName(filename);
      setParsedRows(rows);
      setOrphanChildRows(orphans);
      setStatusFilter('All');
      setPreviewPage(1);

      const values = form.getValues();
      const aggregatedRows: LegacyImportRowValidationDto[] = [];
      let validCount = 0;
      let duplicateCount = 0;
      let errorCount = 0;
      let matchedClientCount = 0;
      let totalChildRows = 0;

      for (let start = 0; start < rows.length; start += CHUNK_SIZE) {
        const chunk = rows.slice(start, start + CHUNK_SIZE);
        setProgressLabel(
          rows.length > CHUNK_SIZE
            ? `Validating rows ${start + 1}–${Math.min(rows.length, start + chunk.length)} of ${rows.length}...`
            : `Validating ${rows.length} row(s)...`
        );

        const [res, err] = await legacyImportService.validateBatch({
          targetTenantId: activeTenantId,
          serviceId: schema.serviceId,
          serviceVariantId: values.serviceVariantId.trim() || schema.selectedVariantId || undefined,
          sourceSystem: values.sourceSystem,
          rows: chunk,
          orphanChildRows: start === 0 ? orphans : undefined,
        });

        if (err !== null || res === null) {
          setIsValidating(false);
          setProgressLabel(null);
          setErrorBanner(err ?? 'Unable to validate uploaded rows.');
          setValidation(null);
          return;
        }

        aggregatedRows.push(...res.rows);
        validCount += res.validCount;
        duplicateCount += res.duplicateCount;
        errorCount += res.errorCount;
        matchedClientCount += res.matchedClientCount;
        totalChildRows += res.totalChildRows;
      }

      setIsValidating(false);
      setProgressLabel(null);
      setValidation({
        serviceId: schema.serviceId,
        serviceName: schema.serviceName,
        serviceVariantId: schema.selectedVariantId,
        serviceVariantName: schema.selectedVariantName,
        totalRows: aggregatedRows.length,
        validCount,
        duplicateCount,
        errorCount,
        matchedClientCount,
        totalChildRows,
        orphanChildRows: orphans,
        rows: aggregatedRows,
      });
    },
    [activeTenantId, form]
  );

  const processFileBytes = useCallback(
    async (bytes: Uint8Array, filename: string) => {
      setErrorBanner(null);
      if (templateSchema === null) {
        setErrorBanner('Select a target service in Step 1 before uploading a file.');
        return;
      }

      try {
        const values = form.getValues();
        const parsed = await parseLegacyImportFileBytes(bytes, templateSchema, {
          defaultSourceSystem: values.sourceSystem.trim() || 'MS Access',
        });

        if (parsed.rows.length === 0) {
          setErrorBanner('No transaction rows were found in that file. Make sure you kept the Transactions header row.');
          return;
        }

        await validateParsedWorkbook(parsed.rows, parsed.orphanChildRows, filename, templateSchema);
      } catch {
        setErrorBanner('Could not read the uploaded spreadsheet. Upload a valid .xlsx or .csv file.');
      }
    },
    [form, templateSchema, validateParsedWorkbook]
  );

  const handlePickFile = useCallback(async () => {
    setErrorBanner(null);
    if (templateSchema === null) {
      setErrorBanner('Select a target service in Step 1 first.');
      return;
    }
    try {
      const picked = await DocumentPicker.getDocumentAsync({
        type: [
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'text/csv',
          'application/vnd.ms-excel',
          '*/*',
        ],
        copyToCacheDirectory: true,
        multiple: false,
      });

      if (picked.canceled || !Array.isArray(picked.assets) || picked.assets.length === 0) {
        return;
      }

      const asset = picked.assets[0];
      const fileName = asset.name || 'legacy_transactions.xlsx';
      let buffer: ArrayBuffer | null = null;
      if (asset.file instanceof Blob) {
        buffer = await asset.file.arrayBuffer();
      } else if (typeof asset.uri === 'string' && asset.uri.length > 0) {
        const res = await fetch(asset.uri);
        buffer = await res.arrayBuffer();
      }

      if (buffer === null || buffer.byteLength === 0) {
        setErrorBanner('The selected file is empty.');
        return;
      }

      await processFileBytes(new Uint8Array(buffer), fileName);
    } catch {
      setErrorBanner('Unable to open the selected file.');
    }
  }, [processFileBytes, templateSchema]);

  const handleDropWebFile = useCallback(
    async (file: File) => {
      if (templateSchema === null) {
        setErrorBanner('Select a target service in Step 1 first.');
        return;
      }
      const buffer = await file.arrayBuffer();
      if (buffer.byteLength === 0) {
        setErrorBanner('The dropped file is empty.');
        return;
      }
      await processFileBytes(new Uint8Array(buffer), file.name || 'legacy_transactions.xlsx');
    },
    [processFileBytes, templateSchema]
  );

  const handleCommitImport = useCallback(async () => {
    if (parsedRows.length === 0 || validation === null || templateSchema === null || isCommitting) {
      return;
    }

    const validOk = await form.trigger(['sourceSystem', 'serviceId']);
    if (!validOk) return;

    const values = form.getValues();
    const rowsByNumber = new Map<number, LegacyImportRowInputDto>();
    for (const r of parsedRows) {
      rowsByNumber.set(r.rowNumber, r);
    }

    const eligibleRows: LegacyImportRowInputDto[] = [];
    for (const v of validation.rows) {
      if (v.status === 'Error') continue;
      if (v.status === 'Duplicate' && values.skipDuplicates) continue;
      const match = rowsByNumber.get(v.rowNumber);
      if (match !== undefined) {
        eligibleRows.push(match);
      }
    }

    if (eligibleRows.length === 0) {
      setErrorBanner('There are no eligible rows to import. Fix validation errors or adjust duplicate handling.');
      return;
    }

    setIsCommitting(true);
    setErrorBanner(null);

    const sharedBatchCode = `LEG-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${Math.random()
      .toString(36)
      .slice(2, 8)
      .toUpperCase()}`;

    let totalProcessed = 0;
    let importedCount = 0;
    let skippedDuplicateCount = values.skipDuplicates ? validation.duplicateCount : 0;
    let failedCount = validation.errorCount;
    let linkedClientCount = 0;
    const failedRows: LegacyImportFailedRowDto[] = [];

    for (let start = 0; start < eligibleRows.length; start += CHUNK_SIZE) {
      const chunk = eligibleRows.slice(start, start + CHUNK_SIZE);
      setProgressLabel(
        `Importing ${Math.min(eligibleRows.length, start + chunk.length)} of ${eligibleRows.length} record(s)...`
      );

      const [res, err] = await legacyImportService.commitBatch({
        targetTenantId: activeTenantId,
        serviceId: templateSchema.serviceId,
        serviceVariantId: values.serviceVariantId.trim() || templateSchema.selectedVariantId || undefined,
        sourceSystem: values.sourceSystem.trim() || 'MS Access',
        batchCode: sharedBatchCode,
        skipDuplicates: values.skipDuplicates,
        rows: chunk,
      });

      if (err !== null || res === null) {
        setIsCommitting(false);
        setProgressLabel(null);
        setErrorBanner(err ?? 'Import interrupted while saving records.');
        return;
      }

      totalProcessed += res.totalProcessed;
      importedCount += res.importedCount;
      skippedDuplicateCount += res.skippedDuplicateCount;
      failedCount += res.failedCount;
      linkedClientCount += res.linkedClientCount;
      failedRows.push(...res.failedRows);
    }

    setIsCommitting(false);
    setProgressLabel(null);
    setCommitResult({
      batchCode: sharedBatchCode,
      sourceSystem: values.sourceSystem.trim() || 'MS Access',
      totalProcessed,
      importedCount,
      skippedDuplicateCount,
      failedCount,
      linkedClientCount,
      importedAtUtc: new Date().toISOString(),
      failedRows,
    });
    toast.success(`Imported ${importedCount} legacy transaction(s) into NTC-EDGE.`);
    void loadBatches(1, historyPageSize);
  }, [parsedRows, validation, templateSchema, isCommitting, form, activeTenantId, loadBatches, historyPageSize]);

  const handleDownloadErrorRows = useCallback(() => {
    if (validation === null || parsedRows.length === 0) return;
    const csv = buildLegacyErrorRowsCsv(parsedRows, validation.rows, templateSchema);
    triggerBrowserDownload(csv, 'NTC_EDGE_Legacy_Import_Errors.csv', 'text/csv;charset=utf-8;');
  }, [parsedRows, validation, templateSchema]);

  const handleResetUpload = useCallback(() => {
    setUploadedFileName(null);
    setParsedRows([]);
    setOrphanChildRows([]);
    setValidation(null);
    setCommitResult(null);
    setErrorBanner(null);
    setProgressLabel(null);
    setStatusFilter('All');
    setPreviewPage(1);
  }, []);

  const parsedRowsByNumber = useMemo<Map<number, LegacyImportRowInputDto>>(() => {
    const map = new Map<number, LegacyImportRowInputDto>();
    for (const r of parsedRows) {
      map.set(r.rowNumber, r);
    }
    return map;
  }, [parsedRows]);

  const filteredPreviewRows = useMemo<LegacyImportRowValidationDto[]>(() => {
    if (validation === null) return [];
    if (statusFilter === 'All') return validation.rows;
    return validation.rows.filter((r) => r.status === statusFilter);
  }, [validation, statusFilter]);

  const previewTotalPages = Math.max(1, Math.ceil(filteredPreviewRows.length / previewPageSize));
  const safePreviewPage = Math.min(previewPage, previewTotalPages);
  const paginatedPreviewRows = useMemo<LegacyImportRowValidationDto[]>(() => {
    const start = (safePreviewPage - 1) * previewPageSize;
    return filteredPreviewRows.slice(start, start + previewPageSize);
  }, [filteredPreviewRows, safePreviewPage, previewPageSize]);

  return {
    form,
    activeTab,
    setActiveTab,
    serviceOptions,
    templateSchema,
    isLoadingSchema,
    schemaError,
    handleSelectService,
    handleSelectVariant,
    uploadedFileName,
    parsedRows,
    parsedRowsByNumber,
    orphanChildRows,
    validation,
    isValidating,
    isCommitting,
    progressLabel,
    errorBanner,
    commitResult,
    statusFilter,
    setStatusFilter: (next: LegacyPreviewStatusFilter) => {
      setStatusFilter(next);
      setPreviewPage(1);
    },
    previewPage: safePreviewPage,
    setPreviewPage,
    previewPageSize,
    setPreviewPageSize: (next: LegacyPageSize) => {
      setPreviewPageSize(next);
      setPreviewPage(1);
    },
    previewTotalPages,
    filteredPreviewCount: filteredPreviewRows.length,
    paginatedPreviewRows,
    batchesPage,
    isLoadingBatches,
    historyPage,
    setHistoryPage,
    historyPageSize,
    setHistoryPageSize: (next: LegacyPageSize) => {
      setHistoryPageSize(next);
      setHistoryPage(1);
    },
    loadBatches,
    handleDownloadTemplate,
    handlePickFile,
    handleDropWebFile,
    handleCommitImport,
    handleDownloadErrorRows,
    handleResetUpload,
  };
}
