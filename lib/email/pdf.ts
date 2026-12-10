// lib/email/pdf.ts
// A quote, order or invoice as a branded A4 PDF, attached to the email instead of being shown inside it.
// Same look as the panel and the emails: emerald header, summary, details, addresses, item table, totals.
// Uses pdf-lib's built-in Helvetica, so it runs anywhere (no fonts or browsers to install).

import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFImage, type PDFPage, type RGB } from "pdf-lib";

import type { EmailDocument } from "@/types/email";

import { formatMoney, formatQty, type CompanyBrand } from "./render";

const hex = (h: string): RGB => {
  const n = parseInt(h.slice(1), 16);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
};

const C = {
  ink: hex("#0f172a"),
  body: hex("#334155"),
  muted: hex("#64748b"),
  faint: hex("#94a3b8"),
  line: hex("#e2e8f0"),
  soft: hex("#f8fafc"),
  brand: hex("#065f46"),
  brandDark: hex("#064e3b"),
  brandMid: hex("#047857"),
  brandBright: hex("#10b981"),
  mint: hex("#ecfdf5"),
  mintLine: hex("#a7f3d0"),
  white: rgb(1, 1, 1),
};

const PAGE_W = 595.28;
const PAGE_H = 841.89;
const M = 40;
const CONTENT_W = PAGE_W - M * 2;
const FOOTER_H = 58;

