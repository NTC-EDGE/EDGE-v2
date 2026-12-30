"use client";

import React, { useRef, useEffect, useCallback } from "react";
import { Bold, Italic, Underline, Eraser } from "lucide-react";

interface ColorSwatch {
  label: string;
  hex: string | null;
  swatch: string;
}

const COLOR_SWATCHES: ReadonlyArray<ColorSwatch> = [
  { label: "Default", hex: null, swatch: "#1E293B" },
  { label: "Red", hex: "#DC2626", swatch: "#DC2626" },
  { label: "Blue", hex: "#1D4ED8", swatch: "#1D4ED8" },
  { label: "Amber", hex: "#B45309", swatch: "#B45309" },
  { label: "Green", hex: "#047857", swatch: "#047857" },
];

interface RichRun {
  text: string;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  colorHex: string | null;
}

const TAG_REGEX = /<(\/?)(b|strong|i|em|u|span|br)\b([^>]*)>/gi;
const HEX_COLOR_REGEX = /color\s*:\s*(#[0-9a-fA-F]{6})\b/i;

function decodeEntities(val: string): string {
  return val
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, " ");
}

function escapeHtml(val: string): string {
  return val
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function parseRichNoteRuns(raw: string): RichRun[] {
  const runs: RichRun[] = [];
  if (raw.length === 0) return runs;

  const normalized = raw
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, "")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n");

  const stack: Array<{ bold: boolean; italic: boolean; underline: boolean; colorHex: string | null }> = [];
  let state = { bold: false, italic: false, underline: false, colorHex: null as string | null };

  const pushText = (text: string) => {
    if (text.length === 0) return;
    const prev = runs[runs.length - 1];
    if (
      prev !== undefined &&
      prev.bold === state.bold &&
      prev.italic === state.italic &&
      prev.underline === state.underline &&
      prev.colorHex === state.colorHex
    ) {
      prev.text += text;
      return;
    }
    runs.push({ text, ...state });
  };

  TAG_REGEX.lastIndex = 0;
  let lastIndex = 0;
  let match: RegExpExecArray | null = TAG_REGEX.exec(normalized);
  while (match !== null) {
    if (match.index > lastIndex) {
      pushText(decodeEntities(normalized.slice(lastIndex, match.index)));
    }

    const isClosing = match[1] === "/";
    const tag = (match[2] ?? "").toLowerCase();
    const attrs = match[3] ?? "";

    if (tag === "br") {
      pushText("\n");
    } else if (!isClosing) {
      stack.push({ ...state });
      if (tag === "b" || tag === "strong") state = { ...state, bold: true };
      else if (tag === "i" || tag === "em") state = { ...state, italic: true };
      else if (tag === "u") state = { ...state, underline: true };
      else if (tag === "span") {
        const colorMatch = HEX_COLOR_REGEX.exec(attrs);
        if (colorMatch !== null && typeof colorMatch[1] === "string") {
          state = { ...state, colorHex: colorMatch[1].toUpperCase() };
        }
      }
    } else {
      const prev = stack.pop();
      if (prev !== undefined) state = prev;
    }

    lastIndex = match.index + match[0].length;
    match = TAG_REGEX.exec(normalized);
  }

  if (lastIndex < normalized.length) {
    pushText(decodeEntities(normalized.slice(lastIndex)));
  }

  return runs;
}

export function stripRichNoteFormatting(raw: string): string {
  return parseRichNoteRuns(raw).map((r) => r.text).join("");
}

function normalizeCssColorToHex(rawColor: string | null | undefined): string | null {
  if (typeof rawColor !== "string" || rawColor.trim().length === 0) return null;
  const trimmed = rawColor.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) return trimmed.toUpperCase();
  const rgbMatch = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i.exec(trimmed);
  if (rgbMatch !== null) {
    const r = Number.parseInt(rgbMatch[1] ?? "0", 10);
    const g = Number.parseInt(rgbMatch[2] ?? "0", 10);
    const b = Number.parseInt(rgbMatch[3] ?? "0", 10);
    if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
      const toHex = (n: number) => Math.max(0, Math.min(255, n)).toString(16).padStart(2, "0");
      return `#${toHex(r)}${toHex(g)}${toHex(b)}`.toUpperCase();
    }
  }
  return null;
}

