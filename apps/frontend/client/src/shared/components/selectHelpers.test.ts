import {
  DEFAULT_MAX_VISIBLE_OPTIONS,
  SELECT_OPTION_PEEK_HEIGHT,
  SELECT_OPTION_ROW_HEIGHT,
  SELECT_POPOVER_EDGE_MARGIN,
  SELECT_POPOVER_GAP,
  SELECT_POPOVER_MIN_WIDTH,
  SELECT_SEARCH_AUTO_THRESHOLD,
  SelectOption,
  computeAnchoredPopoverFrame,
  computeDropdownListMaxHeight,
  filterSelectOptions,
  findSelectedOption,
  shouldShowSelectSearch,
} from './selectHelpers';

const SAMPLE_REGIONS: SelectOption[] = [
  { label: 'National Capital Region (NCR)', value: 'ncr' },
  { label: 'Cordillera Administrative Region (CAR)', value: 'car' },
  { label: 'Region I - Ilocos Region', value: 'r1' },
  { label: 'Region II - Cagayan Valley', value: 'r2' },
  { label: 'Region III - Central Luzon', value: 'r3' },
  { label: 'Region IV-A - CALABARZON', value: 'r4a' },
  { label: 'Region VII - Central Visayas', value: 'r7' },
  { label: 'Region XI - Davao Region', value: 'r11' },
  { label: 'Region XII - SOCCSKSARGEN', value: 'r12' },
];

describe('selectHelpers', () => {
  describe('shouldShowSelectSearch', () => {
    it('auto-enables search only when option count exceeds threshold', () => {
      expect(shouldShowSelectSearch(0)).toBe(false);
      expect(shouldShowSelectSearch(SELECT_SEARCH_AUTO_THRESHOLD)).toBe(false);
      expect(shouldShowSelectSearch(SELECT_SEARCH_AUTO_THRESHOLD + 1)).toBe(true);
    });

    it('respects explicit searchable overrides', () => {
      expect(shouldShowSelectSearch(2, true)).toBe(true);
      expect(shouldShowSelectSearch(50, false)).toBe(false);
    });
  });

  describe('filterSelectOptions', () => {
    it('returns all options when query is empty or whitespace', () => {
      expect(filterSelectOptions(SAMPLE_REGIONS, '')).toHaveLength(SAMPLE_REGIONS.length);
      expect(filterSelectOptions(SAMPLE_REGIONS, '   ')).toHaveLength(SAMPLE_REGIONS.length);
    });

    it('matches options case-insensitively by label or value', () => {
      const byLabel = filterSelectOptions(SAMPLE_REGIONS, 'davao');
      expect(byLabel).toHaveLength(1);
      expect(byLabel[0]?.value).toBe('r11');

      const byValue = filterSelectOptions(SAMPLE_REGIONS, 'R4A');
      expect(byValue).toHaveLength(1);
      expect(byValue[0]?.label).toContain('CALABARZON');
    });

    it('returns empty array when no option matches', () => {
      expect(filterSelectOptions(SAMPLE_REGIONS, 'Antarctica')).toHaveLength(0);
    });
  });

  describe('findSelectedOption', () => {
    it('finds option by exact value, case-insensitive value, or case-insensitive label', () => {
      expect(findSelectedOption(SAMPLE_REGIONS, 'r7')?.label).toBe('Region VII - Central Visayas');
      expect(findSelectedOption(SAMPLE_REGIONS, 'R7')?.label).toBe('Region VII - Central Visayas');
      expect(findSelectedOption(SAMPLE_REGIONS, 'region i - ilocos region')?.value).toBe('r1');
    });

    it('returns undefined for empty or unmatched value', () => {
      expect(findSelectedOption(SAMPLE_REGIONS, '')).toBeUndefined();
      expect(findSelectedOption(SAMPLE_REGIONS, 'unknown')).toBeUndefined();
    });
  });

  describe('computeDropdownListMaxHeight', () => {
    it('computes default bounded height of 5 visible rows plus peek', () => {
      const expected =
        DEFAULT_MAX_VISIBLE_OPTIONS * SELECT_OPTION_ROW_HEIGHT + SELECT_OPTION_PEEK_HEIGHT;
      expect(computeDropdownListMaxHeight()).toBe(expected);
      expect(expected).toBe(240);
    });

    it('supports custom visible option counts and clamps non-positive values', () => {
      expect(computeDropdownListMaxHeight(4, 44)).toBe(4 * 44 + SELECT_OPTION_PEEK_HEIGHT);
      expect(computeDropdownListMaxHeight(0, 44)).toBe(1 * 44 + SELECT_OPTION_PEEK_HEIGHT);
    });
  });

  describe('computeAnchoredPopoverFrame', () => {
    it('places popover below trigger when sufficient vertical space exists', () => {
      const frame = computeAnchoredPopoverFrame(
        { x: 100, y: 120, width: 320, height: 44 },
        { width: 1280, height: 800 },
        300
      );

      expect(frame.placement).toBe('below');
      expect(frame.top).toBe(120 + 44 + SELECT_POPOVER_GAP);
      expect(frame.left).toBe(100);
      expect(frame.width).toBe(320);
      expect(frame.maxHeight).toBe(300);
    });

    it('flips popover above trigger when near the bottom edge of the viewport', () => {
      const frame = computeAnchoredPopoverFrame(
        { x: 100, y: 680, width: 300, height: 44 },
        { width: 1280, height: 800 },
        300
      );

      expect(frame.placement).toBe('above');
      expect(frame.top + frame.maxHeight).toBeLessThanOrEqual(680 - SELECT_POPOVER_GAP);
      expect(frame.top).toBeGreaterThanOrEqual(SELECT_POPOVER_EDGE_MARGIN);
    });

    it('enforces minimum width and clamps horizontal position inside viewport margins', () => {
      const frame = computeAnchoredPopoverFrame(
        { x: 1180, y: 200, width: 120, height: 44 },
        { width: 1280, height: 800 },
        260
      );

      expect(frame.width).toBe(SELECT_POPOVER_MIN_WIDTH);
      expect(frame.left + frame.width).toBeLessThanOrEqual(1280 - SELECT_POPOVER_EDGE_MARGIN);
    });
  });
});
