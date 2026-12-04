// app/components/shared/noteHtml.ts
//
// Client-side helpers for showing rich-text notes. Notes are sanitised on
// the server before saving (lib/services/notes/note-html.ts); this is a
// second, browser-side pass with DOMPurify, plus support for older notes
// that were saved as plain text.

import DOMPurify from "dompurify";

const ALLOWED_TAGS = [
  "p",
  "br",
  "strong",
  "b",
  "em",
  "i",
  "u",
  "s",
  "ul",
  "ol",
  "li",
  "a",
  "blockquote",
  "code",
  "span",
  "mark",
];

const HTML_TAG_PATTERN =
  /<\/?(p|br|strong|b|em|i|u|s|ul|ol|li|a|blockquote|code|span|mark)\b[^>]*>/i;

export function looksLikeNoteHtml(value: string): boolean {
  return HTML_TAG_PATTERN.test(value || "");
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Legacy plain-text note -> editor paragraphs. */
export function plainTextToNoteHtml(text: string): string {
  return (text || "")
    .split(/\r?\n/)
    .map((line) => `<p>${escapeHtml(line)}</p>`)
    .join("");
}

/** HTML that is safe to put in dangerouslySetInnerHTML. */
export function toSafeNoteHtml(value: string): string {
  if (!value) return "";

  if (!looksLikeNoteHtml(value)) {
    return plainTextToNoteHtml(value);
  }

  if (typeof window === "undefined") {
    // Notes load client-side; on the server fall back to escaped text.
    return plainTextToNoteHtml(value.replace(/<[^>]*>/g, " "));
  }

  return DOMPurify.sanitize(value, {
    ALLOWED_TAGS,
    ALLOWED_ATTR: ["href", "target", "rel", "style"],
  });
}

/** Plain text of a note (for search and previews). */
export function noteToPlainText(value: string): string {
  return (value || "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, " ")
    .trim();
}

/** Tailwind classes for rendered note bodies (lists, links, highlights). */
export const NOTE_BODY_CLASS =
  "prose prose-sm max-w-none break-words text-slate-700 dark:prose-invert dark:text-slate-300 " +
  "prose-p:my-1 prose-ul:my-1 prose-ol:my-1 prose-a:text-emerald-700 dark:prose-a:text-emerald-400 " +
  "[&_mark]:rounded-sm [&_mark]:px-0.5 [&_mark]:text-slate-900";
