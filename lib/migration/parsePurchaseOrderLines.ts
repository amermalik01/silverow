// lib/migration/parsePurchaseOrderLines.ts
//
// Purchase Order lines import: reads one spreadsheet row into a normalised line.
// Headers are matched loosely (case, spaces and punctuation are ignored), so the template's
// "Item Code", "item_code", "ITEM CODE" or "Item No." all work.

import type { MigrationRow } from "./migration.types";

export type RawExcelLine = MigrationRow;

export interface NormalizedPoLine {
  line_type: "ITEM" | "GL_ACCOUNT";
  item_code?: string;
  account_code?: string;
  description?: string;
  quantity: number;
  /** Undefined when the cell is empty: the item's cost is used. */
  unit_cost?: number;
  warehouse_code?: string;
  location_code?: string;
  discount_type: "PERCENT" | "FIXED";
  discount_value: number;
  vat_rate?: number;
}

export interface ParsedLineResult {
  rowNumber: number;
  raw: RawExcelLine;
  normalized?: NormalizedPoLine;
  errors: string[];
}

/** Header aliases, compared after removing everything but letters and digits. */
const COLUMNS: Record<keyof Omit<NormalizedPoLine, "line_type"> | "line_type", string[]> = {
  line_type: ["linetype", "type"],
  item_code: ["itemcode", "itemno", "itemnumber", "item", "sku", "productcode"],
  account_code: ["glaccountcode", "glaccount", "accountcode", "accountno", "glcode"],
  description: ["description", "desc", "itemdescription"],
  quantity: ["quantity", "qty"],
  unit_cost: ["unitcost", "cost", "unitprice", "directunitcost", "price"],
  warehouse_code: ["warehousecode", "warehouse", "warehouseno"],
  location_code: ["locationcode", "location", "storagelocation", "locationno"],
  discount_type: ["discounttype"],
  discount_value: ["discountvalue", "discount", "discountpercent", "discountamount"],
  vat_rate: ["vatrate", "vatrate%", "vat", "vatpercent", "taxrate"],
};

const key = (h: string) => h.toLowerCase().replace(/[^a-z0-9]/g, "");

/** Finds the value of a field in a row, whatever the header spelling. */
function pick(row: RawExcelLine, field: keyof typeof COLUMNS): unknown {
  const wanted = COLUMNS[field];
  for (const [header, value] of Object.entries(row)) {
    if (header === "__row") continue;
    const k = key(header);
    if (wanted.includes(k) || wanted.includes(k.replace(/%/g, ""))) return value;
  }
  return undefined;
}

const text = (v: unknown) => (v === null || v === undefined ? "" : String(v).trim());

/** Number from a cell: accepts "1,250.50", "£45", "20%". Empty → undefined. */
function number(v: unknown): number | undefined {
  if (v === null || v === undefined || v === "") return undefined;
  if (typeof v === "number") return Number.isFinite(v) ? v : NaN;
  const cleaned = String(v).replace(/[,\s£$€%]/g, "");
  if (cleaned === "") return undefined;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : NaN;
}

/** True when every cell of the row is empty. */
export function isBlankRow(row: RawExcelLine): boolean {
  return Object.entries(row).every(([k, v]) => k === "__row" || text(v) === "");
}

export function parsePurchaseOrderLineRow(row: RawExcelLine, rowNumber: number): ParsedLineResult {
  const errors: string[] = [];

  const itemCode = text(pick(row, "item_code"));
  const accountCode = text(pick(row, "account_code"));

  // Line type: given, or ITEM when an item code is present, else G/L when an account is present
  const rawType = text(pick(row, "line_type")).toUpperCase().replace(/[\s/-]+/g, "_");
  const lineType =
    rawType === "" ? (itemCode || !accountCode ? "ITEM" : "GL_ACCOUNT") : rawType === "GL" || rawType === "G_L_ACCOUNT" || rawType === "GLACCOUNT" ? "GL_ACCOUNT" : rawType;
  if (lineType !== "ITEM" && lineType !== "GL_ACCOUNT") {
    errors.push(`Line Type '${text(pick(row, "line_type"))}' is not valid. Use ITEM or GL_ACCOUNT.`);
  }

  const qty = number(pick(row, "quantity"));
  const quantity = qty === undefined ? 1 : qty;
  if (!Number.isFinite(quantity) || quantity <= 0) errors.push("Quantity must be a number greater than 0.");

  const cost = number(pick(row, "unit_cost"));
  if (cost !== undefined && (!Number.isFinite(cost) || cost < 0)) errors.push("Unit Cost must be 0 or more.");

  const warehouseCode = text(pick(row, "warehouse_code"));
  const locationCode = text(pick(row, "location_code"));

  if (lineType === "ITEM" && !itemCode) errors.push("Item Code is required for ITEM lines.");
  if (lineType === "GL_ACCOUNT" && !accountCode) errors.push("G/L Account Code is required for GL_ACCOUNT lines.");

  const rawDiscountType = text(pick(row, "discount_type")).toUpperCase();
  const discountType: "PERCENT" | "FIXED" = rawDiscountType === "FIXED" || rawDiscountType === "AMOUNT" ? "FIXED" : "PERCENT";
  const disc = number(pick(row, "discount_value"));
  const discountValue = disc === undefined ? 0 : disc;
  if (!Number.isFinite(discountValue) || discountValue < 0) errors.push("Discount Value must be 0 or more.");
  if (discountType === "PERCENT" && discountValue > 100) errors.push("A percentage discount cannot be more than 100.");

  const vat = number(pick(row, "vat_rate"));
  if (vat !== undefined && (!Number.isFinite(vat) || vat < 0 || vat > 100)) errors.push("VAT Rate must be between 0 and 100.");

  if (errors.length) return { rowNumber, raw: row, errors };

  return {
    rowNumber,
    raw: row,
    errors: [],
    normalized: {
      line_type: lineType as "ITEM" | "GL_ACCOUNT",
      item_code: itemCode || undefined,
      account_code: accountCode || undefined,
      description: text(pick(row, "description")) || undefined,
      quantity,
      unit_cost: cost,
      warehouse_code: warehouseCode || undefined,
      location_code: locationCode || undefined,
      discount_type: discountType,
      discount_value: discountValue,
      vat_rate: vat,
    },
  };
}
