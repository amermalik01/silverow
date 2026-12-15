// lib/reports/pdf-table.ts
// A report as a landscape A4 PDF table, built in the browser with pdf-lib (no fonts or
// browsers to install). Emerald title band, optional figure boxes, a table whose header
// repeats on every page, group / subtotal / total rows, and page numbers.
// Text uses Helvetica, so pass amounts without currency symbols (show the code in a column).

import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage, type RGB } from "pdf-lib";

export type PdfColumn = {
  header: string;
  /** Relative width; columns share the page width in proportion. */
  width: number;
  align?: "left" | "right" | "center";
};

export type PdfRowKind = "row" | "group" | "subtotal" | "total" | "grand";

export type PdfRow = {
  kind?: PdfRowKind;
  /** One cell per column. A "group" row uses only the first cell, spread across the table. */
  cells: string[];
  /** Cells drawn in red (e.g. negative amounts), by column index. */
  red?: number[];
};

export type PdfTableOptions = {
  title: string;
  subtitle?: string;
  /** Small boxes under the title, e.g. totals. */
  figures?: { label: string; value: string }[];
  columns: PdfColumn[];
  rows: PdfRow[];
  /** Line printed under the table. */
  note?: string;
};

const hex = (h: string): RGB => {
  const n = parseInt(h.slice(1), 16);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
};

const C = {
  ink: hex("#0f172a"),
  body: hex("#334155"),
  muted: hex("#64748b"),
  line: hex("#e2e8f0"),
  brand: hex("#065f46"),
  brandDark: hex("#064e3b"),
  mint: hex("#ecfdf5"),
  mintStrong: hex("#d1fae5"),
  mintLine: hex("#a7f3d0"),
  zebra: hex("#f8fafc"),
  red: hex("#be123c"),
  white: rgb(1, 1, 1),
};

const PAGE_W = 841.89;
const PAGE_H = 595.28;
const M = 28;
const CONTENT_W = PAGE_W - M * 2;
const FOOTER = 26;
const ROW_H = 15;
const HEAD_H = 18;
const SIZE = 7.5;

/** Helvetica only covers Western characters: swap anything else for "?" instead of failing. */
function safeText(font: PDFFont, text: string): string {
  const s = String(text ?? "");
  try {
    font.widthOfTextAtSize(s, SIZE);
    return s;
  } catch {
    return [...s]
      .map((ch) => {
        try {
          font.widthOfTextAtSize(ch, SIZE);
          return ch;
        } catch {
          return "?";
        }
      })
      .join("");
  }
}

/** Shorten text with "..." until it fits the width. */
function fit(font: PDFFont, text: string, size: number, width: number): string {
  let s = safeText(font, text);
  if (font.widthOfTextAtSize(s, size) <= width) return s;
  while (s.length > 1 && font.widthOfTextAtSize(`${s}...`, size) > width) s = s.slice(0, -1);
  return `${s}...`;
}