function serializeRunsToMarkup(runs: RichRun[]): string {
  return runs
    .map((run) => {
      let content = escapeHtml(run.text).replace(/\n/g, "<br>");
      if (run.underline) content = `<u>${content}</u>`;
      if (run.italic) content = `<i>${content}</i>`;
      if (run.bold) content = `<b>${content}</b>`;
      if (run.colorHex !== null) content = `<span style="color:${run.colorHex}">${content}</span>`;
      return content;
    })
    .join("");
}

function serializeDomToMarkup(root: HTMLElement): string {
  const runs: RichRun[] = [];
  const pushRun = (text: string, state: { bold: boolean; italic: boolean; underline: boolean; colorHex: string | null }) => {
    if (text.length === 0) return;
    const prev = runs[runs.length - 1];
    if (
      prev !== undefined &&
      prev.bold === state.bold &&
      prev.italic === state.italic &&
      prev.underline === state.underline &&
      prev.colorHex === state.colorHex
    ) {
      prev.text += text;
      return;
    }
    runs.push({ text, ...state });
  };

  const BLOCK_TAGS = new Set(["DIV", "P", "LI", "H1", "H2", "H3", "H4", "H5", "H6", "BLOCKQUOTE"]);

  const walk = (node: Node, inherited: { bold: boolean; italic: boolean; underline: boolean; colorHex: string | null }) => {
    if (node.nodeType === Node.TEXT_NODE) {
      pushRun(node.textContent ?? "", inherited);
      return;
    }
    if (!(node instanceof HTMLElement)) return;

    const tag = node.tagName.toUpperCase();
    if (tag === "BR") {
      pushRun("\n", inherited);
      return;
    }

    const next = { ...inherited };
    if (tag === "B" || tag === "STRONG") next.bold = true;
    if (tag === "I" || tag === "EM") next.italic = true;
    if (tag === "U") next.underline = true;

    const fontWeight = node.style.fontWeight;
    if (fontWeight === "bold" || fontWeight === "bolder" || Number(fontWeight) >= 600) {
      next.bold = true;
    }
    if (node.style.fontStyle === "italic") {
      next.italic = true;
    }
    if (node.style.textDecoration.includes("underline")) {
      next.underline = true;
    }

    const inlineColor = normalizeCssColorToHex(node.style.color || node.getAttribute("color"));
    if (inlineColor !== null) {
      const matched = COLOR_SWATCHES.find((s) => s.hex !== null && s.hex.toUpperCase() === inlineColor);
      if (matched !== undefined) {
        next.colorHex = matched.hex;
      }
    }

    const isBlock = BLOCK_TAGS.has(tag) && node !== root;
    if (isBlock && runs.length > 0 && !runs[runs.length - 1].text.endsWith("\n")) {
      pushRun("\n", inherited);
    }

    for (let i = 0; i < node.childNodes.length; i += 1) {
      const child = node.childNodes[i];
      if (child !== undefined) {
        walk(child, next);
      }
    }
  };

  walk(root, { bold: false, italic: false, underline: false, colorHex: null });
  return serializeRunsToMarkup(runs).replace(/(<br>)+$/g, "");
}

function renderEditorHtml(raw: string): string {
  return serializeRunsToMarkup(parseRichNoteRuns(raw));
}

export interface RichNoteEditorProps {
  value: string;
  onChange: (nextMarkup: string) => void;
  placeholder?: string;
  minHeight?: number;
  disabled?: boolean;
}

/**
 * Web rich-text note editor emitting strictly whitelisted inline markup
 * (`<b>`, `<i>`, `<u>`, `<span style="color:#RRGGBB">`, `<br>`) matching
 * `@edge/ui`'s `RichSoaNoteEditor` and backend `SoaRichTextParser`.
 */
