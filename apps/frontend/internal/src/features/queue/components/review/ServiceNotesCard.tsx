import React, { useEffect, useState } from 'react';
import { StyleSheet, View, Text, TextInput, Pressable, ActivityIndicator } from 'react-native';
import {
  useTheme,
  COLORS,
  RADIUS,
  SPACING,
  TYPOGRAPHY,
  Icon as Lucide,
  RichSoaNoteEditor,
  RichSoaNoteText,
  stripSoaRichText,
  toast,
} from '@edge/ui';
import {
  applicationService,
  mutateApplications,
  useServiceNotes,
} from '@edge/api';
import type { ApplicationData } from '../../../../types/application';

export interface ServiceNotesCardProps {
  app: ApplicationData;
  isEditable: boolean;
  canAmend?: boolean;
  onUpdated?: (nextNotes: string | null, nextNoteId: string | null) => void;
}

export function ServiceNotesCard({
  app,
  isEditable,
  canAmend = false,
  onUpdated,
}: ServiceNotesCardProps) {
  const { colors, isDark } = useTheme();
  const [isEditing, setIsEditing] = useState(false);
  const [isAmending, setIsAmending] = useState(false);
  const [draftNotes, setDraftNotes] = useState('');
  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(null);
  const [amendmentReason, setAmendmentReason] = useState('');
  const [optimisticNotes, setOptimisticNotes] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const isEditorOpen = isEditing || isAmending;

  const { notes: serviceNoteTemplates } = useServiceNotes({
    serviceId: app.serviceId,
    serviceVariantId: app.serviceVariantId,
    tenantId: app.tenantId,
    enabled: isEditorOpen && Boolean(app.serviceId),
  });

  useEffect(() => {
    setOptimisticNotes(null);
    setIsEditing(false);
    setIsAmending(false);
    setAmendmentReason('');
  }, [app.id]);

  const serverNotes = (app.serviceNotes ?? '').trim().length > 0
    ? (app.serviceNotes ?? '')
    : (app.defaultServiceNotes ?? '');

  useEffect(() => {
    if (optimisticNotes !== null && serverNotes.trim() === optimisticNotes.trim()) {
      setOptimisticNotes(null);
    }
  }, [optimisticNotes, serverNotes]);

  const displayedNotes = optimisticNotes !== null ? optimisticNotes : serverNotes;
  const hasServerDefault =
    typeof app.defaultServiceNotes === 'string' && app.defaultServiceNotes.trim().length > 0;
  const isUsingDefault =
    (app.serviceNotes === null || app.serviceNotes === undefined || app.serviceNotes.trim().length === 0) &&
    hasServerDefault;

  const isIssuancePastDraft =
    app.status === 'ForIssuance' &&
    app.issuanceApprovalStage !== undefined &&
    app.issuanceApprovalStage !== 'Draft';

  const isLocked =
    app.isServiceNotesLocked === true ||
    app.status === 'ForAccountant' ||
    app.status === 'PendingPayment' ||
    app.status === 'Approved' ||
    app.status === 'Completed' ||
    isIssuancePastDraft;

  const canEditPreApproval =
    isEditable &&
    !isLocked &&
    (app.status === 'Evaluating' ||
      app.status === 'ReturnedForEvaluation' ||
      app.status === 'ForIssuance');

  const canAmendLocked = isLocked && canAmend;

  const openEditor = (amendMode: boolean) => {
    setDraftNotes(displayedNotes);
    setSelectedNoteId(app.serviceNoteId ?? null);
    setAmendmentReason('');
    setIsEditing(!amendMode);
    setIsAmending(amendMode);
  };

  const closeEditor = () => {
    if (isSaving) return;
    setIsEditing(false);
    setIsAmending(false);
    setAmendmentReason('');
  };

  const handleSave = async () => {
    if (isSaving) return;
    const trimmedNotes = draftNotes.trim();
    const plainContent = stripSoaRichText(trimmedNotes).trim();

    if (isAmending) {
      if (plainContent.length === 0) {
        toast.error('Service notes cannot be cleared after approval.');
        return;
      }
      if (amendmentReason.trim().length < 10) {
        toast.error('Please enter a reason (at least 10 characters).');
        return;
      }
    }

    setIsSaving(true);
    try {
      const [res, err] = await applicationService.updateServiceNotes(app.id, {
        serviceNoteId: selectedNoteId,
        serviceNotes: trimmedNotes,
        isAmendment: isAmending,
        amendmentReason: isAmending ? amendmentReason.trim() : undefined,
      });

      if (err !== null) {
        const msg = typeof err === 'string' && err.trim().length > 0
          ? err
          : 'Failed to save service notes.';
        toast.error(msg);
        return;
      }

      const savedNotes = res?.serviceNotes ?? trimmedNotes;
      const savedNoteId = res?.serviceNoteId ?? selectedNoteId;
      setOptimisticNotes(savedNotes);
      setIsEditing(false);
      setIsAmending(false);
      setAmendmentReason('');
      onUpdated?.(savedNotes, savedNoteId);
      await mutateApplications(app.id);
      toast.success(isAmending ? 'Service notes amended.' : 'Service notes saved.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: isDark ? colors.neutral[800] : COLORS.neutral.white,
          borderColor: isDark ? colors.neutral[700] : COLORS.neutral[200],
        },
      ]}
    >
      <View style={styles.headerRow}>
        <View style={styles.titleGroup}>
          <Lucide
            name="file-text"
            size={15}
            color={isDark ? colors.brand[400] : colors.brand[600]}
          />
          <Text
            style={[
              styles.titleText,
              { color: isDark ? colors.neutral[100] : COLORS.neutral[900] },
            ]}
          >
            Service Notes
          </Text>
          {isLocked ? (
            <View
              style={[
                styles.badge,
                { backgroundColor: isDark ? colors.neutral[700] : '#E2E8F0' },
              ]}
            >
              <Lucide name="lock" size={10} color={isDark ? colors.neutral[300] : '#475569'} />
              <Text style={[styles.badgeText, { color: isDark ? colors.neutral[300] : '#475569' }]}>
                Locked
              </Text>
            </View>
          ) : isUsingDefault ? (
            <View
              style={[
                styles.badge,
                { backgroundColor: isDark ? 'rgba(59, 130, 246, 0.2)' : '#EFF6FF' },
              ]}
            >
              <Text style={[styles.badgeText, { color: isDark ? '#93C5FD' : '#1D4ED8' }]}>
                Default
              </Text>
            </View>
          ) : null}
        </View>

        {!isEditorOpen && canEditPreApproval ? (
          <Pressable
            onPress={() => openEditor(false)}
            style={[
              styles.actionBtn,
              {
                backgroundColor: isDark ? colors.neutral[700] : colors.neutral[100],
                borderColor: isDark ? colors.neutral[600] : colors.neutral[300],
              },
            ]}
          >
            <Lucide name="edit-2" size={12} color={isDark ? colors.brand[400] : colors.brand[700]} />
            <Text style={[styles.actionBtnText, { color: isDark ? colors.brand[400] : colors.brand[700] }]}>
              Edit
            </Text>
          </Pressable>
        ) : null}

        {!isEditorOpen && canAmendLocked ? (
          <Pressable
            onPress={() => openEditor(true)}
            style={[
              styles.actionBtn,
              {
                backgroundColor: isDark ? 'rgba(217, 119, 6, 0.16)' : '#FFFBEB',
                borderColor: isDark ? '#B45309' : '#F59E0B',
              },
            ]}
          >
            <Lucide name="edit-3" size={12} color={isDark ? '#FBBF24' : '#B45309'} />
            <Text style={[styles.actionBtnText, { color: isDark ? '#FBBF24' : '#B45309' }]}>
              Amend
            </Text>
          </Pressable>
        ) : null}
      </View>

      {isEditorOpen ? (
        <View style={styles.editorWrap}>
          {serviceNoteTemplates.length > 0 ? (
            <View style={styles.chipRow}>
              {serviceNoteTemplates.map((tpl) => {
                const isSelected = selectedNoteId === tpl.id;
                const chipLabel = (tpl.title ?? '').trim().length > 0
                  ? (tpl.title ?? '')
                  : (tpl.isDefault ? 'Default Note' : 'Template');
                return (
                  <Pressable
                    key={tpl.id}
                    onPress={() => {
                      setSelectedNoteId(tpl.id);
                      setDraftNotes(tpl.notes);
                    }}
                    style={[
                      styles.chip,
                      {
                        borderColor: isSelected
                          ? (isDark ? colors.brand[400] : colors.brand[600])
                          : (isDark ? colors.neutral[600] : colors.neutral[300]),
                        backgroundColor: isSelected
                          ? (isDark ? colors.brand[900] : '#EFF6FF')
                          : (isDark ? colors.neutral[900] : COLORS.neutral.white),
                      },
                    ]}
                  >
                    <Lucide
                      name={isSelected ? 'check-circle' : 'file-text'}
                      size={11}
                      color={
                        isSelected
                          ? (isDark ? colors.brand[300] : colors.brand[700])
                          : (isDark ? colors.neutral[400] : colors.neutral[500])
                      }
                    />
                    <Text
                      style={[
                        styles.chipText,
                        {
                          color: isSelected
                            ? (isDark ? colors.brand[300] : colors.brand[700])
                            : (isDark ? colors.neutral[300] : colors.neutral[700]),
                        },
                      ]}
                    >
                      {chipLabel}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          ) : null}

          <RichSoaNoteEditor
            value={draftNotes}
            onChangeText={setDraftNotes}
            placeholder="Enter printable service notes or conditions..."
            minHeight={100}
            disabled={isSaving}
          />

          {isAmending ? (
            <View style={styles.reasonWrap}>
              <Text
                style={[
                  styles.reasonLabel,
                  { color: isDark ? colors.neutral[300] : COLORS.neutral[700] },
                ]}
              >
                Reason
              </Text>
              <TextInput
                value={amendmentReason}
                onChangeText={setAmendmentReason}
                placeholder="Reason for amending approved service notes (min. 10 characters)..."
                placeholderTextColor={isDark ? colors.neutral[500] : COLORS.neutral[400]}
                multiline
                numberOfLines={2}
                editable={!isSaving}
                style={[
                  styles.reasonInput,
                  {
                    backgroundColor: isDark ? colors.neutral[900] : COLORS.neutral[50],
                    borderColor: isDark ? colors.neutral[600] : COLORS.neutral[300],
                    color: isDark ? colors.neutral[100] : COLORS.neutral[900],
                  },
                ]}
              />
            </View>
          ) : null}

          <View style={styles.editorActions}>
            {hasServerDefault && !isAmending ? (
              <Pressable
                onPress={() => {
                  setSelectedNoteId(null);
                  setDraftNotes(app.defaultServiceNotes ?? '');
                }}
                disabled={isSaving}
                style={[
                  styles.secondaryBtn,
                  { borderColor: isDark ? colors.neutral[600] : COLORS.neutral[300] },
                ]}
              >
                <Text
                  style={[
                    styles.secondaryBtnText,
                    { color: isDark ? colors.neutral[300] : COLORS.neutral[700] },
                  ]}
                >
                  Reset to Default
                </Text>
              </Pressable>
            ) : null}

            <View style={styles.rightActions}>
              <Pressable
                onPress={closeEditor}
                disabled={isSaving}
                style={[
                  styles.secondaryBtn,
                  { borderColor: isDark ? colors.neutral[600] : COLORS.neutral[300] },
                ]}
              >
                <Text
                  style={[
                    styles.secondaryBtnText,
                    { color: isDark ? colors.neutral[300] : COLORS.neutral[700] },
                  ]}
                >
                  Cancel
                </Text>
              </Pressable>

              <Pressable
                onPress={() => void handleSave()}
                disabled={isSaving}
                style={[
                  styles.primaryBtn,
                  { backgroundColor: isAmending ? '#B45309' : colors.brand[700] },
                ]}
              >
                {isSaving ? (
                  <ActivityIndicator size="small" color={COLORS.neutral.white} />
                ) : (
                  <Text style={styles.primaryBtnText}>
                    {isAmending ? 'Save Amendment' : 'Save'}
                  </Text>
                )}
              </Pressable>
            </View>
          </View>
        </View>
      ) : displayedNotes.trim().length > 0 ? (
        <View
          style={[
            styles.previewBox,
            {
              backgroundColor: isDark ? colors.neutral[900] : '#F8FAFC',
              borderColor: isDark ? colors.neutral[700] : '#E2E8F0',
            },
          ]}
        >
          <RichSoaNoteText
            value={displayedNotes}
            style={[
              styles.previewText,
              { color: isDark ? colors.neutral[200] : COLORS.neutral[800] },
            ]}
          />
        </View>
      ) : (
        <Text
          style={[
            styles.emptyText,
            { color: isDark ? colors.neutral[400] : COLORS.neutral[500] },
          ]}
        >
          No service notes configured for this application.
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: RADIUS.card,
    borderWidth: 1,
    padding: SPACING[12],
    marginBottom: SPACING[12],
    gap: SPACING[10],
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: SPACING[8],
  },
  titleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexWrap: 'wrap',
  },
  titleText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13.5,
    fontWeight: '700',
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
  },
  badgeText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 10,
    fontWeight: '700',
  },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: RADIUS.button,
    borderWidth: 1,
  },
  actionBtnText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11.5,
    fontWeight: '600',
  },
  editorWrap: {
    gap: SPACING[10],
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: RADIUS.xs,
    borderWidth: 1,
  },
  chipText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    fontWeight: '600',
  },
  reasonWrap: {
    gap: 4,
  },
  reasonLabel: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    fontWeight: '600',
  },
  reasonInput: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12.5,
    lineHeight: 18,
    minHeight: 58,
    textAlignVertical: 'top',
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: RADIUS.input,
    borderWidth: 1,
  },
  editorActions: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: SPACING[8],
  },
  rightActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[8],
    marginLeft: 'auto',
  },
  secondaryBtn: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: RADIUS.button,
    borderWidth: 1,
  },
  secondaryBtnText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    fontWeight: '600',
  },
  primaryBtn: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: RADIUS.button,
    minWidth: 74,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtnText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.neutral.white,
  },
  previewBox: {
    borderRadius: RADIUS.input,
    borderWidth: 1,
    paddingHorizontal: SPACING[12],
    paddingVertical: SPACING[10],
  },
  previewText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    lineHeight: 20,
  },
  emptyText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12.5,
    fontStyle: 'italic',
  },
});