export async function buildTablePdf(opts: PdfTableOptions): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(opts.title);
  pdf.setCreator("Silverow");
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);

  const totalW = opts.columns.reduce((s, c) => s + c.width, 0) || 1;
  const widths = opts.columns.map((c) => (c.width / totalW) * CONTENT_W);
  const xs: number[] = [];
  widths.reduce((x, w) => (xs.push(x), x + w), M);
  const PAD = 4;

  const pages: PDFPage[] = [];
  let page!: PDFPage;
  let y = 0;

  const drawCell = (text: string, col: number, yBase: number, font: PDFFont, color: RGB, size = SIZE) => {
    const w = widths[col] - PAD * 2;
    const t = fit(font, text, size, w);
    const tw = font.widthOfTextAtSize(t, size);
    const align = opts.columns[col].align ?? "left";
    const x = align === "right" ? xs[col] + widths[col] - PAD - tw : align === "center" ? xs[col] + (widths[col] - tw) / 2 : xs[col] + PAD;
    page.drawText(t, { x, y: yBase, size, font, color });
  };

  const drawHeaderRow = () => {
    page.drawRectangle({ x: M, y: y - HEAD_H, width: CONTENT_W, height: HEAD_H, color: C.brand });
    opts.columns.forEach((c, i) => drawCell(c.header, i, y - HEAD_H + 6, bold, C.white));
    y -= HEAD_H;
  };

  const newPage = (first: boolean) => {
    page = pdf.addPage([PAGE_W, PAGE_H]);
    pages.push(page);
    y = PAGE_H - M;
    if (first) {
      const bandH = opts.subtitle ? 46 : 34;
      page.drawRectangle({ x: M, y: y - bandH, width: CONTENT_W, height: bandH, color: C.brandDark });
      page.drawText(fit(bold, opts.title, 15, CONTENT_W - 24), { x: M + 12, y: y - 22, size: 15, font: bold, color: C.white });
      if (opts.subtitle) {
        page.drawText(fit(regular, opts.subtitle, 8.5, CONTENT_W - 24), {
          x: M + 12,
          y: y - 37,
          size: 8.5,
          font: regular,
          color: C.mintLine,
        });
      }
      y -= bandH + 10;

      const figs = opts.figures ?? [];
      if (figs.length) {
        const gap = 8;
        const bw = (CONTENT_W - gap * (figs.length - 1)) / figs.length;
        figs.forEach((f, i) => {
          const x = M + i * (bw + gap);
          page.drawRectangle({ x, y: y - 36, width: bw, height: 36, color: C.mint, borderColor: C.mintLine, borderWidth: 0.6 });
          page.drawText(fit(regular, f.label, 7.5, bw - 16), { x: x + 8, y: y - 13, size: 7.5, font: regular, color: C.muted });
          page.drawText(fit(bold, f.value, 11.5, bw - 16), { x: x + 8, y: y - 29, size: 11.5, font: bold, color: C.ink });
        });
        y -= 36 + 12;
      }
    } else {
      page.drawText(fit(bold, opts.title, 9, CONTENT_W), { x: M, y: y - 9, size: 9, font: bold, color: C.brandDark });
      y -= 16;
    }
    drawHeaderRow();
  };

  newPage(true);

  let zebra = false;
  opts.rows.forEach((row, idx) => {
    const kind = row.kind ?? "row";
    // Keep a group heading with at least its first line
    const need = kind === "group" ? ROW_H * 2 : ROW_H;
    if (y - need < M + FOOTER) newPage(false);

    const top = y;
    const textY = top - ROW_H + 4.6;
    if (kind === "group") {
      zebra = false;
      page.drawRectangle({ x: M, y: top - ROW_H, width: CONTENT_W, height: ROW_H, color: C.mint });
      page.drawText(fit(bold, row.cells[0] ?? "", 8, CONTENT_W - PAD * 2), { x: M + PAD, y: textY, size: 8, font: bold, color: C.brandDark });
    } else {
      if (kind === "row") {
        if (zebra) page.drawRectangle({ x: M, y: top - ROW_H, width: CONTENT_W, height: ROW_H, color: C.zebra });
        zebra = !zebra;
      } else if (kind === "total") {
        page.drawRectangle({ x: M, y: top - ROW_H, width: CONTENT_W, height: ROW_H, color: C.mint });
      } else if (kind === "grand") {
        page.drawRectangle({ x: M, y: top - ROW_H - 2, width: CONTENT_W, height: ROW_H + 2, color: C.mintStrong });
      }
      if (kind !== "row") {
        page.drawLine({ start: { x: M, y: top }, end: { x: M + CONTENT_W, y: top }, thickness: kind === "grand" ? 1 : 0.6, color: C.mintLine });
      }
      const font = kind === "row" ? regular : bold;
      row.cells.forEach((cell, i) => {
        if (i >= opts.columns.length) return;
        drawCell(cell, i, kind === "grand" ? textY - 1 : textY, font, row.red?.includes(i) ? C.red : kind === "row" ? C.body : C.ink);
      });
    }
    y = top - ROW_H - (kind === "grand" ? 2 : 0);
    if (kind === "row" && opts.rows[idx + 1]?.kind === "row") {
      page.drawLine({ start: { x: M, y }, end: { x: M + CONTENT_W, y }, thickness: 0.3, color: C.line });
    }
  });

  if (opts.note) {
    if (y - 20 < M + FOOTER) newPage(false);
    page.drawText(fit(regular, opts.note, 7, CONTENT_W), { x: M, y: y - 14, size: 7, font: regular, color: C.muted });
  }

  const stamp = new Date().toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });
  pages.forEach((p, i) => {
    p.drawLine({ start: { x: M, y: M + 12 }, end: { x: PAGE_W - M, y: M + 12 }, thickness: 0.5, color: C.line });
    p.drawText(`Printed ${stamp}`, { x: M, y: M, size: 7, font: regular, color: C.muted });
    const label = `Page ${i + 1} of ${pages.length}`;
    p.drawText(label, { x: PAGE_W - M - regular.widthOfTextAtSize(label, 7), y: M, size: 7, font: regular, color: C.muted });
  });

  return pdf.save();
}

/** Build the PDF and download it in the browser. */
export async function downloadTablePdf(opts: PdfTableOptions, fileName: string): Promise<void> {
  const bytes = await buildTablePdf(opts);
  const blob = new Blob([bytes as BlobPart], { type: "application/pdf" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName.endsWith(".pdf") ? fileName : `${fileName}.pdf`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
