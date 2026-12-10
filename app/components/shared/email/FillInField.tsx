// app/components/shared/email/FillInField.tsx
// A text box where fill-in words (customer name, order number…) show as green chips, never as {{codes}}.
// The value is still saved as text with {{key}} markers, so the server fills them in per email.
// Chips are added with insert(key) (from the buttons under the editor) and removed with Backspace.

"use client";

import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef } from "react";

export type FillInFieldHandle = { insert: (key: string) => void; focus: () => void };

type Props = {
  value: string;
  onChange: (value: string) => void;
  labels: Record<string, string>;
  multiline?: boolean;
  maxLength?: number;
  placeholder?: string;
  onFocus?: () => void;
  ariaLabel: string;
};

const TOKEN = /\{\{\s*([\w.]+)\s*\}\}/g;

const CHIP_CLASS =
  "mx-0.5 inline-flex select-none items-center rounded-md bg-emerald-100 px-1.5 py-px align-baseline text-[0.85em] font-semibold text-emerald-800 ring-1 ring-emerald-300 dark:bg-emerald-950 dark:text-emerald-300 dark:ring-emerald-800";

function makeChip(key: string, labels: Record<string, string>): HTMLSpanElement {
  const chip = document.createElement("span");
  chip.contentEditable = "false";
  chip.dataset.fill = key;
  chip.className = CHIP_CLASS;
  chip.textContent = labels[key] ?? key.replace(/[_.]/g, " ");
  return chip;
}

/** Text with {{key}} markers, read back from what is on screen. */
function serialize(root: HTMLElement): string {
  let out = "";
  const walk = (node: Node, top: boolean) => {
    node.childNodes.forEach((child, i) => {
      if (child.nodeType === Node.TEXT_NODE) {
        out += (child.textContent ?? "").replace(/​/g, "");
      } else if (child instanceof HTMLElement) {
        if (child.dataset.fill) out += `{{${child.dataset.fill}}}`;
        else if (child.tagName === "BR") out += "\n";
        else {
          // Browsers wrap new lines in <div>/<p> when Enter is pressed.
          if ((child.tagName === "DIV" || child.tagName === "P") && (i > 0 || !top) && !out.endsWith("\n")) out += "\n";
          walk(child, false);
        }
      }
    });
  };
  walk(root, true);
  // A lone <br> at the end is only there so the browser shows the empty last line.
  return root.lastChild?.nodeName === "BR" ? out.replace(/\n$/, "") : out;
}

function render(root: HTMLElement, value: string, labels: Record<string, string>) {
  root.replaceChildren();
  let last = 0;
  for (const m of value.matchAll(TOKEN)) {
    if (m.index > last) root.append(document.createTextNode(value.slice(last, m.index)));
    root.append(makeChip(m[1], labels));
    last = m.index + m[0].length;
  }
  if (last < value.length) root.append(document.createTextNode(value.slice(last)));
}

const FillInField = forwardRef<FillInFieldHandle, Props>(function FillInField(
  { value, onChange, labels, multiline = false, maxLength, placeholder, onFocus, ariaLabel },
  ref,
) {
  const el = useRef<HTMLDivElement>(null);
  const savedRange = useRef<Range | null>(null);

  // Draw the value, unless the screen already shows it (keeps the cursor where it is while typing).
  const drawnLabels = useRef(labels);
  useLayoutEffect(() => {
    const root = el.current;
    if (!root) return;
    if (serialize(root) !== value || drawnLabels.current !== labels) render(root, value, labels);
    drawnLabels.current = labels;
  }, [value, labels]);

  const emit = useCallback(() => {
    const root = el.current;
    if (!root) return;
    let next = serialize(root);
    if (!multiline) next = next.replace(/\n/g, " ");
    if (maxLength && next.length > maxLength) {
      render(root, value, labels);
      return;
    }
    onChange(next);
  }, [onChange, multiline, maxLength, value, labels]);

  const remember = useCallback(() => {
    const sel = window.getSelection();
    if (sel && sel.rangeCount && el.current?.contains(sel.anchorNode)) savedRange.current = sel.getRangeAt(0).cloneRange();
  }, []);

  // Keep track of the cursor however it moves (typing, arrows, clicks), so a fill-in lands exactly there.
  // Only while this box has focus: once a dialog or another box takes over, the browser may move the
  // selection around, and the last place the user left the cursor must be kept.
  useEffect(() => {
    const track = () => {
      if (document.activeElement === el.current) remember();
    };
    document.addEventListener("selectionchange", track);
    return () => document.removeEventListener("selectionchange", track);
  }, [remember]);

  useImperativeHandle(ref, () => ({
    focus: () => el.current?.focus(),
    insert: (key: string) => {
      const root = el.current;
      if (!root) return;
      root.focus();
      const sel = window.getSelection();
      let range = savedRange.current;
      if (!range || !root.contains(range.startContainer)) {
        range = document.createRange();
        range.selectNodeContents(root);
        range.collapse(false);
      }
      range.deleteContents();
      const chip = makeChip(key, labels);
      // An invisible character after the chip gives the cursor somewhere to sit (removed when saved).
      const after = document.createTextNode("​");
      range.insertNode(after);
      range.insertNode(chip);
      range.setStart(after, 1);
      range.collapse(true);
      sel?.removeAllRanges();
      sel?.addRange(range);
      savedRange.current = range.cloneRange();
      emit();
    },
  }));

  return (
    <div
      ref={el}
      role="textbox"
      aria-label={ariaLabel}
      aria-multiline={multiline}
      contentEditable
      suppressContentEditableWarning
      data-placeholder={placeholder}
      onInput={emit}
      onFocus={() => onFocus?.()}
      onKeyUp={remember}
      onMouseUp={remember}
      onBlur={remember}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          if (multiline) document.execCommand("insertLineBreak");
        }
      }}
      onPaste={(e) => {
        e.preventDefault();
        const text = e.clipboardData.getData("text/plain");
        document.execCommand("insertText", false, multiline ? text : text.replace(/\s*\n\s*/g, " "));
      }}
      className={`w-full rounded-lg border border-slate-300 bg-white px-3 text-sm leading-7 text-slate-900 outline-none transition-colors focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600 empty:before:pointer-events-none empty:before:text-slate-400 empty:before:content-[attr(data-placeholder)] dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 ${
        multiline ? "min-h-[6.5rem]" : "min-h-10"
      } whitespace-pre-wrap break-words py-1.5`}
    />
  );
});

export default FillInField;
