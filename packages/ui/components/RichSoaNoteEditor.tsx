import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  StyleSheet,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  Platform,
  TextStyle,
} from 'react-native';
import { Feather as Lucide } from '@expo/vector-icons';
import { useTheme } from '../theme/useTheme';
import {
  SoaRichTextRun,
  parseSoaRichText,
  stripSoaRichText,
  normalizeCssColorToHex,
  serializeSoaRunsToMarkup,
  renderSoaEditorHtml,
} from './richSoaNoteUtils';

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

const ALLOWED_COLOR_HEXES = new Set<string>(
  COLOR_OPTIONS.map((o) => o.hex).filter((h): h is string => h !== null)
);

const BLOCK_TAGS = new Set<string>(['DIV', 'P', 'LI', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'BLOCKQUOTE']);

interface FormatState {
  bold: boolean;
  italic: boolean;
  underline: boolean;
  colorHex: string | null;
}

function resolveAllowedColorHex(rawColor?: string | null, defaultTextHex?: string | null): string | null {
  const hex = normalizeCssColorToHex(rawColor);
  if (hex === null) return null;
  if (defaultTextHex !== null && defaultTextHex !== undefined && hex === defaultTextHex.toUpperCase()) {
    return null;
  }
  if (ALLOWED_COLOR_HEXES.has(hex)) {
    return hex;
  }
  return hex;
}

function isBoldFontWeight(weight: string): boolean {
  const normalized = weight.trim().toLowerCase();
  if (normalized === 'bold' || normalized === 'bolder') return true;
  const numeric = Number(normalized);
  return Number.isFinite(numeric) && numeric >= 600;
}

function serializeDomNodeToRuns(
  node: Node,
  inherited: FormatState,
  runs: SoaRichTextRun[],
  defaultTextHex: string | null
): void {
  if (node.nodeType === 3) {
    const text = (node.nodeValue ?? '').replace(/\u00A0/g, ' ');
    if (text.length > 0) {
      runs.push({
        text,
        bold: inherited.bold,
        italic: inherited.italic,
        underline: inherited.underline,
        colorHex: inherited.colorHex,
      });
    }
    return;
  }

  if (node.nodeType !== 1 || !(node instanceof HTMLElement)) {
    return;
  }

  const tag = node.tagName.toUpperCase();
  if (tag === 'SCRIPT' || tag === 'STYLE') {
    return;
  }

  if (tag === 'BR') {
    runs.push({
      text: '\n',
      bold: false,
      italic: false,
      underline: false,
      colorHex: null,
    });
    return;
  }

  let nextState: FormatState = { ...inherited };

  if (tag === 'B' || tag === 'STRONG') {
    nextState = { ...nextState, bold: true };
  } else if (tag === 'I' || tag === 'EM') {
    nextState = { ...nextState, italic: true };
  } else if (tag === 'U') {
    nextState = { ...nextState, underline: true };
  } else if (tag === 'FONT') {
    const fontColor = node.getAttribute('color');
    const resolved = resolveAllowedColorHex(fontColor, defaultTextHex);
    nextState = { ...nextState, colorHex: resolved };
  }

  const inlineStyle = node.style;
  if (inlineStyle.fontWeight) {
    if (isBoldFontWeight(inlineStyle.fontWeight)) {
      nextState = { ...nextState, bold: true };
    } else if (inlineStyle.fontWeight === 'normal' || inlineStyle.fontWeight === '400') {
      nextState = { ...nextState, bold: false };
    }
  }
  if (inlineStyle.fontStyle) {
    if (inlineStyle.fontStyle === 'italic' || inlineStyle.fontStyle === 'oblique') {
      nextState = { ...nextState, italic: true };
    } else if (inlineStyle.fontStyle === 'normal') {
      nextState = { ...nextState, italic: false };
    }
  }
  const textDec = `${inlineStyle.textDecoration || ''} ${inlineStyle.textDecorationLine || ''}`.toLowerCase();
  if (textDec.includes('underline')) {
    nextState = { ...nextState, underline: true };
  } else if (textDec.includes('none')) {
    nextState = { ...nextState, underline: false };
  }
  if (inlineStyle.color) {
    const resolved = resolveAllowedColorHex(inlineStyle.color, defaultTextHex);
    nextState = { ...nextState, colorHex: resolved };
  }

  const isBlock = BLOCK_TAGS.has(tag);
  if (isBlock && runs.length > 0) {
    const lastRun = runs[runs.length - 1];
    if (lastRun !== undefined && !lastRun.text.endsWith('\n')) {
      runs.push({ text: '\n', bold: false, italic: false, underline: false, colorHex: null });
    }
  }

  const childNodes = Array.from(node.childNodes);
  for (let i = 0; i < childNodes.length; i++) {
    const child = childNodes[i];
    if (child === undefined) continue;
    if (
      isBlock &&
      i === childNodes.length - 1 &&
      child instanceof HTMLElement &&
      child.tagName.toUpperCase() === 'BR' &&
      childNodes.length > 1
    ) {
      continue;
    }
    serializeDomNodeToRuns(child, nextState, runs, defaultTextHex);
  }
}

