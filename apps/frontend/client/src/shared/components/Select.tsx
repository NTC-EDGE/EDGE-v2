import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  StyleSheet,
  TouchableOpacity,
  Modal,
  FlatList,
  Platform,
  ViewStyle,
  Pressable,
  useWindowDimensions,
} from 'react-native';
import { Icon as Lucide } from '@edge/ui';
import { TYPOGRAPHY, SHADOWS } from '../theme/tokens';
import {
  AnchoredPopoverFrame,
  DEFAULT_MAX_VISIBLE_OPTIONS,
  SELECT_OPTION_ROW_HEIGHT,
  SelectOption,
  computeAnchoredPopoverFrame,
  computeDropdownListMaxHeight,
  filterSelectOptions,
  findSelectedOption,
  shouldShowSelectSearch,
} from './selectHelpers';

export type { SelectOption };

type LucideIconName = React.ComponentProps<typeof Lucide>['name'];

interface SelectProps {
  label?: string;
  placeholder?: string;
  emptyText?: string;
  value: string;
  onValueChange: (value: string) => void;
  options: SelectOption[];
  error?: string;
  style?: ViewStyle;
  iconName?: LucideIconName;
  required?: boolean;
  disabled?: boolean;
  maxVisibleOptions?: number;
  searchable?: boolean;
  searchPlaceholder?: string;
}

const SEARCH_BAR_HEIGHT = 50;
const SCROLL_FOOTER_HEIGHT = 30;
const POPOVER_CHROME_PADDING = 10;

