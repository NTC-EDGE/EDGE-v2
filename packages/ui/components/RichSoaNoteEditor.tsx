import React, { useState } from 'react';
import {
  StyleSheet,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  NativeSyntheticEvent,
  TextInputSelectionChangeEventData,
} from 'react-native';
import { Feather as Lucide } from '@expo/vector-icons';
import { useTheme } from '../theme/useTheme';
import { RichSoaNoteText, stripSoaRichText } from './RichSoaNoteText';

interface ColorOption {
  label: string;
  hex: string | null;
  swatch: string;
}

const COLOR_OPTIONS: ReadonlyArray<ColorOption> = [
  { label: 'Default', hex: null, swatch: '#1E293B' },
  { label: 'Red', hex: '#DC2626', swatch: '#DC2626' },
  { label: 'Blue', hex: '#1D4ED8', swatch: '#1D4ED8' },
  { label: 'Amber', hex: '#B45309', swatch: '#B45309' },
  { label: 'Green', hex: '#047857', swatch: '#047857' },
];

export interface RichSoaNoteEditorProps {
  value: string;
  onChangeText: (next: string) => void;
  placeholder?: string;
  numberOfLines?: number;
  minHeight?: number;
  showPreview?: boolean;
  disabled?: boolean;
}

export function RichSoaNoteEditor({
  value,
  onChangeText,
  placeholder = 'Enter SOA notes or payment instructions...',
  numberOfLines = 4,
  minHeight = 96,
  showPreview = true,
  disabled = false,
}: RichSoaNoteEditorProps) {
  const { colors, isDark } = useTheme();
  const [selection, setSelection] = useState<{ start: number; end: number }>({
    start: 0,
    end: 0,
  });

  const handleSelectionChange = (
    event: NativeSyntheticEvent<TextInputSelectionChangeEventData>
  ) => {
    setSelection(event.nativeEvent.selection);
  };

  const wrapSelection = (openTag: string, closeTag: string, fallbackText: string) => {
    if (disabled) return;
    const start = Math.max(0, Math.min(selection.start, value.length));
    const end = Math.max(start, Math.min(selection.end, value.length));
    const selectedText = value.slice(start, end);
    const inner = selectedText.length > 0 ? selectedText : fallbackText;
    const nextValue = `${value.slice(0, start)}${openTag}${inner}${closeTag}${value.slice(end)}`;
    onChangeText(nextValue);
  };

  const handleApplyColor = (hex: string | null) => {
    if (disabled) return;
    if (hex === null) {
      const start = Math.max(0, Math.min(selection.start, value.length));
      const end = Math.max(start, Math.min(selection.end, value.length));
      if (end > start) {
        const cleaned = stripSoaRichText(value.slice(start, end));
        onChangeText(`${value.slice(0, start)}${cleaned}${value.slice(end)}`);
      }
      return;
    }
    wrapSelection(`<span style="color:${hex}">`, '</span>', 'important note');
  };

  const handleClearFormatting = () => {
    if (disabled) return;
    const start = Math.max(0, Math.min(selection.start, value.length));
    const end = Math.max(start, Math.min(selection.end, value.length));
    if (end > start) {
      const cleaned = stripSoaRichText(value.slice(start, end));
      onChangeText(`${value.slice(0, start)}${cleaned}${value.slice(end)}`);
    } else {
      onChangeText(stripSoaRichText(value));
    }
  };

  const inputBg = isDark ? colors.neutral[100] : '#FFFFFF';
  const toolbarBg = isDark ? colors.neutral[200] : '#F8FAFC';

  return (
    <View style={[styles.wrapper, { borderColor: colors.border, backgroundColor: inputBg }]}>
      {/* Formatting Toolbar */}
      <View style={[styles.toolbar, { backgroundColor: toolbarBg, borderBottomColor: colors.border }]}>
        <View style={styles.toolbarGroup}>
          <TouchableOpacity
            disabled={disabled}
            onPress={() => wrapSelection('<b>', '</b>', 'bold text')}
            style={[styles.toolBtn, { borderColor: colors.border, backgroundColor: inputBg }]}
            accessibilityLabel="Bold"
          >
            <Text style={[styles.toolBtnBold, { color: colors.text }]}>B</Text>
          </TouchableOpacity>

          <TouchableOpacity
            disabled={disabled}
            onPress={() => wrapSelection('<i>', '</i>', 'italic text')}
            style={[styles.toolBtn, { borderColor: colors.border, backgroundColor: inputBg }]}
            accessibilityLabel="Italic"
          >
            <Text style={[styles.toolBtnItalic, { color: colors.text }]}>I</Text>
          </TouchableOpacity>

          <TouchableOpacity
            disabled={disabled}
            onPress={() => wrapSelection('<u>', '</u>', 'underlined text')}
            style={[styles.toolBtn, { borderColor: colors.border, backgroundColor: inputBg }]}
            accessibilityLabel="Underline"
          >
            <Text style={[styles.toolBtnUnderline, { color: colors.text }]}>U</Text>
          </TouchableOpacity>
        </View>

        <View style={[styles.divider, { backgroundColor: colors.border }]} />

        <View style={styles.toolbarGroup}>
          {COLOR_OPTIONS.map((opt) => (
            <TouchableOpacity
              key={opt.label}
              disabled={disabled}
              onPress={() => handleApplyColor(opt.hex)}
              style={[styles.colorBtn, { borderColor: colors.border, backgroundColor: inputBg }]}
              accessibilityLabel={`Text color ${opt.label}`}
            >
              <View style={[styles.colorDot, { backgroundColor: opt.swatch }]} />
              <Text style={[styles.colorLabel, { color: opt.hex ?? colors.text }]}>{opt.label}</Text>
            </TouchableOpacity>
          ))}
        </View>

        <TouchableOpacity
          disabled={disabled}
          onPress={handleClearFormatting}
          style={[styles.clearBtn, { borderColor: colors.border, backgroundColor: inputBg }]}
          accessibilityLabel="Clear formatting"
        >
          <Lucide name="rotate-ccw" size={12} color={colors.textMuted} />
          <Text style={[styles.clearText, { color: colors.textMuted }]}>Clear</Text>
        </TouchableOpacity>
      </View>

      {/* Multiline Text Input */}
      <TextInput
        value={value}
        onChangeText={onChangeText}
        onSelectionChange={handleSelectionChange}
        editable={!disabled}
        multiline
        numberOfLines={numberOfLines}
        placeholder={placeholder}
        placeholderTextColor={colors.neutral[400]}
        style={[
          styles.input,
          {
            minHeight,
            color: colors.text,
            backgroundColor: inputBg,
          },
        ]}
      />

      {/* Compact Live Styled Preview */}
      {showPreview && value.trim().length > 0 && (
        <View style={[styles.previewBox, { borderTopColor: colors.border, backgroundColor: toolbarBg }]}>
          <Text style={[styles.previewLabel, { color: colors.textMuted }]}>Preview</Text>
          <RichSoaNoteText
            value={value}
            style={[styles.previewText, { color: colors.text }]}
          />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    borderWidth: 1,
    borderRadius: 8,
    overflow: 'hidden',
  },
  toolbar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderBottomWidth: 1,
  },
  toolbarGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 4,
  },
  toolBtn: {
    width: 28,
    height: 26,
    borderRadius: 5,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  toolBtnBold: {
    fontSize: 12,
    fontWeight: '800',
  },
  toolBtnItalic: {
    fontSize: 12,
    fontStyle: 'italic',
    fontWeight: '700',
  },
  toolBtnUnderline: {
    fontSize: 12,
    textDecorationLine: 'underline',
    fontWeight: '700',
  },
  divider: {
    width: 1,
    height: 18,
    marginHorizontal: 2,
  },
  colorBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 7,
    height: 26,
    borderRadius: 5,
    borderWidth: 1,
  },
  colorDot: {
    width: 9,
    height: 9,
    borderRadius: 5,
  },
  colorLabel: {
    fontSize: 11,
    fontWeight: '600',
  },
  clearBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 7,
    height: 26,
    borderRadius: 5,
    borderWidth: 1,
    marginLeft: 'auto',
  },
  clearText: {
    fontSize: 11,
    fontWeight: '600',
  },
  input: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13,
    textAlignVertical: 'top',
  },
  previewBox: {
    borderTopWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 8,
    gap: 4,
  },
  previewLabel: {
    fontSize: 10,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  previewText: {
    fontSize: 12,
    lineHeight: 18,
  },
});
