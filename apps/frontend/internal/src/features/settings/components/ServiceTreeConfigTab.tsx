// Services & Prerequisites Client Visibility Configuration Studio
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import {
  COLORS,
  Icon as Lucide,
  RADIUS,
  SHADOWS,
  SPACING,
  SkeletonLoader,
  TYPOGRAPHY,
  toast,
  useTheme,
} from '@edge/ui';
import {
  DEFAULT_SERVICE_VISIBILITY,
  ServicePrerequisiteVisibilityDto,
  apiClient,
  safeAsync,
  updateTenantServiceVisibility,
  useAdminServices,
  useServiceCategories,
  useTenantServiceVisibility,
} from '@edge/api';
import {
  VisibilityLabelLookup,
  buildVisibilityDiffSummaryLines,
  computeServiceVisibilityDiff,
  hasIdCaseInsensitive,
  isVisibilityItemModified,
  normalizeVisibility,
  toggleHiddenId,
} from '../utils/serviceVisibilityDiff';

export interface ServiceTreeConfigTabProps {
  tenantId?: string;
  tenantName?: string;
}

interface CatalogServiceRow {
  id: string;
  name: string;
  code: string;
  category: string;
  description: string;
}

interface BackendServiceVariant {
  id: string;
  serviceId: string;
  type: string;
  description: string;
  isIndividual: boolean;
}

interface BackendRequirementItem {
  visibilityId: string;
  requirementId: string;
  serviceVariantRequirementId: string | null;
  name: string;
  description: string;
  isRequired: boolean;
}

interface BackendServiceNote {
  id: string;
  notes: string;
  serviceId: string;
  serviceVariantId: string | null;
}

interface BackendServiceElement {
  id: string;
  code: string;
  name: string;
  description: string;
}

type VariantWorkspaceTab = 'requirements' | 'notes' | 'elements';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readString(obj: Record<string, unknown>, keys: readonly string[]): string {
  for (const key of keys) {
    const raw = obj[key];
    if (typeof raw === 'string' && raw.trim().length > 0) {
      return raw.trim();
    }
  }
  return '';
}

function readOptionalString(obj: Record<string, unknown>, keys: readonly string[]): string | null {
  for (const key of keys) {
    const raw = obj[key];
    if (typeof raw === 'string' && raw.trim().length > 0) {
      return raw.trim();
    }
  }
  return null;
}

function readBoolean(obj: Record<string, unknown>, keys: readonly string[], fallback: boolean): boolean {
  for (const key of keys) {
    const raw = obj[key];
    if (typeof raw === 'boolean') {
      return raw;
    }
  }
  return fallback;
}

function extractArrayPayload(raw: unknown): unknown[] {
  if (Array.isArray(raw)) {
    return raw;
  }
  if (!isRecord(raw)) {
    return [];
  }
  if (Array.isArray(raw.data)) {
    return raw.data;
  }
  if (isRecord(raw.data) && Array.isArray(raw.data.items)) {
    return raw.data.items;
  }
  if (Array.isArray(raw.items)) {
    return raw.items;
  }
  return [];
}

function parseVariants(raw: unknown): BackendServiceVariant[] {
  const rows = extractArrayPayload(raw);
  const parsed: BackendServiceVariant[] = [];
  for (const row of rows) {
    if (!isRecord(row)) {
      continue;
    }
    const id = readString(row, ['id', 'Id']);
    if (id.length === 0) {
      continue;
    }
    parsed.push({
      id,
      serviceId: readString(row, ['serviceId', 'ServiceId']),
      type: readString(row, ['type', 'Type', 'applicationType', 'ApplicationType']),
      description: readString(row, ['description', 'Description', 'name', 'Name']),
      isIndividual: readBoolean(row, ['isIndividual', 'IsIndividual'], true),
    });
  }
  return parsed;
}

interface VariantDisplayInfo {
  title: string;
  applicationType: string | null;
  fullLabel: string;
}

function formatVariantDisplay(variant: BackendServiceVariant): VariantDisplayInfo {
  const desc = variant.description.trim();
  const rawType = variant.type.trim();
  const upperType = rawType.toUpperCase();
  const applicationType =
    rawType.length > 0 && upperType !== 'NA' && upperType !== 'N/A'
      ? rawType
      : null;

  const title = desc.length > 0 ? desc : applicationType ?? 'Standard Variant';
  const showTypeInFull =
    applicationType !== null &&
    desc.length > 0 &&
    desc.toLowerCase() !== applicationType.toLowerCase() &&
    !desc.toLowerCase().includes(`(${applicationType.toLowerCase()})`);

  const fullLabel = showTypeInFull ? `${desc} (${applicationType})` : title;
  return { title, applicationType, fullLabel };
}

function parseRequirements(raw: unknown): BackendRequirementItem[] {
  const rows = extractArrayPayload(raw);
  const parsed: BackendRequirementItem[] = [];
  for (const row of rows) {
    if (!isRecord(row)) {
      continue;
    }
    const requirementId = readString(row, ['requirementId', 'RequirementId', 'id', 'Id']);
    const svrId = readOptionalString(row, [
      'serviceVariantRequirementId',
      'ServiceVariantRequirementId',
    ]);
    const visibilityId = svrId ?? requirementId;
    if (visibilityId.length === 0) {
      continue;
    }
    const nestedReq = isRecord(row.requirement) ? row.requirement : null;
    const nameFromNested = nestedReq !== null ? readString(nestedReq, ['name', 'Name']) : '';
    const descFromNested =
      nestedReq !== null ? readString(nestedReq, ['description', 'Description']) : '';

    parsed.push({
      visibilityId,
      requirementId: requirementId.length > 0 ? requirementId : visibilityId,
      serviceVariantRequirementId: svrId,
      name: readString(row, ['name', 'Name']) || nameFromNested || 'Unnamed Requirement',
      description: readString(row, ['description', 'Description']) || descFromNested,
      isRequired: readBoolean(row, ['isRequired', 'IsRequired'], true),
    });
  }
  return parsed;
}

function parseNotes(raw: unknown): BackendServiceNote[] {
  const rows = extractArrayPayload(raw);
  const parsed: BackendServiceNote[] = [];
  for (const row of rows) {
    if (!isRecord(row)) {
      continue;
    }
    const id = readString(row, ['id', 'Id']);
    const notes = readString(row, ['notes', 'Notes']);
    if (id.length === 0 || notes.length === 0) {
      continue;
    }
    parsed.push({
      id,
      notes,
      serviceId: readString(row, ['serviceId', 'ServiceId']),
      serviceVariantId: readOptionalString(row, ['serviceVariantId', 'ServiceVariantId']),
    });
  }
  return parsed;
}

function parseElements(raw: unknown): BackendServiceElement[] {
  const rows = extractArrayPayload(raw);
  const parsed: BackendServiceElement[] = [];
  for (const row of rows) {
    if (!isRecord(row)) {
      continue;
    }
    const id = readString(row, ['id', 'Id', 'elementId', 'ElementId']);
    if (id.length === 0) {
      continue;
    }
    const nestedElement = isRecord(row.element) ? row.element : null;
    const code =
      readString(row, ['elementCode', 'code', 'Code']) ||
      (nestedElement !== null ? readString(nestedElement, ['code', 'Code']) : '') ||
      'ELEM';
    const name =
      readString(row, ['elementName', 'name', 'Name']) ||
      (nestedElement !== null ? readString(nestedElement, ['name', 'Name']) : '') ||
      code;
    const description =
      readString(row, ['elementDescription', 'description', 'Description']) ||
      (nestedElement !== null ? readString(nestedElement, ['description', 'Description']) : '');

    parsed.push({ id, code, name, description });
  }
  return parsed;
}