function serializeEditorElement(root: HTMLElement, defaultTextHex: string | null): string {
  const runs: SoaRichTextRun[] = [];
  const children = Array.from(root.childNodes);
  for (let i = 0; i < children.length; i++) {
    const child = children[i];
    if (child === undefined) continue;
    if (
      children.length === 1 &&
      child instanceof HTMLElement &&
      child.tagName.toUpperCase() === 'BR'
    ) {
      continue;
    }
    serializeDomNodeToRuns(
      child,
      { bold: false, italic: false, underline: false, colorHex: null },
      runs,
      defaultTextHex
    );
  }
  while (runs.length > 0 && runs[runs.length - 1]?.text === '\n' && runs.every((r) => r.text === '\n')) {
    runs.pop();
  }
  return serializeSoaRunsToMarkup(runs);
}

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
  disabled = false,
}: RichSoaNoteEditorProps) {
  const { colors, isDark } = useTheme();
  const isWeb = Platform.OS === 'web';

  const editorRef = useRef<HTMLDivElement | null>(null);
  const lastEmittedValueRef = useRef<string | null>(null);
  const savedRangeRef = useRef<Range | null>(null);
  const defaultTextHex = normalizeCssColorToHex(colors.text) ?? (isDark ? '#F8FAFC' : '#0F172A');

  const [activeFormat, setActiveFormat] = useState<FormatState>({
    bold: false,
    italic: false,
    underline: false,
    colorHex: null,
  });

  // Ensure bold/italic/underline tags always render visibly inside the WYSIWYG surface on web
  useEffect(() => {
    if (!isWeb || typeof document === 'undefined') return;
    const styleId = 'edge-rich-soa-editor-style';
    if (document.getElementById(styleId) === null) {
      const styleTag = document.createElement('style');
      styleTag.id = styleId;
      styleTag.textContent = `
        [data-rich-soa-editor="true"] b,
        [data-rich-soa-editor="true"] strong { font-weight: 700 !important; }
        [data-rich-soa-editor="true"] i,
        [data-rich-soa-editor="true"] em { font-style: italic !important; }
        [data-rich-soa-editor="true"] u { text-decoration: underline !important; }
      `;
      document.head.appendChild(styleTag);
    }
  }, [isWeb]);

  // Hydrate WYSIWYG DOM on mount & whenever external value changes (e.g., template selection or modal open)
  useEffect(() => {
    if (!isWeb) return;
    const el = editorRef.current;
    if (el === null) return;
    if (lastEmittedValueRef.current === value) {
      return;
    }
    el.innerHTML = renderSoaEditorHtml(value);
    lastEmittedValueRef.current = value;
  }, [isWeb, value]);

  const captureCurrentSelection = useCallback(() => {
    if (!isWeb || typeof document === 'undefined') return;
    const el = editorRef.current;
    if (el === null) return;

    const sel = document.getSelection();
    if (sel === null || sel.rangeCount === 0) return;
    const range = sel.getRangeAt(0);
    if (el.contains(range.commonAncestorContainer)) {
      savedRangeRef.current = range.cloneRange();
    }
  }, [isWeb]);

  const refreshActiveFormatFromSelection = useCallback(() => {
    if (!isWeb || typeof document === 'undefined') return;
    const el = editorRef.current;
    if (el === null) return;

    const sel = document.getSelection();
    if (sel === null || sel.rangeCount === 0) return;
    const anchorNode = sel.anchorNode;
    if (anchorNode === null || !el.contains(anchorNode)) return;

    captureCurrentSelection();

    try {
      const bold = document.queryCommandState('bold');
      const italic = document.queryCommandState('italic');
      const underline = document.queryCommandState('underline');
      const rawColor = document.queryCommandValue('foreColor');
      const colorHex = resolveAllowedColorHex(
        typeof rawColor === 'string' ? rawColor : null,
        defaultTextHex
      );
      setActiveFormat({ bold, italic, underline, colorHex });
    } catch {
      // Ignore browser command-state quirks
    }
  }, [isWeb, defaultTextHex, captureCurrentSelection]);

  useEffect(() => {
    if (!isWeb || typeof document === 'undefined') return;
    const onSelectionChange = () => {
      refreshActiveFormatFromSelection();
    };
    document.addEventListener('selectionchange', onSelectionChange);
    return () => {
      document.removeEventListener('selectionchange', onSelectionChange);
    };
  }, [isWeb, refreshActiveFormatFromSelection]);

  const syncFromWebDom = useCallback(() => {
    const el = editorRef.current;
    if (el === null) return;
    const serialized = serializeEditorElement(el, defaultTextHex);
    lastEmittedValueRef.current = serialized;
    onChangeText(serialized);
    refreshActiveFormatFromSelection();
  }, [defaultTextHex, onChangeText, refreshActiveFormatFromSelection]);

  const restoreFocusAndSelection = useCallback(() => {
    const el = editorRef.current;
    if (el === null || typeof document === 'undefined') return;
    el.focus();

    const sel = document.getSelection();
    if (sel === null) return;

    const hasLiveSelectionInside =
      sel.rangeCount > 0 && el.contains(sel.getRangeAt(0).commonAncestorContainer);
    if (!hasLiveSelectionInside && savedRangeRef.current !== null && el.contains(savedRangeRef.current.commonAncestorContainer)) {
      sel.removeAllRanges();
      sel.addRange(savedRangeRef.current);
    }
  }, []);

  const execWebCommand = useCallback(
    (command: string, commandValue?: string, useCss = false) => {
      if (disabled || !isWeb || typeof document === 'undefined') return;
      restoreFocusAndSelection();
      try {
        document.execCommand('styleWithCSS', false, useCss ? 'true' : 'false');
        document.execCommand(command, false, commandValue);
      } catch {
        // Ignore unsupported execCommand edge cases
      }
      syncFromWebDom();
    },
    [disabled, isWeb, restoreFocusAndSelection, syncFromWebDom]
  );

  // Native (non-web) fallback: never show raw HTML tags; store whole-note styling cleanly
  const nativePlainText = isWeb ? '' : stripSoaRichText(value);
  const nativeRuns = isWeb ? [] : parseSoaRichText(value);
  const nativeFirstRun = nativeRuns[0];
  const nativeStyleState: FormatState = {
    bold: nativeFirstRun?.bold ?? false,
    italic: nativeFirstRun?.italic ?? false,
    underline: nativeFirstRun?.underline ?? false,
    colorHex: nativeFirstRun?.colorHex ?? null,
  };

  const applyNativeStyleUpdate = (nextPlain: string, nextFmt: FormatState) => {
    if (nextPlain.length === 0) {
      onChangeText('');
      return;
    }
    const serialized = serializeSoaRunsToMarkup([
      {
        text: nextPlain,
        bold: nextFmt.bold,
        italic: nextFmt.italic,
        underline: nextFmt.underline,
        colorHex: nextFmt.colorHex,
      },
    ]);
    onChangeText(serialized);
  };

  const handleToggleBold = () => {
    if (disabled) return;
    if (isWeb) {
      execWebCommand('bold', undefined, false);
      return;
    }
    applyNativeStyleUpdate(nativePlainText, { ...nativeStyleState, bold: !nativeStyleState.bold });
  };

  const handleToggleItalic = () => {
    if (disabled) return;
    if (isWeb) {
      execWebCommand('italic', undefined, false);
      return;
    }
    applyNativeStyleUpdate(nativePlainText, { ...nativeStyleState, italic: !nativeStyleState.italic });
  };

  const handleToggleUnderline = () => {
    if (disabled) return;
    if (isWeb) {
      execWebCommand('underline', undefined, false);
      return;
    }
    applyNativeStyleUpdate(nativePlainText, {
      ...nativeStyleState,
      underline: !nativeStyleState.underline,
    });
  };

  const handleApplyColor = (hex: string | null) => {
    if (disabled) return;
    if (isWeb) {
      execWebCommand('foreColor', hex ?? defaultTextHex, true);
      return;
    }
    applyNativeStyleUpdate(nativePlainText, { ...nativeStyleState, colorHex: hex });
  };

  const handleClearFormatting = () => {
    if (disabled) return;
    if (isWeb) {
      const el = editorRef.current;
      if (el === null || typeof document === 'undefined') return;
      restoreFocusAndSelection();
      const sel = document.getSelection();
      const hasRangeSelection =
        sel !== null &&
        sel.rangeCount > 0 &&
        !sel.isCollapsed &&
        sel.anchorNode !== null &&
        el.contains(sel.anchorNode);

      if (hasRangeSelection) {
        try {
          document.execCommand('removeFormat', false);
          document.execCommand('styleWithCSS', false, 'true');
          document.execCommand('foreColor', false, defaultTextHex);
        } catch {
          // ignore
        }
        syncFromWebDom();
      } else {
        const plain = stripSoaRichText(value);
        el.innerHTML = renderSoaEditorHtml(plain);
        lastEmittedValueRef.current = plain;
        savedRangeRef.current = null;
        setActiveFormat({ bold: false, italic: false, underline: false, colorHex: null });
        onChangeText(plain);
      }
      return;
    }

    onChangeText(stripSoaRichText(value));
  };

  const currentFormat = isWeb ? activeFormat : nativeStyleState;
  const isEmpty = stripSoaRichText(value).trim().length === 0;
  const inputBg = isDark ? colors.neutral[100] : '#FFFFFF';
  const toolbarBg = isDark ? colors.neutral[200] : '#F8FAFC';
  const activeBg = isDark ? 'rgba(59, 130, 246, 0.2)' : '#EFF6FF';
  const activeBorder = colors.brand[600];

  const nativeInputStyle: TextStyle = {
    fontWeight: nativeStyleState.bold ? '700' : '400',
    fontStyle: nativeStyleState.italic ? 'italic' : 'normal',
    textDecorationLine: nativeStyleState.underline ? 'underline' : 'none',
    color: nativeStyleState.colorHex ?? colors.text,
  };

  const renderWebButton = (
    key: string,
    label: string,
    isActive: boolean,
    onClick: () => void,
    content: React.ReactNode,
    extraStyle?: React.CSSProperties
  ) =>
    React.createElement(
      'button',
      {
        key,
        type: 'button',
        disabled,
        'aria-label': label,
        'aria-pressed': isActive,
        onMouseDown: (e: React.MouseEvent<HTMLButtonElement>) => {
          // Critical: prevent button mousedown from blurring contentEditable & collapsing selection
          e.preventDefault();
        },
        onClick: (e: React.MouseEvent<HTMLButtonElement>) => {
          e.preventDefault();
          onClick();
        },
        style: {
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 4,
          height: 26,
          padding: '0 7px',
          borderRadius: 5,
          border: `1px solid ${isActive ? activeBorder : colors.border}`,
          backgroundColor: isActive ? activeBg : inputBg,
          color: isActive ? colors.brand[700] : colors.text,
          cursor: disabled ? 'not-allowed' : 'pointer',
          opacity: disabled ? 0.6 : 1,
          fontSize: 12,
          fontFamily: 'inherit',
          userSelect: 'none',
          outline: 'none',
          ...extraStyle,
        },
      },
      content
    );

  return (
    <View style={[styles.wrapper, { borderColor: colors.border, backgroundColor: inputBg }]}>
      {/* Visual Formatting Toolbar */}
      <View style={[styles.toolbar, { backgroundColor: toolbarBg, borderBottomColor: colors.border }]}>
        {isWeb ? (
          <>
            <View style={styles.toolbarGroup}>
              {renderWebButton(
                'bold',
                'Bold',
                currentFormat.bold,
                handleToggleBold,
                React.createElement('span', { style: { fontWeight: 800 } }, 'B'),
                { minWidth: 28, padding: 0 }
              )}
              {renderWebButton(
                'italic',
                'Italic',
                currentFormat.italic,
                handleToggleItalic,
                React.createElement('span', { style: { fontStyle: 'italic', fontWeight: 700 } }, 'I'),
                { minWidth: 28, padding: 0 }
              )}
              {renderWebButton(
                'underline',
                'Underline',
                currentFormat.underline,
                handleToggleUnderline,
                React.createElement('span', { style: { textDecoration: 'underline', fontWeight: 700 } }, 'U'),
                { minWidth: 28, padding: 0 }
              )}
            </View>

            <View style={[styles.divider, { backgroundColor: colors.border }]} />

            <View style={styles.toolbarGroup}>
              {COLOR_OPTIONS.map((opt) => {
                const isSelected =
                  opt.hex === null
                    ? currentFormat.colorHex === null
                    : currentFormat.colorHex === opt.hex;
                return renderWebButton(
                  opt.label,
                  `Text color ${opt.label}`,
                  isSelected,
                  () => handleApplyColor(opt.hex),
                  React.createElement(
                    React.Fragment,
                    null,
                    React.createElement('span', {
                      style: {
                        width: 9,
                        height: 9,
                        borderRadius: 5,
                        backgroundColor: opt.swatch,
                        display: 'inline-block',
                      },
                    }),
                    React.createElement(
                      'span',
                      { style: { fontSize: 11, fontWeight: 600, color: opt.hex ?? colors.text } },
                      opt.label
                    )
                  )
                );
              })}
            </View>

            {renderWebButton(
              'clear',
              'Clear formatting',
              false,
              handleClearFormatting,
              React.createElement(
                React.Fragment,
                null,
                <Lucide name="rotate-ccw" size={12} color={colors.textMuted} />,
                React.createElement(
                  'span',
                  { style: { fontSize: 11, fontWeight: 600, color: colors.textMuted } },
                  'Clear'
                )
              ),
              { marginLeft: 'auto' }
            )}
          </>
        ) : (
          <>
            <View style={styles.toolbarGroup}>
              <TouchableOpacity
                disabled={disabled}
                onPress={handleToggleBold}
                style={[
                  styles.toolBtn,
                  {
                    borderColor: currentFormat.bold ? activeBorder : colors.border,
                    backgroundColor: currentFormat.bold ? activeBg : inputBg,
                  },
                ]}
                accessibilityLabel="Bold"
              >
                <Text
                  style={[
                    styles.toolBtnBold,
                    { color: currentFormat.bold ? colors.brand[700] : colors.text },
                  ]}
                >
                  B
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                disabled={disabled}
                onPress={handleToggleItalic}
                style={[
                  styles.toolBtn,
                  {
                    borderColor: currentFormat.italic ? activeBorder : colors.border,
                    backgroundColor: currentFormat.italic ? activeBg : inputBg,
                  },
                ]}
                accessibilityLabel="Italic"
              >
                <Text
                  style={[
                    styles.toolBtnItalic,
                    { color: currentFormat.italic ? colors.brand[700] : colors.text },
                  ]}
                >
                  I
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                disabled={disabled}
                onPress={handleToggleUnderline}
                style={[
                  styles.toolBtn,
                  {
                    borderColor: currentFormat.underline ? activeBorder : colors.border,
                    backgroundColor: currentFormat.underline ? activeBg : inputBg,
                  },
                ]}
                accessibilityLabel="Underline"
              >
                <Text
                  style={[
                    styles.toolBtnUnderline,
                    { color: currentFormat.underline ? colors.brand[700] : colors.text },
                  ]}
                >
                  U
                </Text>
              </TouchableOpacity>
            </View>

            <View style={[styles.divider, { backgroundColor: colors.border }]} />

            <View style={styles.toolbarGroup}>
              {COLOR_OPTIONS.map((opt) => {
                const isSelected =
                  opt.hex === null
                    ? currentFormat.colorHex === null
                    : currentFormat.colorHex === opt.hex;
                return (
                  <TouchableOpacity
                    key={opt.label}
                    disabled={disabled}
                    onPress={() => handleApplyColor(opt.hex)}
                    style={[
                      styles.colorBtn,
                      {
                        borderColor: isSelected ? activeBorder : colors.border,
                        backgroundColor: isSelected ? activeBg : inputBg,
                      },
                    ]}
                    accessibilityLabel={`Text color ${opt.label}`}
                  >
                    <View style={[styles.colorDot, { backgroundColor: opt.swatch }]} />
                    <Text style={[styles.colorLabel, { color: opt.hex ?? colors.text }]}>
                      {opt.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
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
          </>
        )}
      </View>

      {/* WYSIWYG Visual Editor Surface (No raw tags or code ever shown) */}
      {isWeb ? (
        <View style={[styles.webEditorWrapper, { minHeight, backgroundColor: inputBg }]}>
          {isEmpty && (
            <Text
              pointerEvents="none"
              style={[styles.webPlaceholder, { color: colors.neutral[400] }]}
            >
              {placeholder}
            </Text>
          )}
          {React.createElement('div', {
            ref: editorRef,
            'data-rich-soa-editor': 'true',
            contentEditable: !disabled,
            suppressContentEditableWarning: true,
            role: 'textbox',
            'aria-multiline': 'true',
            'aria-label': 'SOA Notes',
            onInput: () => syncFromWebDom(),
            onKeyUp: () => refreshActiveFormatFromSelection(),
            onMouseUp: () => refreshActiveFormatFromSelection(),
            onBlur: () => {
              captureCurrentSelection();
              syncFromWebDom();
            },
            onPaste: (e: React.ClipboardEvent<HTMLDivElement>) => {
              e.preventDefault();
              const plain = e.clipboardData.getData('text/plain');
              if (plain.length > 0 && typeof document !== 'undefined') {
                try {
                  document.execCommand('insertText', false, plain);
                } catch {
                  // Fallback
                }
                syncFromWebDom();
              }
            },
            style: {
              minHeight,
              padding: '10px 12px',
              fontSize: 13,
              lineHeight: '20px',
              color: colors.text,
              backgroundColor: 'transparent',
              outline: 'none',
              border: 'none',
              whiteSpace: 'pre-wrap',
              wordBreak: 'break-word',
              cursor: disabled ? 'not-allowed' : 'text',
              opacity: disabled ? 0.65 : 1,
              fontFamily: 'inherit',
            },
          })}
        </View>
      ) : (
        <TextInput
          value={nativePlainText}
          onChangeText={(nextPlain) => applyNativeStyleUpdate(nextPlain, nativeStyleState)}
          editable={!disabled}
          multiline
          numberOfLines={numberOfLines}
          placeholder={placeholder}
          placeholderTextColor={colors.neutral[400]}
          style={[
            styles.input,
            nativeInputStyle,
            {
              minHeight,
              backgroundColor: inputBg,
            },
          ]}
        />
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
  webEditorWrapper: {
    position: 'relative',
    width: '100%',
  },
  webPlaceholder: {
    position: 'absolute',
    top: 10,
    left: 12,
    right: 12,
    fontSize: 13,
    lineHeight: 20,
    opacity: 0.7,
  },
  input: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13,
    textAlignVertical: 'top',
  },
});
