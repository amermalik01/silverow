// app/components/shared/NotesRichEditor.tsx

"use client";

import { useEffect, useRef, useState } from "react";
import {
  EditorContent,
  Mark,
  mergeAttributes,
  useEditor,
  type Editor,
} from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Link from "@tiptap/extension-link";
import CharacterCount from "@tiptap/extension-character-count";
import { Icon } from "@iconify/react";

type Props = {
  value: string;
  onChange: (html: string, text: string) => void;
  disabled?: boolean;
  maxLength?: number;
  /** Optional placeholder-ish min height override (Tailwind class). */
  minHeightClassName?: string;
};

/* ------------------------------------------------------------------ */
/*  Custom marks (the official colour / highlight extensions are not   */
/*  installed, so these are small self-contained equivalents).         */
/*  Output: <span style="color:…"> and <mark style="background-color:…">*/
/* ------------------------------------------------------------------ */

const TextColor = Mark.create({
  name: "textColor",

  addAttributes() {
    return {
      color: {
        default: null,
        parseHTML: (element: HTMLElement) => element.style.color || null,
        renderHTML: (attributes: { color?: string | null }) =>
          attributes.color ? { style: `color: ${attributes.color}` } : {},
      },
    };
  },

  parseHTML() {
    return [
      {
        tag: "span",
        getAttrs: (node: HTMLElement | string) =>
          typeof node !== "string" && node.style.color ? {} : false,
      },
    ];
  },

  renderHTML({ HTMLAttributes }) {
    return ["span", mergeAttributes(HTMLAttributes), 0];
  },
});

const TextHighlight = Mark.create({
  name: "textHighlight",

  addAttributes() {
    return {
      color: {
        default: null,
        parseHTML: (element: HTMLElement) =>
          element.style.backgroundColor || null,
        renderHTML: (attributes: { color?: string | null }) =>
          attributes.color
            ? { style: `background-color: ${attributes.color}` }
            : {},
      },
    };
  },

  parseHTML() {
    return [{ tag: "mark" }];
  },

  renderHTML({ HTMLAttributes }) {
    return ["mark", mergeAttributes(HTMLAttributes), 0];
  },
});

const TEXT_COLORS: { label: string; value: string }[] = [
  { label: "Slate", value: "#334155" },
  { label: "Red", value: "#dc2626" },
  { label: "Orange", value: "#ea580c" },
  { label: "Amber", value: "#d97706" },
  { label: "Green", value: "#16a34a" },
  { label: "Emerald", value: "#047857" },
  { label: "Teal", value: "#0d9488" },
  { label: "Blue", value: "#2563eb" },
  { label: "Violet", value: "#7c3aed" },
  { label: "Pink", value: "#db2777" },
];

const HIGHLIGHT_COLORS: { label: string; value: string }[] = [
  { label: "Yellow", value: "#fef08a" },
  { label: "Lime", value: "#d9f99d" },
  { label: "Green", value: "#bbf7d0" },
  { label: "Cyan", value: "#a5f3fc" },
  { label: "Blue", value: "#bfdbfe" },
  { label: "Purple", value: "#e9d5ff" },
  { label: "Pink", value: "#fbcfe8" },
  { label: "Orange", value: "#fed7aa" },
  { label: "Red", value: "#fecaca" },
  { label: "Gray", value: "#e2e8f0" },
];

/* ------------------------------------------------------------------ */
/*  Colour popover                                                     */
/* ------------------------------------------------------------------ */