export function RichNoteEditor({
  value,
  onChange,
  placeholder = "Enter notes...",
  minHeight = 120,
  disabled = false,
}: RichNoteEditorProps) {
  const editorRef = useRef<HTMLDivElement | null>(null);
  const lastEmittedRef = useRef<string>(value);

  useEffect(() => {
    const el = editorRef.current;
    if (el === null) return;
    if (value !== lastEmittedRef.current || el.innerHTML.length === 0) {
      el.innerHTML = renderEditorHtml(value);
      lastEmittedRef.current = value;
    }
  }, [value]);

  const emitChange = useCallback(() => {
    const el = editorRef.current;
    if (el === null) return;
    const serialized = serializeDomToMarkup(el);
    lastEmittedRef.current = serialized;
    onChange(serialized);
  }, [onChange]);

  const applyCommand = useCallback(
    (command: string, commandValue?: string) => {
      if (disabled || editorRef.current === null) return;
      editorRef.current.focus();
      document.execCommand("styleWithCSS", false, "false");
      document.execCommand(command, false, commandValue);
      emitChange();
    },
    [disabled, emitChange]
  );

  const applyColor = useCallback(
    (hex: string | null) => {
      if (disabled || editorRef.current === null) return;
      editorRef.current.focus();
      if (hex === null) {
        document.execCommand("removeFormat", false);
      } else {
        document.execCommand("styleWithCSS", false, "true");
        document.execCommand("foreColor", false, hex);
      }
      emitChange();
    },
    [disabled, emitChange]
  );

  const isEmpty = stripRichNoteFormatting(value).trim().length === 0;

  return (
    <div className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 overflow-hidden focus-within:ring-2 focus-within:ring-indigo-500/25 focus-within:border-indigo-500 transition-all">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-1 px-2.5 py-1.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/80">
        <button
          type="button"
          disabled={disabled}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => applyCommand("bold")}
          title="Bold"
          className="p-1.5 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800 disabled:opacity-40"
        >
          <Bold className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          disabled={disabled}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => applyCommand("italic")}
          title="Italic"
          className="p-1.5 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800 disabled:opacity-40"
        >
          <Italic className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          disabled={disabled}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => applyCommand("underline")}
          title="Underline"
          className="p-1.5 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800 disabled:opacity-40"
        >
          <Underline className="h-3.5 w-3.5" />
        </button>

        <span className="h-4 w-px bg-slate-300 dark:bg-slate-700 mx-1" />

        <div className="flex items-center gap-1">
          {COLOR_SWATCHES.map((opt) => (
            <button
              key={opt.label}
              type="button"
              disabled={disabled}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => applyColor(opt.hex)}
              title={`Text color: ${opt.label}`}
              className="h-5 w-5 rounded-full border border-slate-300 dark:border-slate-600 flex items-center justify-center hover:scale-110 transition-transform disabled:opacity-40"
            >
              <span
                className="h-3.5 w-3.5 rounded-full block"
                style={{ backgroundColor: opt.swatch }}
              />
            </button>
          ))}
        </div>

        <span className="h-4 w-px bg-slate-300 dark:bg-slate-700 mx-1" />

        <button
          type="button"
          disabled={disabled}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => applyCommand("removeFormat")}
          title="Clear formatting"
          className="p-1.5 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-800 disabled:opacity-40"
        >
          <Eraser className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Editable Surface */}
      <div className="relative">
        {isEmpty && (
          <div className="pointer-events-none absolute top-2.5 left-3 right-3 text-xs text-slate-400 dark:text-slate-500 select-none">
            {placeholder}
          </div>
        )}
        <div
          ref={editorRef}
          contentEditable={!disabled}
          suppressContentEditableWarning
          onInput={emitChange}
          onBlur={emitChange}
          style={{ minHeight }}
          className="w-full px-3 py-2.5 text-xs sm:text-sm text-slate-900 dark:text-slate-100 leading-relaxed focus:outline-none whitespace-pre-wrap break-words"
        />
      </div>
    </div>
  );
}

export function RichNotePreview({
  value,
  className = "text-xs text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-wrap break-words",
}: {
  value: string;
  className?: string;
}) {
  const runs = parseRichNoteRuns(value);
  return (
    <div className={className}>
      {runs.map((run, idx) => (
        <span
          key={idx}
          style={{
            fontWeight: run.bold ? 700 : undefined,
            fontStyle: run.italic ? "italic" : undefined,
            textDecoration: run.underline ? "underline" : undefined,
            color: run.colorHex ?? undefined,
          }}
        >
          {run.text}
        </span>
      ))}
    </div>
  );
}
