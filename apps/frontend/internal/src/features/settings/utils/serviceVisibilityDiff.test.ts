import type { ServicePrerequisiteVisibilityDto } from '@edge/api';
import {
  buildVisibilityDiffSummaryLines,
  computeServiceVisibilityDiff,
  isVisibilityItemModified,
  normalizeVisibility,
  toggleHiddenId,
} from './serviceVisibilityDiff';

describe('serviceVisibilityDiff', () => {
  const empty: ServicePrerequisiteVisibilityDto = {
    hiddenServiceIds: [],
    hiddenVariantIds: [],
    hiddenRequirementIds: [],
    hiddenNoteIds: [],
  };

  it('reports no changes when saved and draft match (even with casing or ordering differences)', () => {
    const saved: ServicePrerequisiteVisibilityDto = {
      hiddenServiceIds: ['AAA-111', 'BBB-222'],
      hiddenVariantIds: ['VAR-1'],
      hiddenRequirementIds: [],
      hiddenNoteIds: [],
    };
    const draft: ServicePrerequisiteVisibilityDto = {
      hiddenServiceIds: ['bbb-222', 'aaa-111', 'AAA-111'],
      hiddenVariantIds: ['var-1'],
      hiddenRequirementIds: [],
      hiddenNoteIds: [],
    };

    const diff = computeServiceVisibilityDiff(saved, draft);
    expect(diff.hasChanges).toBe(false);
    expect(diff.totalChanges).toBe(0);
  });

  it('detects newly hidden and newly shown services, variants, requirements, and notes', () => {
    const saved: ServicePrerequisiteVisibilityDto = {
      hiddenServiceIds: ['srv-old'],
      hiddenVariantIds: ['var-old'],
      hiddenRequirementIds: [],
      hiddenNoteIds: ['note-old'],
    };

    const draft: ServicePrerequisiteVisibilityDto = {
      hiddenServiceIds: ['srv-new'],
      hiddenVariantIds: [],
      hiddenRequirementIds: ['req-1', 'req-2'],
      hiddenNoteIds: ['note-old', 'note-new'],
    };

    const diff = computeServiceVisibilityDiff(saved, draft);
    expect(diff.hasChanges).toBe(true);
    expect(diff.totalChanges).toBe(6);
    expect(diff.newlyHiddenServices).toEqual(['srv-new']);
    expect(diff.newlyShownServices).toEqual(['srv-old']);
    expect(diff.newlyShownVariants).toEqual(['var-old']);
    expect(diff.newlyHiddenRequirements).toEqual(['req-1', 'req-2']);
    expect(diff.newlyHiddenNotes).toEqual(['note-new']);
  });

  it('reverts to no changes when toggling an item off and back on', () => {
    const hidden = toggleHiddenId(empty.hiddenServiceIds, 'srv-1', true);
    expect(hidden).toEqual(['srv-1']);
    expect(
      computeServiceVisibilityDiff(empty, { ...empty, hiddenServiceIds: hidden }).hasChanges
    ).toBe(true);

    const restored = toggleHiddenId(hidden, 'SRV-1', false);
    expect(restored).toEqual([]);
    expect(
      computeServiceVisibilityDiff(empty, { ...empty, hiddenServiceIds: restored }).hasChanges
    ).toBe(false);
  });

  it('flags modified individual items and builds readable confirmation modal lines', () => {
    const saved = normalizeVisibility({
      hiddenServiceIds: ['srv-2'],
      hiddenVariantIds: [],
      hiddenRequirementIds: [],
      hiddenNoteIds: [],
    });
    const draft = normalizeVisibility({
      hiddenServiceIds: ['srv-1'],
      hiddenVariantIds: ['var-1'],
      hiddenRequirementIds: ['req-1'],
      hiddenNoteIds: ['note-1'],
    });

    expect(isVisibilityItemModified('srv-1', saved.hiddenServiceIds, draft.hiddenServiceIds)).toBe(true);
    expect(isVisibilityItemModified('srv-2', saved.hiddenServiceIds, draft.hiddenServiceIds)).toBe(true);
    expect(isVisibilityItemModified('srv-3', saved.hiddenServiceIds, draft.hiddenServiceIds)).toBe(false);

    const diff = computeServiceVisibilityDiff(saved, draft);
    const lines = buildVisibilityDiffSummaryLines(diff, {
      services: { 'srv-1': 'Radio Station License (RSL)', 'srv-2': 'Amateur Permit (AP)' },
      variants: { 'var-1': 'Radio Station License — New' },
      requirements: { 'req-1': 'SEC Registration' },
      notes: { 'note-1': 'PECE signature required' },
    });

    expect(lines).toHaveLength(5);
    expect(lines.find((l) => l.action === 'hide' && l.category === 'Service')?.label).toBe(
      'Radio Station License (RSL)'
    );
    expect(lines.find((l) => l.action === 'show' && l.category === 'Service')?.label).toBe(
      'Amateur Permit (AP)'
    );
    expect(lines.find((l) => l.category === 'Requirement')?.label).toBe('SEC Registration');
  });
});