function ColorPopover({
  editor,
  markName,
  label,
  icon,
  colors,
  removeLabel,
  disabled,
}: {
  editor: Editor;
  markName: "textColor" | "textHighlight";
  label: string;
  icon: string;
  colors: { label: string; value: string }[];
  removeLabel: string;
  disabled: boolean;
}) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;

    const handler = (event: MouseEvent) => {
      if (
        wrapRef.current &&
        !wrapRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    };

    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [open]);

  const current = editor.isActive(markName)
    ? ((editor.getAttributes(markName).color as string | null) ?? null)
    : null;

  const apply = (color: string | null) => {
    const chain = editor.chain().focus();

    if (color) {
      chain.setMark(markName, { color }).run();
    } else {
      chain.unsetMark(markName).run();
    }

    setOpen(false);
  };

  const isHighlight = markName === "textHighlight";

  return (
    <div ref={wrapRef} className="relative">
      <button
        type="button"
        title={label}
        aria-label={label}
        aria-haspopup="true"
        aria-expanded={open}
        disabled={disabled}
        // Keep the text selection while opening the palette.
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => setOpen((value) => !value)}
        className={`flex items-center gap-0.5 rounded-md p-1.5 transition-colors disabled:opacity-40 ${
          open || current
            ? "bg-[#d5e2d2] text-[#36543b]"
            : "text-slate-600 hover:bg-[#dfe9dc] dark:text-slate-300 dark:hover:bg-slate-700"
        }`}
      >
        <span className="flex flex-col items-center">
          <Icon icon={icon} className="h-4 w-4" />
          <span
            className="mt-0.5 h-[3px] w-4 rounded-full border border-black/10"
            style={{
              backgroundColor:
                current ?? (isHighlight ? "transparent" : "#0f172a"),
            }}
          />
        </span>
        <Icon icon="lucide:chevron-down" className="h-3 w-3 opacity-60" />
      </button>

      {open && (
        <div className="absolute left-0 top-full z-30 mt-1.5 w-[184px] rounded-xl border border-slate-200 bg-white p-2.5 shadow-lg dark:border-slate-700 dark:bg-slate-900">
          <p className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            {label}
          </p>

          <div className="grid grid-cols-5 gap-1.5">
            {colors.map((color) => {
              const selected =
                current?.toLowerCase() === color.value.toLowerCase();

              return (
                <button
                  key={color.value}
                  type="button"
                  title={color.label}
                  aria-label={`${label}: ${color.label}`}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => apply(color.value)}
                  className={`flex h-7 w-7 items-center justify-center rounded-md border transition-transform hover:scale-110 ${
                    selected
                      ? "border-emerald-600 ring-2 ring-emerald-500/40"
                      : "border-black/10 dark:border-white/10"
                  }`}
                  style={{ backgroundColor: color.value }}
                >
                  {isHighlight ? (
                    <span className="text-[11px] font-bold text-slate-800">
                      A
                    </span>
                  ) : selected ? (
                    <Icon icon="lucide:check" className="h-3.5 w-3.5 text-white" />
                  ) : null}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => apply(null)}
            className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-md border border-slate-200 py-1.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <Icon icon="lucide:eraser" className="h-3.5 w-3.5" />
            {removeLabel}
          </button>
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Editor                                                             */
/* ------------------------------------------------------------------ */

export default function NotesRichEditor({
  value,
  onChange,
  disabled = false,
  maxLength = 500,
  minHeightClassName = "min-h-[140px]",
}: Props) {
  const editor = useEditor({
    extensions: [
      StarterKit,
      Link.configure({
        openOnClick: false,
        autolink: true,
        HTMLAttributes: {
          target: "_blank",
          rel: "noopener noreferrer",
        },
      }),
      CharacterCount.configure({
        limit: maxLength,
      }),
      TextColor,
      TextHighlight,
    ],
    content: value || "",
    immediatelyRender: false,
    editable: !disabled,
    onUpdate: ({ editor }) => {
      onChange(editor.getHTML(), editor.getText());
    },
    editorProps: {
      attributes: {
        class:
          `${minHeightClassName} px-3 py-3 text-sm outline-none ` +
          "prose prose-sm max-w-none dark:prose-invert " +
          "prose-p:my-1 prose-ul:my-1 prose-ol:my-1 " +
          "[&_mark]:rounded-sm [&_mark]:px-0.5 [&_mark]:text-slate-900",
      },
    },
  });

  useEffect(() => {
    if (!editor) return;

    editor.setEditable(!disabled);
  }, [editor, disabled]);

  useEffect(() => {
    if (!editor) return;

    const current = editor.getHTML();

    if (value !== current) {
      editor.commands.setContent(value || "");
    }
  }, [editor, value]);

  if (!editor) {
    return (
      <div className="min-h-[180px] animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800" />
    );
  }

  const toolbar = [
    {
      label: "Bold",
      icon: "lucide:bold",
      action: () => editor.chain().focus().toggleBold().run(),
      active: editor.isActive("bold"),
    },
    {
      label: "Italic",
      icon: "lucide:italic",
      action: () => editor.chain().focus().toggleItalic().run(),
      active: editor.isActive("italic"),
    },
    {
      label: "Bullet list",
      icon: "lucide:list",
      action: () => editor.chain().focus().toggleBulletList().run(),
      active: editor.isActive("bulletList"),
    },
    {
      label: "Numbered list",
      icon: "lucide:list-ordered",
      action: () => editor.chain().focus().toggleOrderedList().run(),
      active: editor.isActive("orderedList"),
    },
  ];

  const history = [
    {
      label: "Undo",
      icon: "lucide:undo-2",
      action: () => editor.chain().focus().undo().run(),
      enabled: editor.can().undo(),
    },
    {
      label: "Redo",
      icon: "lucide:redo-2",
      action: () => editor.chain().focus().redo().run(),
      enabled: editor.can().redo(),
    },
  ];

  const buttonClass = (active: boolean) =>
    `rounded-md p-2 transition-colors disabled:opacity-40 ${
      active
        ? "bg-[#d5e2d2] text-[#36543b]"
        : "text-slate-600 hover:bg-[#dfe9dc] dark:text-slate-300 dark:hover:bg-slate-700"
    }`;

  const divider = (
    <span className="mx-0.5 h-5 w-px bg-[#d5e2d2] dark:bg-slate-700" />
  );

  return (
    <div className="rounded-xl border border-[#d5e2d2] bg-white focus-within:ring-2 focus-within:ring-[#d5e2d2] dark:border-slate-700 dark:bg-slate-950">
      <div className="flex flex-wrap items-center gap-1 rounded-t-xl border-b border-[#d5e2d2] bg-[#eef3ec] p-1.5 dark:border-slate-700 dark:bg-slate-800">
        {toolbar.slice(0, 2).map((item) => (
          <button
            key={item.label}
            type="button"
            title={item.label}
            aria-label={item.label}
            disabled={disabled}
            onClick={item.action}
            className={buttonClass(item.active)}
          >
            <Icon icon={item.icon} className="h-4 w-4" />
          </button>
        ))}

        {divider}

        <ColorPopover
          editor={editor}
          markName="textColor"
          label="Text color"
          icon="lucide:baseline"
          colors={TEXT_COLORS}
          removeLabel="Default color"
          disabled={disabled}
        />

        <ColorPopover
          editor={editor}
          markName="textHighlight"
          label="Highlight color"
          icon="lucide:highlighter"
          colors={HIGHLIGHT_COLORS}
          removeLabel="No highlight"
          disabled={disabled}
        />

        {divider}

        {toolbar.slice(2).map((item) => (
          <button
            key={item.label}
            type="button"
            title={item.label}
            aria-label={item.label}
            disabled={disabled}
            onClick={item.action}
            className={buttonClass(item.active)}
          >
            <Icon icon={item.icon} className="h-4 w-4" />
          </button>
        ))}

        {divider}

        {history.map((item) => (
          <button
            key={item.label}
            type="button"
            title={item.label}
            aria-label={item.label}
            disabled={disabled || !item.enabled}
            onClick={item.action}
            className={buttonClass(false)}
          >
            <Icon icon={item.icon} className="h-4 w-4" />
          </button>
        ))}
      </div>

      <EditorContent editor={editor} />

      <div className="flex justify-end rounded-b-xl border-t border-slate-100 px-3 py-2 dark:border-slate-800">
        <span
          className={`text-xs ${
            editor.storage.characterCount.characters() >= maxLength
              ? "text-red-500"
              : "text-slate-400"
          }`}
        >
          {editor.storage.characterCount.characters()}/{maxLength} characters
        </span>
      </div>
    </div>
  );
}