export function Select({
  label,
  placeholder = 'Select an option...',
  emptyText = 'No data found.',
  value,
  onValueChange,
  options,
  error,
  style,
  iconName,
  required,
  disabled = false,
  maxVisibleOptions = DEFAULT_MAX_VISIBLE_OPTIONS,
  searchable,
  searchPlaceholder = 'Search...',
}: SelectProps) {
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const isDesktopWeb = Platform.OS === 'web' && windowWidth >= 640;

  const [modalVisible, setModalVisible] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [highlightedIndex, setHighlightedIndex] = useState(-1);
  const [anchorFrame, setAnchorFrame] = useState<AnchoredPopoverFrame | null>(null);

  const triggerRef = useRef<View | null>(null);
  const listRef = useRef<FlatList<SelectOption> | null>(null);

  const selectedOption = useMemo(
    () => findSelectedOption(options, value),
    [options, value]
  );

  const showSearch = useMemo(
    () => shouldShowSelectSearch(options.length, searchable),
    [options.length, searchable]
  );

  const filteredOptions = useMemo(
    () => (showSearch ? filterSelectOptions(options, searchQuery) : options),
    [options, searchQuery, showSearch]
  );

  const baseListMaxHeight = useMemo(
    () => computeDropdownListMaxHeight(maxVisibleOptions, SELECT_OPTION_ROW_HEIGHT),
    [maxVisibleOptions]
  );

  const hasMoreToScroll = filteredOptions.length > maxVisibleOptions;

  const estimatedChromeHeight =
    (showSearch ? SEARCH_BAR_HEIGHT : 0) +
    (options.length > maxVisibleOptions ? SCROLL_FOOTER_HEIGHT : 0) +
    POPOVER_CHROME_PADDING;

  const handleClose = useCallback(() => {
    setModalVisible(false);
    setSearchQuery('');
    setHighlightedIndex(-1);
  }, []);

  const handleSelect = useCallback(
    (val: string) => {
      onValueChange(val);
      handleClose();
    },
    [onValueChange, handleClose]
  );

  const openDropdown = useCallback(() => {
    if (disabled) {
      return;
    }
    setSearchQuery('');
    const currentIdx = options.findIndex(
      (opt) =>
        selectedOption !== undefined &&
        opt.value === selectedOption.value &&
        opt.label === selectedOption.label
    );
    setHighlightedIndex(currentIdx);

    if (isDesktopWeb && triggerRef.current !== null) {
      triggerRef.current.measureInWindow((x, y, w, h) => {
        if (w > 0 && h > 0) {
          const estimatedHeight =
            Math.min(
              baseListMaxHeight,
              Math.max(SELECT_OPTION_ROW_HEIGHT * 2, options.length * SELECT_OPTION_ROW_HEIGHT + 8)
            ) + estimatedChromeHeight;

          const frame = computeAnchoredPopoverFrame(
            { x, y, width: w, height: h },
            { width: windowWidth, height: windowHeight },
            estimatedHeight
          );
          setAnchorFrame(frame);
        } else {
          setAnchorFrame(null);
        }
        setModalVisible(true);
      });
    } else {
      setAnchorFrame(null);
      setModalVisible(true);
    }
  }, [
    disabled,
    options,
    selectedOption,
    isDesktopWeb,
    baseListMaxHeight,
    estimatedChromeHeight,
    windowWidth,
    windowHeight,
  ]);

  // Keyboard navigation & outside resize dismissal on web
  useEffect(() => {
    if (!modalVisible || Platform.OS !== 'web' || typeof window === 'undefined') {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        handleClose();
        return;
      }
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        setHighlightedIndex((prev) => {
          if (filteredOptions.length === 0) return -1;
          const next = prev < filteredOptions.length - 1 ? prev + 1 : 0;
          listRef.current?.scrollToIndex({ index: next, animated: false, viewPosition: 0.5 });
          return next;
        });
        return;
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault();
        setHighlightedIndex((prev) => {
          if (filteredOptions.length === 0) return -1;
          const next = prev > 0 ? prev - 1 : filteredOptions.length - 1;
          listRef.current?.scrollToIndex({ index: next, animated: false, viewPosition: 0.5 });
          return next;
        });
        return;
      }
      if (event.key === 'Enter' && highlightedIndex >= 0 && highlightedIndex < filteredOptions.length) {
        const chosen = filteredOptions[highlightedIndex];
        if (chosen !== undefined) {
          event.preventDefault();
          handleSelect(chosen.value);
        }
      }
    };

    const handleResize = () => {
      handleClose();
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleResize);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleResize);
    };
  }, [modalVisible, filteredOptions, highlightedIndex, handleClose, handleSelect]);

  // Keep highlighted index valid when search query filters the list
  useEffect(() => {
    if (!modalVisible) {
      return;
    }
    if (searchQuery.trim().length > 0) {
      setHighlightedIndex(filteredOptions.length > 0 ? 0 : -1);
    }
  }, [modalVisible, searchQuery, filteredOptions.length]);

  const getRowStyles = (): ViewStyle[] => {
    const list: ViewStyle[] = [styles.inputRow];
    if (modalVisible) {
      list.push(styles.rowFocused);
    }
    if (error !== undefined && error.length > 0) {
      list.push(styles.rowError);
    }
    if (disabled) {
      list.push(styles.rowDisabled);
    }
    return list;
  };

  const useAnchoredDesktop = isDesktopWeb && anchorFrame !== null;
  const effectiveListMaxHeight = useAnchoredDesktop && anchorFrame !== null
    ? Math.max(
        SELECT_OPTION_ROW_HEIGHT * 2,
        Math.min(baseListMaxHeight, anchorFrame.maxHeight - estimatedChromeHeight)
      )
    : baseListMaxHeight;

  const trimmedValue = typeof value === 'string' ? value.trim() : '';
  const hasSelectedValue = selectedOption !== undefined || trimmedValue.length > 0;
  const displayLabel =
    selectedOption !== undefined
      ? selectedOption.label
      : trimmedValue.length > 0
      ? trimmedValue
      : options.length === 0
      ? emptyText
      : placeholder;

  const renderOptionsBody = () => (
    <>
      {showSearch && (
        <View style={styles.searchContainer}>
          <Lucide name="search" size={14} color="#64748B" />
          <TextInput
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder={searchPlaceholder}
            placeholderTextColor="#94A3B8"
            style={styles.searchInput}
            autoCapitalize="none"
            autoCorrect={false}
          />
          {searchQuery.length > 0 && (
            <TouchableOpacity
              onPress={() => setSearchQuery('')}
              hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
              accessibilityLabel="Clear search"
            >
              <Lucide name="x" size={14} color="#64748B" />
            </TouchableOpacity>
          )}
        </View>
      )}

      <FlatList
        ref={listRef}
        data={filteredOptions}
        keyExtractor={(item, index) => `${item.value}-${index}`}
        showsVerticalScrollIndicator={true}
        persistentScrollbar={true}
        nestedScrollEnabled={true}
        keyboardShouldPersistTaps="handled"
        getItemLayout={(_data, index) => ({
          length: SELECT_OPTION_ROW_HEIGHT,
          offset: SELECT_OPTION_ROW_HEIGHT * index,
          index,
        })}
        onScrollToIndexFailed={() => {
          // Ignore transient layout measurement mismatches while filtering
        }}
        ListEmptyComponent={
          <View style={styles.emptyBox}>
            <Lucide name="inbox" size={22} color="#94A3B8" style={{ marginBottom: 6 }} />
            <Text style={styles.emptyText}>
              {searchQuery.trim().length > 0 ? 'No matching options.' : emptyText}
            </Text>
          </View>
        }
        renderItem={({ item, index }) => {
          const isSelected =
            selectedOption !== undefined
              ? item.value === selectedOption.value && item.label === selectedOption.label
              : item.value === value;
          const isHighlighted = index === highlightedIndex;
          return (
            <TouchableOpacity
              activeOpacity={0.65}
              style={[
                styles.optionItem,
                isHighlighted && !isSelected && styles.optionItemHighlighted,
                isSelected && styles.optionItemSelected,
              ]}
              onPress={() => handleSelect(item.value)}
            >
              <Text
                numberOfLines={1}
                style={[
                  styles.optionText,
                  isSelected && styles.optionTextSelected,
                ]}
              >
                {item.label}
              </Text>
              {isSelected && <Lucide name="check" size={16} color="#0F2C59" />}
            </TouchableOpacity>
          );
        }}
        style={[styles.list, { maxHeight: effectiveListMaxHeight }]}
        contentContainerStyle={styles.listContent}
      />

      {hasMoreToScroll && (
        <View style={styles.scrollFooter}>
          <Lucide name="chevron-down" size={12} color="#64748B" />
          <Text style={styles.scrollFooterText}>
            Scroll for more ({filteredOptions.length})
          </Text>
        </View>
      )}
    </>
  );

  return (
    <View style={[styles.container, style]}>
      {label !== undefined && label.length > 0 ? (
        <Text style={styles.label}>
          {label}
          {required ? <Text style={styles.requiredMark}> *</Text> : null}
        </Text>
      ) : null}

      <View ref={triggerRef} collapsable={false}>
        <TouchableOpacity
          activeOpacity={0.8}
          disabled={disabled}
          onPress={openDropdown}
          accessibilityRole="button"
          accessibilityLabel={label || placeholder}
          style={getRowStyles()}
        >
          {iconName !== undefined ? (
            <Lucide name={iconName} size={16} color="#64748B" style={styles.icon} />
          ) : null}
          <Text
            numberOfLines={1}
            style={[
              styles.valueText,
              !hasSelectedValue ? styles.placeholderText : styles.selectedText,
              disabled && styles.disabledText,
            ]}
          >
            {displayLabel}
          </Text>
          <Lucide
            name={modalVisible ? 'chevron-up' : 'chevron-down'}
            size={16}
            color="#64748B"
          />
        </TouchableOpacity>
      </View>

      {error !== undefined && error.length > 0 ? (
        <Text style={styles.errorText}>{error}</Text>
      ) : null}

      <Modal
        visible={modalVisible}
        transparent={true}
        animationType="fade"
        onRequestClose={handleClose}
      >
        {useAnchoredDesktop && anchorFrame !== null ? (
          <View style={styles.anchoredOverlay}>
            <Pressable
              style={StyleSheet.absoluteFill}
              onPress={handleClose}
              accessibilityLabel="Close dropdown"
            />
            <View
              style={[
                styles.anchoredPopover,
                SHADOWS.modal,
                {
                  top: anchorFrame.top,
                  left: anchorFrame.left,
                  width: anchorFrame.width,
                },
              ]}
            >
              {renderOptionsBody()}
            </View>
          </View>
        ) : (
          <View style={styles.modalOverlay}>
            <Pressable
              style={StyleSheet.absoluteFill}
              onPress={handleClose}
              accessibilityLabel="Close dropdown"
            />
            <View style={[styles.modalCard, SHADOWS.modal]}>
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle} numberOfLines={1}>
                  {label || 'Select Option'}
                </Text>
                <TouchableOpacity onPress={handleClose} style={styles.closeBtn}>
                  <Lucide name="x" size={18} color="#64748B" />
                </TouchableOpacity>
              </View>
              {renderOptionsBody()}
            </View>
          </View>
        )}
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: '100%',
    marginBottom: 14,
  },
  label: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    fontWeight: '600',
    color: '#334155',
    marginBottom: 6,
  },
  requiredMark: {
    color: '#EF4444',
    fontWeight: '800',
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    width: '100%',
    height: 44,
    backgroundColor: '#FFFFFF',
    borderColor: '#CBD5E1',
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 14,
    gap: 8,
  },
  rowFocused: {
    borderColor: '#1D4ED8',
    borderWidth: 1.5,
  },
  rowError: {
    borderColor: '#EF4444',
    borderWidth: 1.5,
  },
  rowDisabled: {
    backgroundColor: '#F8FAFC',
    opacity: 0.8,
  },
  icon: {
    marginRight: 2,
  },
  valueText: {
    flex: 1,
    fontSize: 14,
    fontFamily: TYPOGRAPHY.fonts.primary,
  },
  placeholderText: {
    color: 'rgba(100, 116, 139, 0.52)',
  },
  selectedText: {
    color: '#0F172A',
  },
  disabledText: {
    color: '#475569',
  },
  errorText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    color: '#EF4444',
    marginTop: 4,
  },
  anchoredOverlay: {
    flex: 1,
  },
  anchoredPopover: {
    position: 'absolute',
    backgroundColor: '#FFFFFF',
    borderColor: '#CBD5E1',
    borderWidth: 1,
    borderRadius: 12,
    overflow: 'hidden',
    ...Platform.select({
      web: {
        boxShadow: '0 12px 28px -6px rgba(15, 23, 42, 0.16), 0 4px 10px -2px rgba(15, 23, 42, 0.08)',
      },
    }),
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.4)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalCard: {
    backgroundColor: '#FFFFFF',
    borderColor: '#CBD5E1',
    borderWidth: 1,
    borderRadius: 14,
    width: '100%',
    maxWidth: 440,
    overflow: 'hidden',
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
    backgroundColor: '#F8FAFC',
    gap: 8,
  },
  modalTitle: {
    flex: 1,
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 14,
    fontWeight: '700',
    color: '#0F2C59',
  },
  closeBtn: {
    padding: 4,
  },
  searchContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    height: SEARCH_BAR_HEIGHT,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
    backgroundColor: '#F8FAFC',
  },
  searchInput: {
    flex: 1,
    height: 34,
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13.5,
    color: '#0F172A',
    paddingVertical: 4,
    outlineWidth: 0,
  },
  list: {
    width: '100%',
  },
  listContent: {
    paddingVertical: 4,
  },
  optionItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    height: SELECT_OPTION_ROW_HEIGHT,
    paddingHorizontal: 14,
  },
  optionItemHighlighted: {
    backgroundColor: '#F1F5F9',
  },
  optionItemSelected: {
    backgroundColor: '#EFF6FF',
  },
  optionText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13.5,
    color: '#1E293B',
    flex: 1,
    marginRight: 8,
  },
  optionTextSelected: {
    color: '#0F2C59',
    fontWeight: '700',
  },
  emptyBox: {
    paddingVertical: 24,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    color: '#64748B',
    fontStyle: 'italic',
  },
  scrollFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    height: SCROLL_FOOTER_HEIGHT,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
    backgroundColor: '#F8FAFC',
  },
  scrollFooterText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    fontWeight: '600',
    color: '#64748B',
  },
});