/** The file name the PDF is attached as, e.g. "Sales order SO0044.pdf". */
export function documentPdfName(badge: string, doc: EmailDocument): string {
  const label = badge.charAt(0).toUpperCase() + badge.slice(1).toLowerCase();
  return `${label} ${doc.document_no}.pdf`.replace(/[\\/:*?"<>|]+/g, "-");
}

async function fetchLogo(pdf: PDFDocument, url: string | null): Promise<PDFImage | null> {
  if (!url || !/^https:\/\//i.test(url)) return null;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(4000) });
    if (!res.ok) return null;
    const type = res.headers.get("content-type") ?? "";
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.length > 3 * 1024 * 1024) return null;
    if (type.includes("png") || /\.png($|\?)/i.test(url)) return await pdf.embedPng(bytes);
    if (type.includes("jpeg") || type.includes("jpg") || /\.jpe?g($|\?)/i.test(url)) return await pdf.embedJpg(bytes);
    return null;
  } catch {
    return null;
  }
}

export async function renderDocumentPdf(input: { company: CompanyBrand; badge: string; doc: EmailDocument }): Promise<Uint8Array> {
  const { company, badge, doc } = input;
  const pdf = await PDFDocument.create();
  pdf.setTitle(`${badge} ${doc.document_no}`);
  pdf.setAuthor(company.name);
  pdf.setCreator("Silvin ERP");
  pdf.setProducer("Silvin ERP");

  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const logo = await fetchLogo(pdf, company.logo_url);

  // Helvetica only knows Western characters: anything else becomes "?" instead of breaking the PDF.
  const okChar = new Map<string, boolean>();
  const safe = (text: string): string =>
    Array.from(text.replace(/−/g, "-").replace(/[\r\t]/g, " "))
      .map((ch) => {
        if (!okChar.has(ch)) {
          try {
            regular.encodeText(ch);
            okChar.set(ch, true);
          } catch {
            okChar.set(ch, false);
          }
        }
        return okChar.get(ch) ? ch : "?";
      })
      .join("");

  const width = (text: string, font: PDFFont, size: number) => font.widthOfTextAtSize(safe(text), size);

  /** Splits text into lines that fit the width (long words are cut). */
  const wrap = (text: string, font: PDFFont, size: number, max: number): string[] => {
    const out: string[] = [];
    for (const para of safe(text).split("\n")) {
      let line = "";
      for (const word of para.split(/\s+/).filter(Boolean)) {
        const next = line ? `${line} ${word}` : word;
        if (font.widthOfTextAtSize(next, size) <= max) {
          line = next;
          continue;
        }
        if (line) out.push(line);
        let rest = word;
        while (font.widthOfTextAtSize(rest, size) > max && rest.length > 1) {
          let cut = rest.length - 1;
          while (cut > 1 && font.widthOfTextAtSize(rest.slice(0, cut), size) > max) cut--;
          out.push(rest.slice(0, cut));
          rest = rest.slice(cut);
        }
        line = rest;
      }
      out.push(line);
    }
    return out;
  };

  let page: PDFPage = pdf.addPage([PAGE_W, PAGE_H]);
  let y = PAGE_H;

  const text = (p: PDFPage, value: string, x: number, top: number, size: number, font: PDFFont, color: RGB) =>
    p.drawText(safe(value), { x, y: top - size, size, font, color });
  const textRight = (p: PDFPage, value: string, right: number, top: number, size: number, font: PDFFont, color: RGB) =>
    text(p, value, right - width(value, font, size), top, size, font, color);
  const box = (p: PDFPage, x: number, top: number, w: number, h: number, fill: RGB, border?: RGB) =>
    p.drawRectangle({ x, y: top - h, width: w, height: h, color: fill, borderColor: border, borderWidth: border ? 0.75 : 0 });

  /* ---------- header band */
  const bandH = 92;
  box(page, 0, PAGE_H, PAGE_W, bandH, C.brand);
  page.drawRectangle({ x: PAGE_W * 0.55, y: PAGE_H - bandH, width: PAGE_W * 0.45, height: bandH, color: C.brandMid, opacity: 0.35 });
  box(page, 0, PAGE_H - bandH, PAGE_W, 4, C.brandBright);

  const bandMid = PAGE_H - bandH / 2;
  if (logo) {
    const h = 40;
    const w = Math.min(180, (logo.width / logo.height) * h);
    const hh = (logo.height / logo.width) * w;
    box(page, M - 6, bandMid + hh / 2 + 6, w + 12, hh + 12, C.white);
    page.drawImage(logo, { x: M, y: bandMid - hh / 2, width: w, height: hh });
  } else {
    const initials =
      company.name
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((w) => w[0]?.toUpperCase() ?? "")
        .join("") || "-";
    box(page, M, bandMid + 18, 36, 36, C.white);
    const iw = width(initials, bold, 14);
    text(page, initials, M + 18 - iw / 2, bandMid + 7, 14, bold, C.brand);
    text(page, company.name, M + 48, bandMid + 8, 16, bold, C.white);
  }
  textRight(page, badge.toUpperCase(), PAGE_W - M, bandMid + 20, 9, bold, C.mintLine);
  textRight(page, doc.document_no, PAGE_W - M, bandMid + 6, 20, bold, C.white);

  y = PAGE_H - bandH - 4 - 26;

  /* ---------- footer (drawn on every page at the end) */
  const footerLines = [
    [company.legal_name && company.legal_name !== company.name ? company.legal_name : company.name, ...company.address]
      .filter(Boolean)
      .join("  ·  "),
    [company.phone, company.email, company.website].filter(Boolean).join("  ·  "),
    [company.company_reg_no ? `Company no. ${company.company_reg_no}` : null, company.vat_reg_no ? `VAT no. ${company.vat_reg_no}` : null]
      .filter(Boolean)
      .join("  ·  "),
  ].filter(Boolean);

  const newPage = () => {
    page = pdf.addPage([PAGE_W, PAGE_H]);
    box(page, 0, PAGE_H, PAGE_W, 6, C.brand);
    text(page, `${badge} ${doc.document_no} (continued)`, M, PAGE_H - 26, 9, bold, C.muted);
    y = PAGE_H - 50;
  };
  const ensure = (h: number) => {
    if (y - h < M + FOOTER_H) newPage();
  };

  /* ---------- summary */
  const sumH = 70;
  box(page, M, y, CONTENT_W, sumH, C.mint, C.mintLine);
  text(page, badge.toUpperCase(), M + 18, y - 16, 8, bold, C.brandMid);
  text(page, doc.document_no, M + 18, y - 28, 16, bold, C.ink);
  text(page, wrap(doc.party_name, regular, 10, CONTENT_W / 2)[0] ?? "", M + 18, y - 49, 10, regular, C.muted);
  textRight(page, "TOTAL", PAGE_W - M - 18, y - 16, 8, bold, C.brandMid);
  textRight(page, formatMoney(doc.total, doc.currency), PAGE_W - M - 18, y - 28, 22, bold, C.brand);
  y -= sumH + 16;

  /* ---------- facts: up to four per row */
  const facts = doc.facts.filter((f) => f.value.trim());
  if (facts.length) {
    const perRow = Math.min(4, facts.length);
    const gap = 8;
    const cellW = (CONTENT_W - gap * (perRow - 1)) / perRow;
    for (let i = 0; i < facts.length; i += perRow) {
      ensure(48);
      facts.slice(i, i + perRow).forEach((f, j) => {
        const x = M + j * (cellW + gap);
        box(page, x, y, cellW, 42, C.soft, C.line);
        text(page, f.label.toUpperCase(), x + 10, y - 9, 7, bold, C.muted);
        text(page, wrap(f.value, bold, 10, cellW - 20)[0] ?? "", x + 10, y - 22, 10, bold, C.ink);
      });
      y -= 42 + gap;
    }
    y -= 8;
  }

  /* ---------- addresses */
  const addresses = doc.addresses.filter((a) => a.name || a.lines.length).slice(0, 2);
  if (addresses.length) {
    const colW = CONTENT_W / 2 - 8;
    const blocks = addresses.map((a) => [
      ...(a.name ? wrap(a.name, bold, 10, colW).map((l) => ({ l, b: true })) : []),
      ...a.lines.flatMap((line) => wrap(line, regular, 10, colW)).map((l) => ({ l, b: false })),
    ]);
    const h = 16 + Math.max(...blocks.map((b) => b.length)) * 14;
    ensure(h);
    addresses.forEach((a, i) => {
      const x = M + i * (CONTENT_W / 2 + 8);
      text(page, a.label.toUpperCase(), x, y, 8, bold, C.brandMid);
      blocks[i].forEach((row, k) => text(page, row.l, x, y - 16 - k * 14, 10, row.b ? bold : regular, row.b ? C.ink : C.body));
    });
    y -= h + 14;
  }

  /* ---------- item table */
  if (doc.lines.length) {
    const hasDiscount = doc.lines.some((l) => l.discount > 0);
    const cols = [
      { key: "qty", label: "QTY", w: 52 },
      { key: "price", label: "PRICE", w: 72 },
      ...(hasDiscount ? [{ key: "discount", label: "DISCOUNT", w: 66 }] : []),
      { key: "vat", label: "VAT", w: 40 },
      { key: "amount", label: "AMOUNT", w: 78 },
    ];
    const itemW = CONTENT_W - cols.reduce((s, c) => s + c.w, 0);
    const pad = 10;

    const header = () => {
      box(page, M, y, CONTENT_W, 24, C.soft, C.line);
      text(page, "ITEM", M + pad, y - 8, 7.5, bold, C.muted);
      let right = M + itemW;
      for (const c of cols) {
        right += c.w;
        textRight(page, c.label, right - pad, y - 8, 7.5, bold, C.muted);
      }
      y -= 24;
    };

    ensure(24 + 30);
    header();

    for (const l of doc.lines) {
      const nameLines = wrap(l.name, bold, 9.5, itemW - pad * 2);
      const codeLines = l.code ? wrap(l.code, regular, 8, itemW - pad * 2) : [];
      const descLines = l.description && l.description !== l.name ? wrap(l.description, regular, 8, itemW - pad * 2) : [];
      const h = 12 + nameLines.length * 12 + codeLines.length * 10 + descLines.length * 10 + 8;

      if (y - h < M + FOOTER_H) {
        newPage();
        header();
      }

      page.drawLine({ start: { x: M, y: y - h }, end: { x: M + CONTENT_W, y: y - h }, thickness: 0.75, color: C.line });
      page.drawLine({ start: { x: M, y }, end: { x: M, y: y - h }, thickness: 0.75, color: C.line });
      page.drawLine({ start: { x: M + CONTENT_W, y }, end: { x: M + CONTENT_W, y: y - h }, thickness: 0.75, color: C.line });

      let ty = y - 12;
      nameLines.forEach((t) => {
        text(page, t, M + pad, ty, 9.5, bold, C.ink);
        ty -= 12;
      });
      codeLines.forEach((t) => {
        text(page, t, M + pad, ty, 8, regular, C.faint);
        ty -= 10;
      });
      descLines.forEach((t) => {
        text(page, t, M + pad, ty, 8, regular, C.muted);
        ty -= 10;
      });

      const values: Record<string, { v: string; strong?: boolean }> = {
        qty: { v: `${formatQty(l.quantity)}${l.uom ? ` ${l.uom}` : ""}` },
        price: { v: formatMoney(l.unit_price, doc.currency) },
        discount: { v: l.discount > 0 ? `-${formatMoney(l.discount, doc.currency)}` : "-" },
        vat: { v: `${formatQty(l.vat_percent)}%` },
        amount: { v: formatMoney(l.amount, doc.currency), strong: true },
      };
      let right = M + itemW;
      for (const c of cols) {
        right += c.w;
        const cell = values[c.key];
        textRight(page, cell.v, right - pad, y - 12, 9.5, cell.strong ? bold : regular, cell.strong ? C.ink : C.body);
      }
      y -= h;
    }
    y -= 16;
  }

  /* ---------- totals */
  const totals = doc.totals.filter((t) => t.amount !== 0 || t.strong);
  if (totals.length) {
    const w = 240;
    const x = PAGE_W - M - w;
    const rowH = 22;
    const h = totals.reduce((s, t) => s + (t.strong ? rowH + 8 : rowH), 0) + 6;
    ensure(h);
    box(page, x, y, w, h, C.white, C.line);
    let ty = y - 4;
    for (const t of totals) {
      if (t.strong) {
        box(page, x, ty, w, rowH + 8, C.brand);
        text(page, t.label, x + 14, ty - 10, 10, bold, C.white);
        textRight(page, formatMoney(t.amount, doc.currency), x + w - 14, ty - 8, 13, bold, C.white);
        ty -= rowH + 8;
      } else {
        text(page, t.label, x + 14, ty - 7, 9.5, regular, C.muted);
        textRight(page, formatMoney(t.amount, doc.currency), x + w - 14, ty - 7, 9.5, regular, C.ink);
        ty -= rowH;
      }
    }
    y -= h + 18;
  }

  /* ---------- notes */
  if (doc.notes?.trim()) {
    const lines = wrap(doc.notes.trim(), regular, 9.5, CONTENT_W - 28);
    let i = 0;
    while (i < lines.length) {
      ensure(40);
      const fit = Math.max(1, Math.min(lines.length - i, Math.floor((y - M - FOOTER_H - 30) / 13)));
      const h = 26 + fit * 13 + 8;
      page.drawRectangle({ x: M, y: y - h, width: CONTENT_W, height: h, borderColor: C.mintLine, borderWidth: 0.75, borderDashArray: [3, 3] });
      text(page, "NOTES", M + 14, y - 12, 7.5, bold, C.brandMid);
      lines.slice(i, i + fit).forEach((l, k) => text(page, l, M + 14, y - 26 - k * 13, 9.5, regular, C.body));
      i += fit;
      y -= h + 10;
    }
  }

  /* ---------- footer on every page */
  const pages = pdf.getPages();
  pages.forEach((p, i) => {
    const top = M + FOOTER_H - 14;
    p.drawLine({ start: { x: M, y: top }, end: { x: PAGE_W - M, y: top }, thickness: 0.75, color: C.line });
    footerLines.forEach((l, k) => {
      const line = wrap(l, k === 0 ? bold : regular, 7.5, CONTENT_W - 70)[0] ?? "";
      text(p, line, M, top - 8 - k * 11, 7.5, k === 0 ? bold : regular, k === 0 ? C.body : C.muted);
    });
    textRight(p, `Page ${i + 1} of ${pages.length}`, PAGE_W - M, top - 8, 7.5, regular, C.faint);
  });

  return pdf.save();
}
