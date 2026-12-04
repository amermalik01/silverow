// lib/services/notes/note-html.ts
//
// One sanitiser for rich-text note HTML (party/item/... notes and prospect
// notes). Used by the API before saving and by the UI before rendering, so
// the tags the editor can produce - including text colour (<span style=color>)
// and highlight (<mark style=background-color>) - survive, and nothing else.

import sanitizeHtml from "sanitize-html";

/** Hex (#abc / #aabbcc) or rgb()/rgba() colour values only. */
const COLOR_VALUE = [
  /^#(0x)?[0-9a-f]{3,8}$/i,
  /^rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*(,\s*(0|1|0?\.\d+)\s*)?\)$/i,
];

const NOTE_HTML_OPTIONS: sanitizeHtml.IOptions = {
  allowedTags: [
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
  ],
  allowedAttributes: {
    a: ["href", "target", "rel"],
    span: ["style"],
    mark: ["style"],
  },
  allowedStyles: {
    span: { color: COLOR_VALUE },
    mark: { "background-color": COLOR_VALUE },
  },
  allowedSchemes: ["http", "https", "mailto"],
};

export function sanitizeNoteHtml(html: string): string {
  return sanitizeHtml(html || "", NOTE_HTML_OPTIONS);
}

export function noteHtmlToText(html: string): string {
  return sanitizeHtml(html || "", { allowedTags: [], allowedAttributes: {} })
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** True when the stored value is editor HTML rather than legacy plain text. */
export function looksLikeHtml(value: string): boolean {
  return /<\/?(p|br|strong|b|em|i|u|s|ul|ol|li|a|blockquote|code|span|mark)\b[^>]*>/i.test(
    value || "",
  );
}

/** Turns legacy plain-text notes into editor paragraphs. */
export function plainTextToNoteHtml(text: string): string {
  const escape = (s: string) =>
    s
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");

  return (text || "")
    .split(/\r?\n/)
    .map((line) => `<p>${escape(line)}</p>`)
    .join("");
}

/** Safe HTML for any stored note value (HTML or legacy plain text). */
export function toSafeNoteHtml(value: string): string {
  return looksLikeHtml(value)
    ? sanitizeNoteHtml(value)
    : plainTextToNoteHtml(value);
}
