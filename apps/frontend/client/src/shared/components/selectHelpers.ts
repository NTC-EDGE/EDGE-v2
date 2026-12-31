export interface SelectOption {
  label: string;
  value: string;
}

export interface TriggerRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ViewportSize {
  width: number;
  height: number;
}

export interface AnchoredPopoverFrame {
  top: number;
  left: number;
  width: number;
  maxHeight: number;
  placement: 'below' | 'above';
}

export const DEFAULT_MAX_VISIBLE_OPTIONS = 5;
export const SELECT_OPTION_ROW_HEIGHT = 44;
export const SELECT_OPTION_PEEK_HEIGHT = 20;
export const SELECT_SEARCH_AUTO_THRESHOLD = 8;
export const SELECT_POPOVER_EDGE_MARGIN = 12;
export const SELECT_POPOVER_GAP = 6;
export const SELECT_POPOVER_MIN_HEIGHT = 140;
export const SELECT_POPOVER_MIN_WIDTH = 220;

export function shouldShowSelectSearch(optionCount: number, searchable?: boolean): boolean {
  if (typeof searchable === 'boolean') {
    return searchable;
  }
  return optionCount > SELECT_SEARCH_AUTO_THRESHOLD;
}

export function filterSelectOptions(
  options: ReadonlyArray<SelectOption>,
  query: string
): SelectOption[] {
  const normalized = query.trim().toLowerCase();
  if (normalized.length === 0) {
    return [...options];
  }
  return options.filter(
    (opt) =>
      opt.label.toLowerCase().includes(normalized) ||
      opt.value.toLowerCase().includes(normalized)
  );
}

export function findSelectedOption(
  options: ReadonlyArray<SelectOption>,
  value: string
): SelectOption | undefined {
  const normalizedValue = value.trim().toLowerCase();
  return options.find(
    (opt) =>
      opt.value === value ||
      (normalizedValue.length > 0 &&
        (opt.value.trim().toLowerCase() === normalizedValue ||
          opt.label.trim().toLowerCase() === normalizedValue))
  );
}

export function computeDropdownListMaxHeight(
  maxVisibleOptions: number = DEFAULT_MAX_VISIBLE_OPTIONS,
  rowHeight: number = SELECT_OPTION_ROW_HEIGHT
): number {
  const clampedCount = Math.max(1, Math.floor(maxVisibleOptions));
  const clampedRowHeight = Math.max(32, Math.floor(rowHeight));
  return clampedCount * clampedRowHeight + SELECT_OPTION_PEEK_HEIGHT;
}

export function computeAnchoredPopoverFrame(
  trigger: TriggerRect,
  viewport: ViewportSize,
  estimatedPopoverHeight: number,
  minWidth: number = SELECT_POPOVER_MIN_WIDTH
): AnchoredPopoverFrame {
  const maxAllowedWidth = Math.max(200, viewport.width - SELECT_POPOVER_EDGE_MARGIN * 2);
  const width = Math.min(Math.max(trigger.width, minWidth), maxAllowedWidth);

  const maxLeft = Math.max(
    SELECT_POPOVER_EDGE_MARGIN,
    viewport.width - SELECT_POPOVER_EDGE_MARGIN - width
  );
  const left = Math.min(Math.max(trigger.x, SELECT_POPOVER_EDGE_MARGIN), maxLeft);

  const spaceBelow = Math.max(
    0,
    viewport.height - (trigger.y + trigger.height + SELECT_POPOVER_GAP) - SELECT_POPOVER_EDGE_MARGIN
  );
  const spaceAbove = Math.max(
    0,
    trigger.y - SELECT_POPOVER_GAP - SELECT_POPOVER_EDGE_MARGIN
  );

  const placeBelow = spaceBelow >= estimatedPopoverHeight || spaceBelow >= spaceAbove;

  if (placeBelow) {
    const maxHeight = Math.max(
      SELECT_POPOVER_MIN_HEIGHT,
      Math.min(estimatedPopoverHeight, Math.max(spaceBelow, SELECT_POPOVER_MIN_HEIGHT))
    );
    const maxTop = Math.max(
      SELECT_POPOVER_EDGE_MARGIN,
      viewport.height - SELECT_POPOVER_EDGE_MARGIN - maxHeight
    );
    const top = Math.min(
      Math.max(SELECT_POPOVER_EDGE_MARGIN, trigger.y + trigger.height + SELECT_POPOVER_GAP),
      maxTop
    );
    return {
      top,
      left,
      width,
      maxHeight,
      placement: 'below',
    };
  }

  const maxHeight = Math.max(
    SELECT_POPOVER_MIN_HEIGHT,
    Math.min(estimatedPopoverHeight, Math.max(spaceAbove, SELECT_POPOVER_MIN_HEIGHT))
  );
  const top = Math.max(
    SELECT_POPOVER_EDGE_MARGIN,
    trigger.y - SELECT_POPOVER_GAP - maxHeight
  );

  return {
    top,
    left,
    width,
    maxHeight,
    placement: 'above',
  };
}