export function ServiceTreeConfigTab({ tenantId, tenantName }: ServiceTreeConfigTabProps) {
  const { colors, isDark } = useTheme();
  const { width } = useWindowDimensions();
  const isWideLayout = width >= 960;
  const isCompact = width < 640;

  // Selection & Filters (driven by backend /api/v2/service-categories & /api/v2/services)
  const [serviceSearchQuery, setServiceSearchQuery] = useState('');
  const [debouncedSearchTerm, setDebouncedSearchTerm] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(null);
  const [selectedServiceId, setSelectedServiceId] = useState<string | null>(null);
  const [selectedVariantId, setSelectedVariantId] = useState<string | null>(null);
  const [workspaceTab, setWorkspaceTab] = useState<VariantWorkspaceTab>('requirements');

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearchTerm(serviceSearchQuery.trim());
    }, 250);
    return () => {
      clearTimeout(timer);
    };
  }, [serviceSearchQuery]);

  const { categories: apiCategories, isLoading: isCategoriesLoading } = useServiceCategories();
  const {
    services: apiServices,
    totalCount: totalServicesCount,
    isLoading: isServicesLoading,
    isValidating: isServicesValidating,
  } = useAdminServices({
    serviceCategoryId: selectedCategoryId,
    searchTerm: debouncedSearchTerm,
    pageSize: 200,
  });
  const {
    visibility: persistedVisibility,
    isLoading: isVisibilityLoading,
    refetch: refetchVisibility,
  } = useTenantServiceVisibility(tenantId);

  const savedVisibility = useMemo(
    () => normalizeVisibility(persistedVisibility),
    [persistedVisibility]
  );

  // Draft visibility state — NEVER auto-saved until user confirms in modal
  const [draftVisibility, setDraftVisibility] = useState<ServicePrerequisiteVisibilityDto>(
    DEFAULT_SERVICE_VISIBILITY
  );

  // Sync draft state whenever tenant switches or saved baseline reloads
  const savedSignature = useMemo(
    () => JSON.stringify(savedVisibility),
    [savedVisibility]
  );

  useEffect(() => {
    setDraftVisibility(savedVisibility);
  }, [tenantId, savedSignature, savedVisibility]);

  // Catalog mapping from backend-filtered services
  const services = useMemo<CatalogServiceRow[]>(() => {
    if (!Array.isArray(apiServices)) {
      return [];
    }
    return apiServices.map((s) => ({
      id: s.id,
      name: s.name,
      code:
        typeof s.code === 'string' && s.code.trim().length > 0
          ? s.code.trim()
          : `SRV-${s.id.slice(0, 6).toUpperCase()}`,
      category:
        typeof s.serviceCategoryName === 'string' && s.serviceCategoryName.trim().length > 0
          ? s.serviceCategoryName.trim()
          : typeof s.serviceCategoryType === 'string' && s.serviceCategoryType.trim().length > 0
            ? s.serviceCategoryType.trim()
            : typeof s.serviceCategoryCode === 'string' && s.serviceCategoryCode.trim().length > 0
              ? s.serviceCategoryCode.trim()
              : 'General Service',
      description:
        typeof s.description === 'string' && s.description.trim().length > 0
          ? s.description.trim()
          : 'Configured NTC regulatory service.',
    }));
  }, [apiServices]);

  // Detail states fetched from backend for the active service & variant
  const [variants, setVariants] = useState<BackendServiceVariant[]>([]);
  const [isLoadingVariants, setIsLoadingVariants] = useState(false);

  const [requirements, setRequirements] = useState<BackendRequirementItem[]>([]);
  const [isLoadingRequirements, setIsLoadingRequirements] = useState(false);

  const [serviceNotes, setServiceNotes] = useState<BackendServiceNote[]>([]);
  const [isLoadingNotes, setIsLoadingNotes] = useState(false);

  const [elements, setElements] = useState<BackendServiceElement[]>([]);
  const [isLoadingElements, setIsLoadingElements] = useState(false);

  // Human-readable label registry for confirmation modal summaries (persists across category filter switches)
  const [serviceLabels, setServiceLabels] = useState<Record<string, string>>({});
  const [variantLabels, setVariantLabels] = useState<Record<string, string>>({});
  const [requirementLabels, setRequirementLabels] = useState<Record<string, string>>({});
  const [noteLabels, setNoteLabels] = useState<Record<string, string>>({});

  // Save Confirmation Modal state
  const [isConfirmModalOpen, setIsConfirmModalOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  // Persist service labels across backend category/search filter switches
  useEffect(() => {
    if (services.length === 0) return;
    setServiceLabels((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const s of services) {
        const label = `${s.name} (${s.code})`;
        if (next[s.id] !== label) {
          next[s.id] = label;
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [services]);

  // Auto-select first service once backend-filtered catalog loads or switches category
  useEffect(() => {
    if (services.length === 0) {
      if (!isServicesLoading && !isServicesValidating && selectedServiceId !== null) {
        setSelectedServiceId(null);
      }
      return;
    }
    const stillVisible =
      selectedServiceId !== null && services.some((s) => s.id === selectedServiceId);
    if (!stillVisible) {
      const first = services[0];
      if (first !== undefined) {
        setSelectedServiceId(first.id);
      }
    }
  }, [services, selectedServiceId, isServicesLoading, isServicesValidating]);

  const filteredServices = services;

  const activeService = useMemo(
    () => services.find((s) => s.id === selectedServiceId) ?? null,
    [services, selectedServiceId]
  );

  // Fetch Variants + Service Notes whenever selectedServiceId changes
  useEffect(() => {
    if (selectedServiceId === null || selectedServiceId.length === 0) {
      setVariants([]);
      setSelectedVariantId(null);
      setServiceNotes([]);
      return;
    }

    let cancelled = false;
    setIsLoadingVariants(true);
    setIsLoadingNotes(true);
    setSelectedVariantId(null);

    const loadServiceDetails = async () => {
      const [variantsRes, notesRes] = await Promise.all([
        safeAsync(
          apiClient.get<unknown>(`/api/v2/services/${selectedServiceId}/variants?pageSize=100`)
        ),
        safeAsync(
          apiClient.get<unknown>(
            `/api/v2/service-notes?serviceId=${selectedServiceId}&pageSize=100`
          )
        ),
      ]);

      if (cancelled) {
        return;
      }

      const [vPayload] = variantsRes;
      const parsedVariants =
        vPayload !== null ? parseVariants(vPayload.data) : [];
      setVariants(parsedVariants);
      setIsLoadingVariants(false);

      if (parsedVariants.length > 0) {
        const firstVariant = parsedVariants[0];
        if (firstVariant !== undefined) {
          setSelectedVariantId(firstVariant.id);
        }
        setVariantLabels((prev) => {
          const next = { ...prev };
          const servicePrefix =
            services.find((s) => s.id === selectedServiceId)?.name ?? 'Service';
          for (const v of parsedVariants) {
            const display = formatVariantDisplay(v);
            next[v.id] = `${servicePrefix} — ${display.fullLabel}`;
          }
          return next;
        });
      }

      const [nPayload] = notesRes;
      const parsedNotes = nPayload !== null ? parseNotes(nPayload.data) : [];
      setServiceNotes(parsedNotes);
      setIsLoadingNotes(false);

      if (parsedNotes.length > 0) {
        setNoteLabels((prev) => {
          const next = { ...prev };
          for (const n of parsedNotes) {
            const snippet =
              n.notes.length > 64 ? `${n.notes.slice(0, 64)}...` : n.notes;
            next[n.id] = snippet;
          }
          return next;
        });
      }
    };

    void loadServiceDetails();

    return () => {
      cancelled = true;
    };
  }, [selectedServiceId, services]);

  // Fetch Requirements + Elements whenever selectedServiceId or selectedVariantId changes
  useEffect(() => {
    if (
      selectedServiceId === null ||
      selectedServiceId.length === 0 ||
      selectedVariantId === null ||
      selectedVariantId.length === 0
    ) {
      setRequirements([]);
      setElements([]);
      return;
    }

    let cancelled = false;
    setIsLoadingRequirements(true);
    setIsLoadingElements(true);

    const loadVariantDetails = async () => {
      const [reqsRes, elemsRes] = await Promise.all([
        safeAsync(
          apiClient.get<unknown>(
            `/api/v2/services/${selectedServiceId}/requirements?variantId=${selectedVariantId}`
          )
        ),
        safeAsync(
          apiClient.get<unknown>(
            `/api/v2/service-variant-elements?serviceId=${selectedServiceId}&serviceVariantId=${selectedVariantId}&pageSize=100`
          )
        ),
      ]);

      if (cancelled) {
        return;
      }

      const [rPayload] = reqsRes;
      const parsedReqs = rPayload !== null ? parseRequirements(rPayload.data) : [];
      setRequirements(parsedReqs);
      setIsLoadingRequirements(false);

      if (parsedReqs.length > 0) {
        setRequirementLabels((prev) => {
          const next = { ...prev };
          for (const r of parsedReqs) {
            next[r.visibilityId] = r.name;
          }
          return next;
        });
      }

      const [ePayload] = elemsRes;
      const parsedElements = ePayload !== null ? parseElements(ePayload.data) : [];
      setElements(parsedElements);
      setIsLoadingElements(false);
    };

    void loadVariantDetails();

    return () => {
      cancelled = true;
    };
  }, [selectedServiceId, selectedVariantId]);

  const activeVariant = useMemo(
    () => variants.find((v) => v.id === selectedVariantId) ?? null,
    [variants, selectedVariantId]
  );

  const activeVariantDisplay = useMemo(
    () => (activeVariant !== null ? formatVariantDisplay(activeVariant) : null),
    [activeVariant]
  );

  // Notes scoped to either the active service (global) or the active variant
  const activeNotes = useMemo(() => {
    if (selectedVariantId === null) {
      return serviceNotes;
    }
    return serviceNotes.filter(
      (n) => n.serviceVariantId === null || n.serviceVariantId === selectedVariantId
    );
  }, [serviceNotes, selectedVariantId]);

  // Diff & Confirmation Summary
  const diff = useMemo(
    () => computeServiceVisibilityDiff(savedVisibility, draftVisibility),
    [savedVisibility, draftVisibility]
  );

  const labelLookup = useMemo<VisibilityLabelLookup>(() => {
    const serviceMap: Record<string, string> = { ...serviceLabels };
    for (const s of services) {
      serviceMap[s.id] = `${s.name} (${s.code})`;
    }
    return {
      services: serviceMap,
      variants: variantLabels,
      requirements: requirementLabels,
      notes: noteLabels,
    };
  }, [services, serviceLabels, variantLabels, requirementLabels, noteLabels]);

  const diffSummaryLines = useMemo(
    () => buildVisibilityDiffSummaryLines(diff, labelLookup),
    [diff, labelLookup]
  );

  // Toggle Handlers (purely local draft mutation — NO auto-save)
  const handleToggleServiceVisible = useCallback((serviceId: string, nextVisible: boolean) => {
    setDraftVisibility((prev) => ({
      ...prev,
      hiddenServiceIds: toggleHiddenId(prev.hiddenServiceIds, serviceId, !nextVisible),
    }));
  }, []);

  const handleToggleVariantVisible = useCallback((variantId: string, nextVisible: boolean) => {
    setDraftVisibility((prev) => ({
      ...prev,
      hiddenVariantIds: toggleHiddenId(prev.hiddenVariantIds, variantId, !nextVisible),
    }));
  }, []);

  const handleToggleRequirementVisible = useCallback(
    (requirementVisibilityId: string, nextVisible: boolean) => {
      setDraftVisibility((prev) => ({
        ...prev,
        hiddenRequirementIds: toggleHiddenId(
          prev.hiddenRequirementIds,
          requirementVisibilityId,
          !nextVisible
        ),
      }));
    },
    []
  );

  const handleToggleNoteVisible = useCallback((noteId: string, nextVisible: boolean) => {
    setDraftVisibility((prev) => ({
      ...prev,
      hiddenNoteIds: toggleHiddenId(prev.hiddenNoteIds, noteId, !nextVisible),
    }));
  }, []);

  const handleDiscardChanges = useCallback(() => {
    setDraftVisibility(savedVisibility);
    toast.info('Unsaved visibility changes discarded.');
  }, [savedVisibility]);

  const handleConfirmSave = useCallback(async () => {
    if (typeof tenantId !== 'string' || tenantId.trim().length === 0) {
      toast.error('No regional office selected. Cannot save visibility rules.');
      return;
    }

    setIsSaving(true);
    const [saved, error] = await safeAsync(
      updateTenantServiceVisibility(tenantId, draftVisibility)
    );
    setIsSaving(false);

    if (error !== null || saved === null) {
      toast.error(error ?? 'Failed to save service & prerequisite visibility settings.');
      return;
    }

    const normalized = normalizeVisibility(saved);
    setDraftVisibility(normalized);
    setIsConfirmModalOpen(false);
    await refetchVisibility();
    toast.success(
      `Client visibility saved for ${tenantName ?? 'this regional office'} (${diff.totalChanges} ${diff.totalChanges === 1 ? 'change' : 'changes'} applied).`
    );
  }, [tenantId, tenantName, draftVisibility, refetchVisibility, diff.totalChanges]);

  const hasValidTenant = typeof tenantId === 'string' && tenantId.trim().length > 0;
  const canSave = diff.hasChanges && hasValidTenant && !isSaving && !isVisibilityLoading;

  const isServiceVisibleInDraft = useCallback(
    (serviceId: string) => !hasIdCaseInsensitive(draftVisibility.hiddenServiceIds, serviceId),
    [draftVisibility.hiddenServiceIds]
  );

  const isVariantVisibleInDraft = useCallback(
    (variantId: string) => !hasIdCaseInsensitive(draftVisibility.hiddenVariantIds, variantId),
    [draftVisibility.hiddenVariantIds]
  );

  const isRequirementVisibleInDraft = useCallback(
    (reqVisibilityId: string) =>
      !hasIdCaseInsensitive(draftVisibility.hiddenRequirementIds, reqVisibilityId),
    [draftVisibility.hiddenRequirementIds]
  );

  const isNoteVisibleInDraft = useCallback(
    (noteId: string) => !hasIdCaseInsensitive(draftVisibility.hiddenNoteIds, noteId),
    [draftVisibility.hiddenNoteIds]
  );

  const surfaceBg = isDark ? colors.neutral[900] : COLORS.neutral[50];
  const cardBg = isDark ? colors.neutral[800] : COLORS.neutral.white;
  const subtleBg = isDark ? colors.neutral[700] : COLORS.neutral[100];
  const primaryColor = isDark ? colors.brand[400] : COLORS.brand.primary;

  return (
    <View style={[styles.rootContainer, { backgroundColor: surfaceBg }]}>
      {/* Sticky Top Action Bar: Scope + Unsaved Status + Discard / Save Changes */}
      <View
        style={[
          styles.actionBar,
          {
            backgroundColor: cardBg,
            borderColor: diff.hasChanges ? COLORS.semantic.warning : colors.border,
          },
          isCompact && styles.actionBarCompact,
        ]}
      >
        <View style={styles.actionBarLeft}>
          <View style={styles.titleRow}>
            <View
              style={[
                styles.headerIconBadge,
                { backgroundColor: isDark ? colors.brand[900] : COLORS.brand[50] },
              ]}
            >
              <Lucide name="sliders" size={18} color={primaryColor} />
            </View>
            <View style={styles.titleTextWrap}>
              <Text style={[styles.studioTitle, { color: colors.text }]}>
                Services &amp; Prerequisites Client Visibility
              </Text>
              <Text style={[styles.studioSubtitle, { color: colors.textMuted }]}>
                Regional Scope:{' '}
                <Text style={{ fontWeight: '700', color: colors.text }}>
                  {tenantName ?? 'Active Regional Office'}
                </Text>{' '}
                · Toggling items stages changes locally until you confirm and save.
              </Text>
            </View>
          </View>

          <View style={styles.statsRow}>
            <View style={[styles.statPill, { backgroundColor: subtleBg }]}>
              <Text style={[styles.statPillText, { color: colors.textMuted }]}>
                Hidden Services: {draftVisibility.hiddenServiceIds.length}
              </Text>
            </View>
            <View style={[styles.statPill, { backgroundColor: subtleBg }]}>
              <Text style={[styles.statPillText, { color: colors.textMuted }]}>
                Hidden Variants: {draftVisibility.hiddenVariantIds.length}
              </Text>
            </View>
            <View style={[styles.statPill, { backgroundColor: subtleBg }]}>
              <Text style={[styles.statPillText, { color: colors.textMuted }]}>
                Hidden Requirements: {draftVisibility.hiddenRequirementIds.length}
              </Text>
            </View>
            <View style={[styles.statPill, { backgroundColor: subtleBg }]}>
              <Text style={[styles.statPillText, { color: colors.textMuted }]}>
                Hidden Notes: {draftVisibility.hiddenNoteIds.length}
              </Text>
            </View>
            {diff.hasChanges && (
              <View style={styles.unsavedPill}>
                <Lucide name="alert-circle" size={13} color={COLORS.semantic.warning} />
                <Text style={styles.unsavedPillText}>
                  {diff.totalChanges} unsaved {diff.totalChanges === 1 ? 'change' : 'changes'}
                </Text>
              </View>
            )}
          </View>
        </View>

        <View style={styles.actionBarButtons}>
          <Pressable
            accessibilityRole="button"
            disabled={!diff.hasChanges || isSaving}
            onPress={handleDiscardChanges}
            style={[
              styles.discardBtn,
              {
                borderColor: colors.border,
                backgroundColor: cardBg,
                opacity: !diff.hasChanges || isSaving ? 0.45 : 1,
              },
            ]}
          >
            <Lucide name="rotate-ccw" size={15} color={colors.text} />
            <Text style={[styles.discardBtnText, { color: colors.text }]}>Discard</Text>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            disabled={!canSave}
            onPress={() => setIsConfirmModalOpen(true)}
            style={[
              styles.saveBtn,
              {
                backgroundColor: canSave ? COLORS.brand.primary : COLORS.neutral[300],
              },
            ]}
          >
            {isSaving ? (
              <ActivityIndicator size="small" color={COLORS.neutral.white} />
            ) : (
              <Lucide
                name="save"
                size={15}
                color={canSave ? COLORS.neutral.white : COLORS.neutral[500]}
              />
            )}
            <Text
              style={[
                styles.saveBtnText,
                { color: canSave ? COLORS.neutral.white : COLORS.neutral[600] },
              ]}
            >
              Save Changes{diff.hasChanges ? ` (${diff.totalChanges})` : ''}
            </Text>
          </Pressable>
        </View>
      </View>

      {!hasValidTenant && (
        <View style={styles.warningBanner}>
          <Lucide name="alert-triangle" size={16} color={COLORS.semantic.warning} />
          <Text style={[styles.warningBannerText, { color: colors.text }]}>
            No regional office (tenant) context detected. Please select an active regional office
            before modifying visibility settings.
          </Text>
        </View>
      )}

      {/* Main Responsive Split Studio */}
      <View style={[styles.studioBody, isWideLayout ? styles.studioBodyRow : styles.studioBodyCol]}>
        {/* Left Pane: Services Catalog */}
        <View
          style={[
            styles.catalogPane,
            isWideLayout ? styles.catalogPaneWide : styles.catalogPaneStacked,
            { backgroundColor: cardBg, borderColor: colors.border },
          ]}
        >
          <View style={[styles.paneHeader, { borderBottomColor: colors.border }]}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <Text style={[styles.paneTitle, { color: colors.text }]}>
                Services Catalog ({totalServicesCount})
              </Text>
              {isServicesValidating && !isServicesLoading && (
                <ActivityIndicator size="small" color={primaryColor} />
              )}
            </View>
            <Text style={[styles.paneCaption, { color: colors.textMuted }]}>
              Toggle switch to show or hide a service on the Client Portal for this office.
            </Text>

            <View
              style={[
                styles.searchInputWrap,
                { backgroundColor: surfaceBg, borderColor: colors.border },
              ]}
            >
              <Lucide name="search" size={15} color={colors.textMuted} />
              <TextInput
                value={serviceSearchQuery}
                onChangeText={setServiceSearchQuery}
                placeholder="Search service name or code..."
                placeholderTextColor={colors.textMuted}
                style={[styles.searchInput, { color: colors.text }]}
              />
              {serviceSearchQuery.length > 0 && (
                <Pressable onPress={() => setServiceSearchQuery('')}>
                  <Lucide name="x" size={14} color={colors.textMuted} />
                </Pressable>
              )}
            </View>

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.categoryPillsRow}
            >
              <Pressable
                onPress={() => setSelectedCategoryId(null)}
                style={[
                  styles.categoryPill,
                  {
                    backgroundColor: selectedCategoryId === null ? COLORS.brand.primary : subtleBg,
                    borderColor: selectedCategoryId === null ? COLORS.brand.primary : colors.border,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.categoryPillText,
                    { color: selectedCategoryId === null ? COLORS.neutral.white : colors.text },
                  ]}
                >
                  All
                </Text>
              </Pressable>
              {apiCategories.map((category) => {
                const isSelected = selectedCategoryId === category.id;
                const countSuffix =
                  typeof category.totalServices === 'number'
                    ? ` (${category.totalServices})`
                    : '';
                return (
                  <Pressable
                    key={category.id}
                    onPress={() => setSelectedCategoryId(category.id)}
                    style={[
                      styles.categoryPill,
                      {
                        backgroundColor: isSelected ? COLORS.brand.primary : subtleBg,
                        borderColor: isSelected ? COLORS.brand.primary : colors.border,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.categoryPillText,
                        { color: isSelected ? COLORS.neutral.white : colors.text },
                      ]}
                    >
                      {category.name}
                      {countSuffix}
                    </Text>
                  </Pressable>
                );
              })}
              {isCategoriesLoading && apiCategories.length === 0 && (
                <ActivityIndicator size="small" color={primaryColor} />
              )}
            </ScrollView>
          </View>

          {isServicesLoading || isVisibilityLoading ? (
            <View style={styles.skeletonPad}>
              <SkeletonLoader height={64} borderRadius={RADIUS.card} />
              <SkeletonLoader height={64} borderRadius={RADIUS.card} />
              <SkeletonLoader height={64} borderRadius={RADIUS.card} />
            </View>
          ) : filteredServices.length === 0 ? (
            <View style={styles.emptyState}>
              <Lucide name="inbox" size={28} color={colors.textMuted} />
              <Text style={[styles.emptyTitle, { color: colors.text }]}>
                No services match your filter
              </Text>
              <Text style={[styles.emptySubtitle, { color: colors.textMuted }]}>
                Try clearing the search query or selecting All categories.
              </Text>
            </View>
          ) : (
            <ScrollView
              style={styles.catalogScroll}
              contentContainerStyle={styles.catalogList}
              nestedScrollEnabled
            >
              {filteredServices.map((service) => {
                const isSelected = service.id === selectedServiceId;
                const isVisible = isServiceVisibleInDraft(service.id);
                const isDirty = isVisibilityItemModified(
                  service.id,
                  savedVisibility.hiddenServiceIds,
                  draftVisibility.hiddenServiceIds
                );

                return (
                  <Pressable
                    key={service.id}
                    onPress={() => setSelectedServiceId(service.id)}
                    style={[
                      styles.serviceCard,
                      {
                        backgroundColor: isSelected
                          ? isDark
                            ? colors.brand[900]
                            : COLORS.brand[50]
                          : surfaceBg,
                        borderColor: isSelected
                          ? primaryColor
                          : isDirty
                            ? COLORS.semantic.warning
                            : colors.border,
                      },
                    ]}
                  >
                    <View style={styles.serviceCardInfo}>
                      <View style={styles.serviceMetaRow}>
                        <Text style={[styles.serviceCodeText, { color: primaryColor }]}>
                          {service.code}
                        </Text>
                        <Text style={[styles.serviceCategoryText, { color: colors.textMuted }]}>
                          · {service.category}
                        </Text>
                      </View>
                      <Text
                        style={[
                          styles.serviceNameText,
                          {
                            color: colors.text,
                            opacity: isVisible ? 1 : 0.65,
                          },
                        ]}
                        numberOfLines={2}
                      >
                        {service.name}
                      </Text>

                      <View style={styles.badgeRow}>
                        <View
                          style={[
                            styles.statusBadge,
                            isVisible ? styles.visibleBadge : styles.hiddenBadge,
                          ]}
                        >
                          <Text
                            style={[
                              styles.statusBadgeText,
                              isVisible ? styles.visibleBadgeText : styles.hiddenBadgeText,
                            ]}
                          >
                            {isVisible ? 'Visible on Client' : 'Hidden on Client'}
                          </Text>
                        </View>
                        {isDirty && (
                          <View style={styles.dirtyTag}>
                            <Text style={styles.dirtyTagText}>Unsaved</Text>
                          </View>
                        )}
                      </View>
                    </View>

                    <Switch
                      value={isVisible}
                      onValueChange={(nextVal) => handleToggleServiceVisible(service.id, nextVal)}
                      trackColor={{
                        false: COLORS.neutral[300],
                        true: COLORS.semantic.success,
                      }}
                      thumbColor={COLORS.neutral.white}
                    />
                  </Pressable>
                );
              })}
            </ScrollView>
          )}
        </View>

        {/* Right Pane: Active Service Variants, Requirements, Guidance Notes & Elements */}
        <View
          style={[
            styles.detailPane,
            { backgroundColor: cardBg, borderColor: colors.border },
          ]}
        >
          {activeService === null ? (
            <View style={styles.emptyState}>
              <Lucide name="layers" size={32} color={colors.textMuted} />
              <Text style={[styles.emptyTitle, { color: colors.text }]}>
                Select a service to configure prerequisites
              </Text>
              <Text style={[styles.emptySubtitle, { color: colors.textMuted }]}>
                Choose any service from the catalog to control its variants, documentary
                requirements, and guidance notes for clients.
              </Text>
            </View>
          ) : (
            <View style={styles.detailContent}>
              {/* Active Service Summary Header */}
              <View style={[styles.serviceBanner, { borderBottomColor: colors.border }]}>
                <View style={styles.serviceBannerTextWrap}>
                  <Text style={[styles.serviceBannerCode, { color: primaryColor }]}>
                    {activeService.code} · {activeService.category}
                  </Text>
                  <Text style={[styles.serviceBannerTitle, { color: colors.text }]}>
                    {activeService.name}
                  </Text>
                  <Text style={[styles.serviceBannerDesc, { color: colors.textMuted }]}>
                    {activeService.description}
                  </Text>
                </View>

                <View style={styles.serviceBannerSwitchBox}>
                  <Text style={[styles.switchLabel, { color: colors.textMuted }]}>
                    {isServiceVisibleInDraft(activeService.id)
                      ? 'Service Enabled'
                      : 'Service Hidden'}
                  </Text>
                  <Switch
                    value={isServiceVisibleInDraft(activeService.id)}
                    onValueChange={(nextVal) =>
                      handleToggleServiceVisible(activeService.id, nextVal)
                    }
                    trackColor={{
                      false: COLORS.neutral[300],
                      true: COLORS.semantic.success,
                    }}
                    thumbColor={COLORS.neutral.white}
                  />
                </View>
              </View>

              {!isServiceVisibleInDraft(activeService.id) && (
                <View style={styles.hiddenCascadeNotice}>
                  <Lucide name="eye-off" size={16} color={COLORS.semantic.error} />
                  <Text style={styles.hiddenCascadeNoticeText}>
                    This entire service is staged as hidden for{' '}
                    {tenantName ?? 'this regional office'}. Clients will not see this office as an
                    option for this service (and if hidden across all active offices, the service is
                    hidden from the Client Catalog).
                  </Text>
                </View>
              )}

              {/* Variants Section */}
              <View style={styles.sectionBlock}>
                <Text style={[styles.sectionHeading, { color: colors.text }]}>
                  Service Variants ({variants.length})
                </Text>
                <Text style={[styles.sectionSubheading, { color: colors.textMuted }]}>
                  Select a variant to configure its prerequisites, or toggle its switch to hide the
                  variant on the Client Portal.
                </Text>

                {isLoadingVariants ? (
                  <View style={styles.skeletonRow}>
                    <SkeletonLoader height={56} borderRadius={RADIUS.card} />
                    <SkeletonLoader height={56} borderRadius={RADIUS.card} />
                  </View>
                ) : variants.length === 0 ? (
                  <View style={[styles.inlineEmpty, { backgroundColor: surfaceBg }]}>
                    <Text style={[styles.emptySubtitle, { color: colors.textMuted }]}>
                      No variants configured for this service in the database.
                    </Text>
                  </View>
                ) : (
                  <View style={styles.variantGrid}>
                    {variants.map((variant) => {
                      const isSelected = variant.id === selectedVariantId;
                      const isVisible = isVariantVisibleInDraft(variant.id);
                      const isDirty = isVisibilityItemModified(
                        variant.id,
                        savedVisibility.hiddenVariantIds,
                        draftVisibility.hiddenVariantIds
                      );
                      const display = formatVariantDisplay(variant);

                      return (
                        <Pressable
                          key={variant.id}
                          onPress={() => setSelectedVariantId(variant.id)}
                          style={[
                            styles.variantCard,
                            {
                              backgroundColor: isSelected
                                ? isDark
                                  ? colors.brand[900]
                                  : COLORS.brand[50]
                                : surfaceBg,
                              borderColor: isSelected
                                ? primaryColor
                                : isDirty
                                  ? COLORS.semantic.warning
                                  : colors.border,
                            },
                          ]}
                        >
                          <View style={styles.variantCardInfo}>
                            <Text style={[styles.variantName, { color: colors.text }]}>
                              {display.title}
                            </Text>
                            <View style={styles.badgeRow}>
                              {display.applicationType !== null && (
                                <View
                                  style={[
                                    styles.appTypeBadge,
                                    {
                                      backgroundColor: isDark
                                        ? colors.brand[900]
                                        : '#DBEAFE',
                                    },
                                  ]}
                                >
                                  <Text
                                    style={[
                                      styles.appTypeBadgeText,
                                      {
                                        color: isDark
                                          ? colors.brand[300]
                                          : '#1D4ED8',
                                      },
                                    ]}
                                  >
                                    {display.applicationType}
                                  </Text>
                                </View>
                              )}
                              <View
                                style={[
                                  styles.statusBadge,
                                  isVisible ? styles.visibleBadge : styles.hiddenBadge,
                                ]}
                              >
                                <Text
                                  style={[
                                    styles.statusBadgeText,
                                    isVisible
                                      ? styles.visibleBadgeText
                                      : styles.hiddenBadgeText,
                                  ]}
                                >
                                  {isVisible ? 'Visible' : 'Hidden'}
                                </Text>
                              </View>
                              {isDirty && (
                                <View style={styles.dirtyTag}>
                                  <Text style={styles.dirtyTagText}>Unsaved</Text>
                                </View>
                              )}
                            </View>
                          </View>

                          <Switch
                            value={isVisible}
                            onValueChange={(nextVal) =>
                              handleToggleVariantVisible(variant.id, nextVal)
                            }
                            trackColor={{
                              false: COLORS.neutral[300],
                              true: COLORS.semantic.success,
                            }}
                            thumbColor={COLORS.neutral.white}
                          />
                        </Pressable>
                      );
                    })}
                  </View>
                )}
              </View>

              {/* Variant Prerequisite Tabs */}
              {activeVariant !== null && (() => {
                const subTabs: ReadonlyArray<{
                  key: VariantWorkspaceTab;
                  label: string;
                  icon: 'file-text' | 'info' | 'box';
                }> = [
                  {
                    key: 'requirements',
                    label: `Documentary Requirements (${requirements.length})`,
                    icon: 'file-text',
                  },
                  {
                    key: 'notes',
                    label: `Guidance Notes (${activeNotes.length})`,
                    icon: 'info',
                  },
                  {
                    key: 'elements',
                    label: `Elements (${elements.length})`,
                    icon: 'box',
                  },
                ];
                return (
                <View style={styles.sectionBlock}>
                  <View style={[styles.subTabsBar, { borderBottomColor: colors.border }]}>
                    {subTabs.map((tab) => {
                      const active = workspaceTab === tab.key;
                      return (
                        <Pressable
                          key={tab.key}
                          onPress={() => setWorkspaceTab(tab.key)}
                          style={[
                            styles.subTabBtn,
                            active && {
                              borderBottomColor: primaryColor,
                              borderBottomWidth: 2,
                            },
                          ]}
                        >
                          <Lucide
                            name={tab.icon}
                            size={15}
                            color={active ? primaryColor : colors.textMuted}
                          />
                          <Text
                            style={[
                              styles.subTabText,
                              {
                                color: active ? primaryColor : colors.textMuted,
                                fontWeight: active ? '700' : '500',
                              },
                            ]}
                          >
                            {tab.label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>

                  {/* Tab 1: Documentary Requirements */}
                  {workspaceTab === 'requirements' && (
                    <View style={styles.tabPanel}>
                      {isLoadingRequirements ? (
                        <View style={styles.skeletonPad}>
                          <SkeletonLoader height={52} borderRadius={RADIUS.card} />
                          <SkeletonLoader height={52} borderRadius={RADIUS.card} />
                        </View>
                      ) : requirements.length === 0 ? (
                        <View style={[styles.inlineEmpty, { backgroundColor: surfaceBg }]}>
                          <Text style={[styles.emptySubtitle, { color: colors.textMuted }]}>
                            No documentary requirements linked to &ldquo;{activeVariantDisplay?.fullLabel ?? activeVariant.type}&rdquo;.
                          </Text>
                        </View>
                      ) : (
                        requirements.map((req) => {
                          const isVisible = isRequirementVisibleInDraft(req.visibilityId);
                          const isDirty = isVisibilityItemModified(
                            req.visibilityId,
                            savedVisibility.hiddenRequirementIds,
                            draftVisibility.hiddenRequirementIds
                          );

                          return (
                            <View
                              key={req.visibilityId}
                              style={[
                                styles.itemRow,
                                {
                                  backgroundColor: surfaceBg,
                                  borderColor: isDirty
                                    ? COLORS.semantic.warning
                                    : colors.border,
                                },
                              ]}
                            >
                              <View style={styles.itemRowInfo}>
                                <Text
                                  style={[
                                    styles.itemTitle,
                                    {
                                      color: colors.text,
                                      opacity: isVisible ? 1 : 0.6,
                                    },
                                  ]}
                                >
                                  {req.name}
                                </Text>
                                {req.description.length > 0 && (
                                  <Text
                                    style={[styles.itemDescription, { color: colors.textMuted }]}
                                  >
                                    {req.description}
                                  </Text>
                                )}
                                <View style={styles.badgeRow}>
                                  <View
                                    style={[
                                      styles.metaChip,
                                      { backgroundColor: subtleBg },
                                    ]}
                                  >
                                    <Text
                                      style={[styles.metaChipText, { color: colors.textMuted }]}
                                    >
                                      {req.isRequired ? 'Mandatory' : 'Optional'}
                                    </Text>
                                  </View>
                                  <View
                                    style={[
                                      styles.statusBadge,
                                      isVisible ? styles.visibleBadge : styles.hiddenBadge,
                                    ]}
                                  >
                                    <Text
                                      style={[
                                        styles.statusBadgeText,
                                        isVisible
                                          ? styles.visibleBadgeText
                                          : styles.hiddenBadgeText,
                                      ]}
                                    >
                                      {isVisible
                                        ? 'Visible on Client'
                                        : 'Hidden on Client (Skipped)'}
                                    </Text>
                                  </View>
                                  {isDirty && (
                                    <View style={styles.dirtyTag}>
                                      <Text style={styles.dirtyTagText}>Unsaved</Text>
                                    </View>
                                  )}
                                </View>
                              </View>

                              <Switch
                                value={isVisible}
                                onValueChange={(nextVal) =>
                                  handleToggleRequirementVisible(req.visibilityId, nextVal)
                                }
                                trackColor={{
                                  false: COLORS.neutral[300],
                                  true: COLORS.semantic.success,
                                }}
                                thumbColor={COLORS.neutral.white}
                              />
                            </View>
                          );
                        })
                      )}
                    </View>
                  )}

                  {/* Tab 2: Guidance Notes */}
                  {workspaceTab === 'notes' && (
                    <View style={styles.tabPanel}>
                      {isLoadingNotes ? (
                        <View style={styles.skeletonPad}>
                          <SkeletonLoader height={52} borderRadius={RADIUS.card} />
                          <SkeletonLoader height={52} borderRadius={RADIUS.card} />
                        </View>
                      ) : activeNotes.length === 0 ? (
                        <View style={[styles.inlineEmpty, { backgroundColor: surfaceBg }]}>
                          <Text style={[styles.emptySubtitle, { color: colors.textMuted }]}>
                            No guidance notes configured for &ldquo;{activeVariantDisplay?.fullLabel ?? activeVariant.type}&rdquo;.
                          </Text>
                        </View>
                      ) : (
                        activeNotes.map((note) => {
                          const isVisible = isNoteVisibleInDraft(note.id);
                          const isDirty = isVisibilityItemModified(
                            note.id,
                            savedVisibility.hiddenNoteIds,
                            draftVisibility.hiddenNoteIds
                          );

                          return (
                            <View
                              key={note.id}
                              style={[
                                styles.itemRow,
                                {
                                  backgroundColor: surfaceBg,
                                  borderColor: isDirty
                                    ? COLORS.semantic.warning
                                    : colors.border,
                                },
                              ]}
                            >
                              <View style={styles.itemRowInfo}>
                                <Text
                                  style={[
                                    styles.itemTitle,
                                    {
                                      color: colors.text,
                                      opacity: isVisible ? 1 : 0.6,
                                    },
                                  ]}
                                >
                                  {note.notes}
                                </Text>
                                <View style={styles.badgeRow}>
                                  <View
                                    style={[
                                      styles.metaChip,
                                      { backgroundColor: subtleBg },
                                    ]}
                                  >
                                    <Text
                                      style={[styles.metaChipText, { color: colors.textMuted }]}
                                    >
                                      {note.serviceVariantId === null
                                        ? 'All Variants'
                                        : activeVariantDisplay?.fullLabel ?? activeVariant.type}
                                    </Text>
                                  </View>
                                  <View
                                    style={[
                                      styles.statusBadge,
                                      isVisible ? styles.visibleBadge : styles.hiddenBadge,
                                    ]}
                                  >
                                    <Text
                                      style={[
                                        styles.statusBadgeText,
                                        isVisible
                                          ? styles.visibleBadgeText
                                          : styles.hiddenBadgeText,
                                      ]}
                                    >
                                      {isVisible ? 'Visible on Client' : 'Hidden on Client'}
                                    </Text>
                                  </View>
                                  {isDirty && (
                                    <View style={styles.dirtyTag}>
                                      <Text style={styles.dirtyTagText}>Unsaved</Text>
                                    </View>
                                  )}
                                </View>
                              </View>

                              <Switch
                                value={isVisible}
                                onValueChange={(nextVal) =>
                                  handleToggleNoteVisible(note.id, nextVal)
                                }
                                trackColor={{
                                  false: COLORS.neutral[300],
                                  true: COLORS.semantic.success,
                                }}
                                thumbColor={COLORS.neutral.white}
                              />
                            </View>
                          );
                        })
                      )}
                    </View>
                  )}

                  {/* Tab 3: Service Variant Elements (Reference View) */}
                  {workspaceTab === 'elements' && (
                    <View style={styles.tabPanel}>
                      {isLoadingElements ? (
                        <View style={styles.skeletonPad}>
                          <SkeletonLoader height={48} borderRadius={RADIUS.card} />
                        </View>
                      ) : elements.length === 0 ? (
                        <View style={[styles.inlineEmpty, { backgroundColor: surfaceBg }]}>
                          <Text style={[styles.emptySubtitle, { color: colors.textMuted }]}>
                            No elements attached to &ldquo;{activeVariantDisplay?.fullLabel ?? activeVariant.type}&rdquo;.
                          </Text>
                        </View>
                      ) : (
                        elements.map((elem) => (
                          <View
                            key={elem.id}
                            style={[
                              styles.itemRow,
                              { backgroundColor: surfaceBg, borderColor: colors.border },
                            ]}
                          >
                            <View style={styles.itemRowInfo}>
                              <Text style={[styles.serviceCodeText, { color: primaryColor }]}>
                                {elem.code}
                              </Text>
                              <Text style={[styles.itemTitle, { color: colors.text }]}>
                                {elem.name}
                              </Text>
                              {elem.description.length > 0 && (
                                <Text
                                  style={[styles.itemDescription, { color: colors.textMuted }]}
                                >
                                  {elem.description}
                                </Text>
                              )}
                            </View>
                          </View>
                        ))
                      )}
                    </View>
                  )}
                </View>
                );
              })()}
            </View>
          )}
        </View>
      </View>

      {/* Save Confirmation Modal */}
      <Modal
        visible={isConfirmModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => {
          if (!isSaving) {
            setIsConfirmModalOpen(false);
          }
        }}
      >
        <View style={styles.modalOverlay}>
          <View
            style={[
              styles.modalCard,
              { backgroundColor: cardBg, borderColor: colors.border },
            ]}
          >
            <View style={[styles.modalHeader, { borderBottomColor: colors.border }]}>
              <View style={styles.modalHeaderTitleWrap}>
                <View
                  style={[
                    styles.headerIconBadge,
                    { backgroundColor: isDark ? colors.brand[900] : COLORS.brand[50] },
                  ]}
                >
                  <Lucide name="shield" size={18} color={primaryColor} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.modalTitle, { color: colors.text }]}>
                    Confirm Visibility Changes
                  </Text>
                  <Text style={[styles.modalSubtitle, { color: colors.textMuted }]}>
                    Apply {diff.totalChanges}{' '}
                    {diff.totalChanges === 1 ? 'change' : 'changes'} for{' '}
                    {tenantName ?? 'this regional office'}?
                  </Text>
                </View>
              </View>
              <Pressable
                disabled={isSaving}
                onPress={() => setIsConfirmModalOpen(false)}
                style={styles.modalCloseBtn}
              >
                <Lucide name="x" size={18} color={colors.textMuted} />
              </Pressable>
            </View>

            <View style={styles.modalBody}>
              <Text style={[styles.modalBodyLead, { color: colors.textMuted }]}>
                The following services, variants, requirements, and guidance notes will be
                updated immediately on the Client Portal for applicants selecting this office:
              </Text>

              <ScrollView
                style={styles.diffListScroll}
                contentContainerStyle={styles.diffListContent}
              >
                {diffSummaryLines.map((line) => (
                  <View
                    key={line.id}
                    style={[
                      styles.diffLineRow,
                      { backgroundColor: surfaceBg, borderColor: colors.border },
                    ]}
                  >
                    <View
                      style={[
                        styles.diffActionBadge,
                        line.action === 'hide' ? styles.hiddenBadge : styles.visibleBadge,
                      ]}
                    >
                      <Text
                        style={[
                          styles.statusBadgeText,
                          line.action === 'hide'
                            ? styles.hiddenBadgeText
                            : styles.visibleBadgeText,
                        ]}
                      >
                        {line.action === 'hide' ? 'Hide on Client' : 'Show on Client'}
                      </Text>
                    </View>
                    <View style={styles.diffLineTextWrap}>
                      <Text style={[styles.diffCategoryLabel, { color: colors.textMuted }]}>
                        {line.category}
                      </Text>
                      <Text style={[styles.diffItemLabel, { color: colors.text }]}>
                        {line.label}
                      </Text>
                    </View>
                  </View>
                ))}
              </ScrollView>
            </View>

            <View style={[styles.modalFooter, { borderTopColor: colors.border }]}>
              <Pressable
                disabled={isSaving}
                onPress={() => setIsConfirmModalOpen(false)}
                style={[
                  styles.modalCancelBtn,
                  { borderColor: colors.border, backgroundColor: surfaceBg },
                ]}
              >
                <Text style={[styles.modalCancelBtnText, { color: colors.text }]}>Cancel</Text>
              </Pressable>
              <Pressable
                disabled={isSaving}
                onPress={() => {
                  void handleConfirmSave();
                }}
                style={[
                  styles.modalConfirmBtn,
                  { backgroundColor: COLORS.brand.primary, opacity: isSaving ? 0.7 : 1 },
                ]}
              >
                {isSaving ? (
                  <ActivityIndicator size="small" color={COLORS.neutral.white} />
                ) : (
                  <Lucide name="check" size={16} color={COLORS.neutral.white} />
                )}
                <Text style={styles.modalConfirmBtnText}>
                  {isSaving ? 'Saving...' : 'Confirm & Save Changes'}
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  rootContainer: {
    width: '100%',
    padding: SPACING[16],
    gap: SPACING[16],
  },
  actionBar: {
    borderWidth: 1,
    borderRadius: RADIUS.dialog,
    padding: SPACING[16],
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING[16],
    flexWrap: 'wrap',
    ...SHADOWS.card,
  },
  actionBarCompact: {
    flexDirection: 'column',
    alignItems: 'stretch',
  },
  actionBarLeft: {
    flex: 1,
    minWidth: 260,
    gap: SPACING[12],
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[12],
  },
  headerIconBadge: {
    width: 38,
    height: 38,
    borderRadius: RADIUS.card,
    alignItems: 'center',
    justifyContent: 'center',
  },
  titleTextWrap: {
    flex: 1,
    gap: 2,
  },
  studioTitle: {
    fontSize: TYPOGRAPHY.sizes.pageTitle,
    fontWeight: '700',
  },
  studioSubtitle: {
    fontSize: TYPOGRAPHY.sizes.caption,
    lineHeight: 18,
  },
  statsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING[8],
    alignItems: 'center',
  },
  statPill: {
    paddingHorizontal: SPACING[8],
    paddingVertical: 4,
    borderRadius: RADIUS.circle,
  },
  statPillText: {
    fontSize: 11,
    fontWeight: '600',
  },
  unsavedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: SPACING[8],
    paddingVertical: 4,
    borderRadius: RADIUS.circle,
    backgroundColor: '#FEF3C7',
  },
  unsavedPillText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#B45309',
  },
  actionBarButtons: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[8],
  },
  discardBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: SPACING[12],
    paddingVertical: SPACING[8],
    borderRadius: RADIUS.card,
    borderWidth: 1,
  },
  discardBtnText: {
    fontSize: TYPOGRAPHY.sizes.body,
    fontWeight: '600',
  },
  saveBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: SPACING[16],
    paddingVertical: SPACING[8],
    borderRadius: RADIUS.card,
  },
  saveBtnText: {
    fontSize: TYPOGRAPHY.sizes.body,
    fontWeight: '700',
  },
  warningBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[8],
    padding: SPACING[12],
    borderRadius: RADIUS.card,
    backgroundColor: '#FEF3C7',
    borderWidth: 1,
    borderColor: '#F59E0B',
  },
  warningBannerText: {
    flex: 1,
    fontSize: TYPOGRAPHY.sizes.caption,
    lineHeight: 18,
  },
  studioBody: {
    gap: SPACING[16],
  },
  studioBodyRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  studioBodyCol: {
    flexDirection: 'column',
  },
  catalogPane: {
    borderWidth: 1,
    borderRadius: RADIUS.dialog,
    overflow: 'hidden',
  },
  catalogPaneWide: {
    width: 370,
    maxHeight: 740,
  },
  catalogPaneStacked: {
    width: '100%',
    maxHeight: 420,
  },
  paneHeader: {
    padding: SPACING[16],
    borderBottomWidth: 1,
    gap: SPACING[8],
  },
  paneTitle: {
    fontSize: TYPOGRAPHY.sizes.sectionTitle,
    fontWeight: '700',
  },
  paneCaption: {
    fontSize: TYPOGRAPHY.sizes.caption,
    lineHeight: 17,
  },
  searchInputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[8],
    borderWidth: 1,
    borderRadius: RADIUS.card,
    paddingHorizontal: SPACING[12],
    paddingVertical: SPACING[8],
  },
  searchInput: {
    flex: 1,
    fontSize: TYPOGRAPHY.sizes.body,
    paddingVertical: 0,
  },
  categoryPillsRow: {
    gap: SPACING[8],
    paddingVertical: 2,
  },
  categoryPill: {
    paddingHorizontal: SPACING[12],
    paddingVertical: 5,
    borderRadius: RADIUS.circle,
    borderWidth: 1,
  },
  categoryPillText: {
    fontSize: 12,
    fontWeight: '600',
  },
  catalogScroll: {
    flexGrow: 0,
  },
  catalogList: {
    padding: SPACING[12],
    gap: SPACING[8],
  },
  serviceCard: {
    borderWidth: 1,
    borderRadius: RADIUS.card,
    padding: SPACING[12],
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING[12],
  },
  serviceCardInfo: {
    flex: 1,
    gap: 4,
  },
  serviceMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flexWrap: 'wrap',
  },
  serviceCodeText: {
    fontSize: 11,
    fontWeight: '700',
  },
  serviceCategoryText: {
    fontSize: 11,
  },
  serviceNameText: {
    fontSize: TYPOGRAPHY.sizes.body,
    fontWeight: '600',
    lineHeight: 19,
  },
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 2,
  },
  statusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: RADIUS.circle,
  },
  visibleBadge: {
    backgroundColor: '#DCFCE7',
  },
  hiddenBadge: {
    backgroundColor: '#FEE2E2',
  },
  statusBadgeText: {
    fontSize: 11,
    fontWeight: '700',
  },
  visibleBadgeText: {
    color: '#166534',
  },
  hiddenBadgeText: {
    color: '#991B1B',
  },
  dirtyTag: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: RADIUS.circle,
    backgroundColor: '#FEF3C7',
  },
  dirtyTagText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#B45309',
  },
  detailPane: {
    flex: 1,
    borderWidth: 1,
    borderRadius: RADIUS.dialog,
    padding: SPACING[16],
    minHeight: 420,
  },
  detailContent: {
    gap: SPACING[16],
  },
  serviceBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: SPACING[16],
    paddingBottom: SPACING[16],
    borderBottomWidth: 1,
    flexWrap: 'wrap',
  },
  serviceBannerTextWrap: {
    flex: 1,
    minWidth: 220,
    gap: 4,
  },
  serviceBannerCode: {
    fontSize: 12,
    fontWeight: '700',
  },
  serviceBannerTitle: {
    fontSize: TYPOGRAPHY.sizes.heading,
    fontWeight: '700',
  },
  serviceBannerDesc: {
    fontSize: TYPOGRAPHY.sizes.body,
    lineHeight: 20,
  },
  serviceBannerSwitchBox: {
    alignItems: 'flex-end',
    gap: 6,
  },
  switchLabel: {
    fontSize: 12,
    fontWeight: '600',
  },
  hiddenCascadeNotice: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: SPACING[8],
    padding: SPACING[12],
    borderRadius: RADIUS.card,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FCA5A5',
  },
  hiddenCascadeNoticeText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 18,
    color: '#991B1B',
  },
  sectionBlock: {
    gap: SPACING[12],
  },
  sectionHeading: {
    fontSize: TYPOGRAPHY.sizes.sectionTitle,
    fontWeight: '700',
  },
  sectionSubheading: {
    fontSize: TYPOGRAPHY.sizes.caption,
    lineHeight: 18,
  },
  variantGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING[12],
  },
  variantCard: {
    minWidth: 210,
    flexGrow: 1,
    borderWidth: 1,
    borderRadius: RADIUS.card,
    padding: SPACING[12],
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING[12],
  },
  variantCardInfo: {
    flex: 1,
    gap: 6,
  },
  variantName: {
    fontSize: TYPOGRAPHY.sizes.body,
    fontWeight: '700',
    lineHeight: 19,
  },
  appTypeBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: RADIUS.circle,
  },
  appTypeBadgeText: {
    fontSize: 11,
    fontWeight: '700',
  },
  subTabsBar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    borderBottomWidth: 1,
    gap: SPACING[16],
  },
  subTabBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: SPACING[8],
    paddingHorizontal: 4,
  },
  subTabText: {
    fontSize: TYPOGRAPHY.sizes.body,
  },
  tabPanel: {
    gap: SPACING[8],
  },
  itemRow: {
    borderWidth: 1,
    borderRadius: RADIUS.card,
    padding: SPACING[12],
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING[12],
  },
  itemRowInfo: {
    flex: 1,
    gap: 4,
  },
  itemTitle: {
    fontSize: TYPOGRAPHY.sizes.body,
    fontWeight: '600',
    lineHeight: 20,
  },
  itemDescription: {
    fontSize: TYPOGRAPHY.sizes.caption,
    lineHeight: 17,
  },
  metaChip: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: RADIUS.circle,
  },
  metaChipText: {
    fontSize: 11,
    fontWeight: '600',
  },
  skeletonPad: {
    padding: SPACING[12],
    gap: SPACING[8],
  },
  skeletonRow: {
    gap: SPACING[8],
  },
  emptyState: {
    alignItems: 'center',
    justifyContent: 'center',
    padding: SPACING[32],
    gap: SPACING[8],
  },
  inlineEmpty: {
    padding: SPACING[16],
    borderRadius: RADIUS.card,
    alignItems: 'center',
  },
  emptyTitle: {
    fontSize: TYPOGRAPHY.sizes.sectionTitle,
    fontWeight: '700',
    textAlign: 'center',
  },
  emptySubtitle: {
    fontSize: TYPOGRAPHY.sizes.caption,
    textAlign: 'center',
    lineHeight: 18,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: SPACING[16],
  },
  modalCard: {
    width: '100%',
    maxWidth: 560,
    maxHeight: '85%',
    borderRadius: RADIUS.dialog,
    borderWidth: 1,
    overflow: 'hidden',
    ...SHADOWS.modal,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: SPACING[16],
    borderBottomWidth: 1,
    gap: SPACING[12],
  },
  modalHeaderTitleWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[12],
  },
  modalTitle: {
    fontSize: TYPOGRAPHY.sizes.pageTitle,
    fontWeight: '700',
  },
  modalSubtitle: {
    fontSize: TYPOGRAPHY.sizes.caption,
    marginTop: 2,
  },
  modalCloseBtn: {
    padding: 4,
  },
  modalBody: {
    padding: SPACING[16],
    gap: SPACING[12],
  },
  modalBodyLead: {
    fontSize: TYPOGRAPHY.sizes.body,
    lineHeight: 20,
  },
  diffListScroll: {
    maxHeight: 320,
  },
  diffListContent: {
    gap: SPACING[8],
  },
  diffLineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[12],
    padding: SPACING[12],
    borderRadius: RADIUS.card,
    borderWidth: 1,
  },
  diffActionBadge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: RADIUS.circle,
  },
  diffLineTextWrap: {
    flex: 1,
    gap: 2,
  },
  diffCategoryLabel: {
    fontSize: 11,
    fontWeight: '600',
    textTransform: 'uppercase',
  },
  diffItemLabel: {
    fontSize: TYPOGRAPHY.sizes.body,
    fontWeight: '600',
  },
  modalFooter: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    gap: SPACING[8],
    padding: SPACING[16],
    borderTopWidth: 1,
  },
  modalCancelBtn: {
    paddingHorizontal: SPACING[16],
    paddingVertical: SPACING[8],
    borderRadius: RADIUS.card,
    borderWidth: 1,
  },
  modalCancelBtnText: {
    fontSize: TYPOGRAPHY.sizes.body,
    fontWeight: '600',
  },
  modalConfirmBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: SPACING[16],
    paddingVertical: SPACING[8],
    borderRadius: RADIUS.card,
  },
  modalConfirmBtnText: {
    fontSize: TYPOGRAPHY.sizes.body,
    fontWeight: '700',
    color: COLORS.neutral.white,
  },
});
