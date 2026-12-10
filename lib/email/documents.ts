// lib/email/documents.ts
// Loads quotes, orders and invoices (with their lines and addresses) into one email-ready shape.
// To email a new kind of document, add a loader here and its wording in defaults.ts.

import { pool } from "@/lib/db";
import type {
  EmailAddressBlock,
  EmailDocument,
  EmailDocumentLine,
  EmailDocumentOption,
  EmailTemplateKey,
} from "@/types/email";

import { formatDate, formatMoney } from "./render";

type Row = Record<string, unknown>;

const str = (v: unknown): string => (v === null || v === undefined ? "" : String(v).trim());
const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const isoDate = (v: unknown): string | null => {
  if (!v) return null;
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return String(v).slice(0, 10);
};

function addressFrom(row: Row | undefined, label: string, fallbackName: string): EmailAddressBlock | null {
  if (!row) return null;
  const cityLine = [str(row.city), str(row.county) || str(row.state), str(row.postcode)].filter(Boolean).join(", ");
  const lines = [str(row.address_1), str(row.address_2), cityLine, str(row.country)].filter(Boolean);
  const contact = str(row.contact_name) || str(row.contact_person) || str(row.attention);
  if (contact) lines.unshift(`Attn: ${contact}`);
  if (!lines.length && !str(row.name)) return null;
  const name = str(row.name) && str(row.name) !== "Main Address" ? str(row.name) : fallbackName;
  return { label, name, lines };
}

function lineFrom(r: Row, price: "unit_price" | "unit_cost"): EmailDocumentLine {
  const quantity = num(r.quantity);
  const unit = num(r[price]);
  const discount = num(r.discount_amount);
  const net = r.net_amount !== null && r.net_amount !== undefined ? num(r.net_amount) : num(r.line_amount);
  return {
    code: str(r.item_code) || str(r.account_code) || null,
    name: str(r.item_name) || str(r.description) || "Item",
    description: str(r.description) || null,
    quantity,
    uom: str(r.uom_name) || null,
    unit_price: unit,
    discount,
    vat_percent: num(r.vat_percent ?? r.tax_percent),
    amount: net || Math.max(quantity * unit - discount, 0),
  };
}

const CURRENCY_SQL = `COALESCE(cur.code, (SELECT c.base_currency FROM companies c WHERE c.id = h.company_id), 'GBP')`;

async function addresses(table: string, fk: string, id: string): Promise<Record<string, Row>> {
  const { rows } = await pool.query<Row>(`SELECT * FROM ${table} WHERE ${fk} = $1`, [id]);
  return Object.fromEntries(rows.map((r) => [str(r.address_type), r]));
}

function baseValues(doc: Omit<EmailDocument, "values">, extra: Record<string, string>): Record<string, string> {
  return {
    document_no: doc.document_no,
    party_name: doc.party_name,
    contact_name: doc.contact_name || doc.party_name,
    total: formatMoney(doc.total, doc.currency),
    ...extra,
  };
}

/* ---------------------------------------------------------------- loaders */

async function salesQuote(companyId: string, id: string): Promise<EmailDocument | null> {
  const { rows } = await pool.query<Row>(
    `SELECT h.*, ${CURRENCY_SQL} AS currency_code, p.name AS party_name_db, p.email AS party_email_db
     FROM sales_quotes h
     LEFT JOIN currencies cur ON cur.id = h.currency_id
     LEFT JOIN parties p ON p.id = h.customer_id
     WHERE h.id = $1 AND h.company_id = $2`,
    [id, companyId],
  );
  const h = rows[0];
  if (!h) return null;

  const { rows: lineRows } = await pool.query<Row>(
    `SELECT * FROM sales_quote_lines WHERE sales_quote_id = $1 AND COALESCE(is_deleted, false) = false ORDER BY line_no NULLS LAST, created_at`,
    [id],
  );
  const addr = await addresses("sales_quote_addresses", "sales_quote_id", id);
  const party = str(h.customer_name) || str(h.party_name_db) || "Customer";
  const currency = str(h.currency_code);

  const doc: Omit<EmailDocument, "values"> = {
    template_key: "sales_quote",
    record_id: id,
    document_no: str(h.quote_no),
    party_name: party,
    party_email: str(h.email) || str(h.party_email_db) || str(addr.primary?.email) || null,
    contact_name: str(h.contact) || null,
    currency,
    facts: [
      { label: "Quote date", value: formatDate(isoDate(h.quote_date)) },
      { label: "Valid until", value: formatDate(isoDate(h.valid_until)) },
      { label: "Your reference", value: str(h.customer_reference) || str(h.reference) },
      { label: "Payment terms", value: str(h.payment_terms) },
      { label: "Delivery", value: formatDate(isoDate(h.requested_delivery_date)) },
      { label: "Sales contact", value: str(h.salesperson) },
    ],
    addresses: [
      addressFrom(addr.billing ?? addr.primary, "Quote for", party),
      addressFrom(addr.shipping, "Deliver to", party),
    ].filter((a): a is EmailAddressBlock => a !== null),
    lines: lineRows.map((r) => lineFrom(r, "unit_price")),
    totals: [
      { label: "Subtotal", amount: num(h.subtotal) },
      { label: "Discount", amount: -num(h.discount_amount) },
      { label: "Delivery", amount: num(h.freight_charges) },
      { label: "Insurance", amount: num(h.insurance_charges) },
      { label: "Finance charges", amount: num(h.finance_charges) },
      { label: "VAT", amount: num(h.vat_amount) },
      { label: "Total", amount: num(h.total_amount), strong: true },
    ],
    total: num(h.total_amount),
    notes: [str(h.notes), str(h.terms_and_conditions)].filter(Boolean).join("\n\n") || null,
  };

  return {
    ...doc,
    values: baseValues(doc, {
      document_date: formatDate(isoDate(h.quote_date)),
      valid_until: formatDate(isoDate(h.valid_until)),
      reference: str(h.customer_reference) || str(h.reference),
    }),
  };
}

async function salesOrder(companyId: string, id: string): Promise<EmailDocument | null> {
  const { rows } = await pool.query<Row>(
    `SELECT h.*, ${CURRENCY_SQL} AS currency_code, p.name AS party_name_db, p.email AS party_email_db
     FROM sales_orders h
     LEFT JOIN currencies cur ON cur.id = h.currency_id
     LEFT JOIN parties p ON p.id = h.customer_id
     WHERE h.id = $1 AND h.company_id = $2`,
    [id, companyId],
  );
  const h = rows[0];
  if (!h) return null;

  const { rows: lineRows } = await pool.query<Row>(
    `SELECT * FROM sales_order_lines WHERE sales_order_id = $1 AND COALESCE(is_deleted, false) = false ORDER BY line_no NULLS LAST, created_at`,
    [id],
  );
  const addr = await addresses("sales_order_addresses", "sales_order_id", id);
  const party = str(h.customer_name) || str(h.party_name_db) || "Customer";
  const currency = str(h.currency_code);

  const doc: Omit<EmailDocument, "values"> = {
    template_key: "sales_order",
    record_id: id,
    document_no: str(h.order_no),
    party_name: party,
    party_email: str(h.email) || str(h.party_email_db) || str(addr.billing?.email) || str(addr.primary?.email) || null,
    contact_name: str(h.contact) || null,
    currency,
    facts: [
      { label: "Order date", value: formatDate(isoDate(h.order_date)) },
      { label: "Delivery", value: formatDate(isoDate(h.requested_delivery_date) ?? isoDate(h.delivery_date)) },
      { label: "Your order no.", value: str(h.cust_order_no) || str(h.reference) },
      { label: "Payment terms", value: str(h.payment_terms) },
      { label: "Delivery method", value: str(h.shipment_method) },
      { label: "Sales contact", value: str(h.salesperson) },
    ],
    addresses: [
      addressFrom(addr.billing ?? addr.primary, "Bill to", party),
      addressFrom(addr.shipping, "Ship to", party),
    ].filter((a): a is EmailAddressBlock => a !== null),
    lines: lineRows.map((r) => lineFrom(r, "unit_price")),
    totals: [
      { label: "Subtotal", amount: num(h.subtotal) },
      { label: "Discount", amount: -num(h.discount_amount) },
      { label: "Delivery", amount: num(h.freight_charges) },
      { label: "Insurance", amount: num(h.insurance_charges) },
      { label: "Finance charges", amount: num(h.finance_charges) },
      { label: "VAT", amount: num(h.vat_amount) },
      { label: "Total", amount: num(h.total_amount), strong: true },
    ],
    total: num(h.total_amount),
    notes: str(h.notes) || null,
  };

  return {
    ...doc,
    values: baseValues(doc, {
      document_date: formatDate(isoDate(h.order_date)),
      due_date: formatDate(isoDate(h.due_date)),
      expected_date: formatDate(isoDate(h.requested_delivery_date) ?? isoDate(h.delivery_date)),
      reference: str(h.cust_order_no) || str(h.reference),
    }),
  };
}

async function salesInvoice(companyId: string, id: string): Promise<EmailDocument | null> {
  const { rows } = await pool.query<Row>(
    `SELECT h.*, ${CURRENCY_SQL} AS currency_code, p.name AS party_name_db,
            COALESCE(NULLIF(p.finance_email, ''), p.email) AS party_email_db, p.finance_contact_person,
            so.order_no AS so_no, so.customer_name AS so_customer
     FROM sales_invoices h
     LEFT JOIN currencies cur ON cur.id = h.currency_id
     LEFT JOIN parties p ON p.id = h.customer_id
     LEFT JOIN sales_orders so ON so.id = h.sales_order_id
     WHERE h.id = $1 AND h.company_id = $2`,
    [id, companyId],
  );
  const h = rows[0];
  if (!h) return null;

  const { rows: lineRows } = await pool.query<Row>(
    `SELECT l.*, i.item_code, i.name AS item_name, u.name AS uom_name
     FROM sales_invoice_lines l
     LEFT JOIN items i ON i.id = l.item_id
     LEFT JOIN uoms u ON u.id = l.uom_id
     WHERE l.sales_invoice_id = $1 ORDER BY l.line_no NULLS LAST, l.created_at`,
    [id],
  );
  const addr = h.sales_order_id ? await addresses("sales_order_addresses", "sales_order_id", str(h.sales_order_id)) : {};
  const party = str(h.party_name_db) || str(h.so_customer) || "Customer";
  const currency = str(h.currency_code);

  const doc: Omit<EmailDocument, "values"> = {
    template_key: "sales_invoice",
    record_id: id,
    document_no: str(h.invoice_no),
    party_name: party,
    party_email: str(h.party_email_db) || str(addr.billing?.email) || null,
    contact_name: str(h.finance_contact_person) || null,
    currency,
    facts: [
      { label: "Invoice date", value: formatDate(isoDate(h.invoice_date)) },
      { label: "Due date", value: formatDate(isoDate(h.due_date)) },
      { label: "Order no.", value: str(h.so_no) },
      { label: "Reference", value: str(h.reference) },
    ],
    addresses: [addressFrom(addr.billing ?? addr.primary, "Bill to", party)].filter(
      (a): a is EmailAddressBlock => a !== null,
    ),
    lines: lineRows.map((r) => lineFrom(r, "unit_price")),
    totals: [
      { label: "Subtotal", amount: num(h.subtotal) },
      { label: "Discount", amount: -num(h.discount_amount) },
      { label: "VAT", amount: num(h.vat_amount) },
      { label: "Amount due", amount: num(h.total_amount), strong: true },
    ],
    total: num(h.total_amount),
    notes: str(h.remarks) || null,
  };

  return {
    ...doc,
    values: baseValues(doc, {
      document_date: formatDate(isoDate(h.invoice_date)),
      due_date: formatDate(isoDate(h.due_date)),
      reference: str(h.reference),
    }),
  };
}

async function purchaseOrder(companyId: string, id: string): Promise<EmailDocument | null> {
  const { rows } = await pool.query<Row>(
    `SELECT h.*, ${CURRENCY_SQL} AS currency_code, p.name AS party_name_db, p.email AS party_email_db,
            w.name AS wh_name, w.address_line_1 AS wh_1, w.address_line_2 AS wh_2, w.city AS wh_city,
            w.county AS wh_county, w.postcode AS wh_postcode, w.country AS wh_country, w.contact_person AS wh_contact
     FROM purchase_orders h
     LEFT JOIN currencies cur ON cur.id = h.currency_id
     LEFT JOIN parties p ON p.id = h.supplier_id
     LEFT JOIN warehouses w ON w.id = h.warehouse_id
     WHERE h.id = $1 AND h.company_id = $2`,
    [id, companyId],
  );
  const h = rows[0];
  if (!h) return null;

  const { rows: lineRows } = await pool.query<Row>(
    `SELECT * FROM purchase_order_lines WHERE purchase_order_id = $1 AND COALESCE(is_deleted, false) = false ORDER BY line_no NULLS LAST, created_at`,
    [id],
  );
  const addr = await addresses("purchase_order_addresses", "purchase_order_id", id);
  const party = str(h.supplier_name) || str(h.party_name_db) || "Supplier";
  const currency = str(h.currency_code);

  const warehouse: EmailAddressBlock | null = str(h.wh_name)
    ? {
        label: "Deliver to",
        name: str(h.wh_name),
        lines: [
          str(h.wh_contact) ? `Attn: ${str(h.wh_contact)}` : "",
          str(h.wh_1),
          str(h.wh_2),
          [str(h.wh_city), str(h.wh_county), str(h.wh_postcode)].filter(Boolean).join(", "),
          str(h.wh_country),
        ].filter(Boolean),
      }
    : addressFrom(addr.shipping, "Deliver to", "");

  const doc: Omit<EmailDocument, "values"> = {
    template_key: "purchase_order",
    record_id: id,
    document_no: str(h.order_no),
    party_name: party,
    party_email: str(h.party_email_db) || str(addr.primary?.email) || str(addr.billing?.email) || null,
    contact_name: str(h.contact) || null,
    currency,
    facts: [
      { label: "Order date", value: formatDate(isoDate(h.order_date)) },
      { label: "Needed by", value: formatDate(isoDate(h.expected_date) ?? isoDate(h.req_receipt_date)) },
      { label: "Our reference", value: str(h.reference) },
      { label: "Payment terms", value: str(h.payment_terms) },
      { label: "Your order no.", value: str(h.supp_order_no) },
      { label: "Buyer", value: str(h.purchaser) },
    ],
    addresses: [addressFrom(addr.primary ?? addr.billing, "Supplier", party), warehouse].filter(
      (a): a is EmailAddressBlock => a !== null,
    ),
    lines: lineRows.map((r) => lineFrom(r, "unit_cost")),
    totals: [
      { label: "Subtotal", amount: num(h.subtotal) },
      { label: "Discount", amount: -num(h.discount_amount) },
      { label: "VAT", amount: num(h.vat_amount) || num(h.tax_amount) },
      { label: "Total", amount: num(h.total_amount), strong: true },
    ],
    total: num(h.total_amount),
    notes: str(h.notes) || null,
  };

  return {
    ...doc,
    values: baseValues(doc, {
      document_date: formatDate(isoDate(h.order_date)),
      expected_date: formatDate(isoDate(h.expected_date) ?? isoDate(h.req_receipt_date)),
      due_date: formatDate(isoDate(h.due_date)),
      reference: str(h.reference),
    }),
  };
}

async function purchaseInvoice(companyId: string, id: string): Promise<EmailDocument | null> {
  const { rows } = await pool.query<Row>(
    `SELECT h.*, ${CURRENCY_SQL} AS currency_code, p.name AS party_name_db,
            COALESCE(NULLIF(p.finance_email, ''), p.email) AS party_email_db, p.finance_contact_person,
            po.order_no AS po_no
     FROM purchase_invoices h
     LEFT JOIN currencies cur ON cur.id = h.currency_id
     LEFT JOIN parties p ON p.id = h.supplier_id
     LEFT JOIN purchase_orders po ON po.id = h.purchase_order_id
     WHERE h.id = $1 AND h.company_id = $2`,
    [id, companyId],
  );
  const h = rows[0];
  if (!h) return null;

  const { rows: lineRows } = await pool.query<Row>(
    `SELECT l.*, pol.item_code, pol.item_name, pol.uom_name, pol.unit_cost AS po_unit_cost
     FROM purchase_invoice_lines l
     LEFT JOIN purchase_order_lines pol ON pol.id = l.purchase_order_line_id
     WHERE l.purchase_invoice_id = $1 ORDER BY l.line_no NULLS LAST, l.created_at`,
    [id],
  );
  const party = str(h.party_name_db) || "Supplier";
  const currency = str(h.currency_code);

  const doc: Omit<EmailDocument, "values"> = {
    template_key: "purchase_invoice",
    record_id: id,
    document_no: str(h.invoice_no),
    party_name: party,
    party_email: str(h.party_email_db) || null,
    contact_name: str(h.finance_contact_person) || null,
    currency,
    facts: [
      { label: "Your invoice no.", value: str(h.supplier_invoice_no) },
      { label: "Invoice date", value: formatDate(isoDate(h.invoice_date)) },
      { label: "Due date", value: formatDate(isoDate(h.due_date)) },
      { label: "Our order no.", value: str(h.po_no) },
    ],
    addresses: [],
    lines: lineRows.map((r) => lineFrom(r, "unit_cost")),
    totals: [
      { label: "Subtotal", amount: num(h.subtotal) },
      { label: "VAT", amount: num(h.tax_amount) },
      { label: "Total", amount: num(h.total_amount), strong: true },
    ],
    total: num(h.total_amount),
    notes: str(h.notes) || null,
  };

  return {
    ...doc,
    values: baseValues(doc, {
      document_date: formatDate(isoDate(h.invoice_date)),
      due_date: formatDate(isoDate(h.due_date)),
      supplier_invoice_no: str(h.supplier_invoice_no) || str(h.invoice_no),
    }),
  };
}

const LOADERS: Record<EmailTemplateKey, (companyId: string, id: string) => Promise<EmailDocument | null>> = {
  sales_quote: salesQuote,
  sales_order: salesOrder,
  sales_invoice: salesInvoice,
  purchase_order: purchaseOrder,
  purchase_invoice: purchaseInvoice,
};

export function loadEmailDocument(key: EmailTemplateKey, companyId: string, id: string): Promise<EmailDocument | null> {
  return LOADERS[key](companyId, id);
}

/** A prospect's price offer, emailed with the sales quote wording. */
export async function loadProspectOfferDocument(companyId: string, id: string): Promise<EmailDocument | null> {
  const { rows } = await pool.query<Row>(
    `SELECT h.*, ${CURRENCY_SQL} AS currency_code, pr.company_name, pr.prospect_no,
            pc.name AS contact_name, pc.email AS contact_email,
            (SELECT a.email FROM prospect_addresses a WHERE a.prospect_id = pr.id AND COALESCE(a.email, '') <> ''
             ORDER BY a.is_primary DESC NULLS LAST, a.is_billing DESC NULLS LAST, a.created_at LIMIT 1) AS address_email
     FROM prospect_offers h
     JOIN prospects pr ON pr.id = h.prospect_id
     LEFT JOIN currencies cur ON cur.id = h.currency_id
     LEFT JOIN LATERAL (
       SELECT c.name, c.email FROM prospect_contacts c
       WHERE c.prospect_id = pr.id
       ORDER BY (COALESCE(c.email, '') <> '') DESC, c.is_primary DESC NULLS LAST, c.created_at
       LIMIT 1
     ) pc ON true
     WHERE h.id = $1 AND h.company_id = $2`,
    [id, companyId],
  );
  const h = rows[0];
  if (!h) return null;

  const { rows: lineRows } = await pool.query<Row>(
    `SELECT l.*, l.uom_name, (l.quantity * l.unit_price) AS gross
     FROM prospect_offer_lines l WHERE l.offer_id = $1 ORDER BY l.line_no NULLS LAST, l.created_at`,
    [id],
  );
  const { rows: addrRows } = await pool.query<Row>(
    `SELECT label AS name, address_1, address_2, city, state, postcode, country, is_primary, is_billing
     FROM prospect_addresses WHERE prospect_id = $1 ORDER BY is_billing DESC NULLS LAST, is_primary DESC NULLS LAST, created_at LIMIT 1`,
    [h.prospect_id],
  );
  const party = str(h.company_name) || "Customer";
  const currency = str(h.currency_code);

  const doc: Omit<EmailDocument, "values"> = {
    template_key: "sales_quote",
    record_id: id,
    document_no: str(h.offer_no),
    party_name: party,
    party_email: str(h.contact_email) || str(h.address_email) || null,
    contact_name: str(h.contact_name) || null,
    currency,
    facts: [
      { label: "Quote date", value: formatDate(isoDate(h.offer_date)) },
      { label: "Valid until", value: formatDate(isoDate(h.valid_until)) },
      { label: "Prospect no.", value: str(h.prospect_no) },
    ],
    addresses: [addressFrom(addrRows[0], "Quote for", party)].filter((a): a is EmailAddressBlock => a !== null),
    lines: lineRows.map((r) => ({
      code: str(r.item_code) || null,
      name: str(r.item_name) || str(r.description) || "Item",
      description: str(r.description) || null,
      quantity: num(r.quantity),
      uom: str(r.uom_name) || str(r.uom_code) || null,
      unit_price: num(r.unit_price),
      discount: num(r.discount_amount),
      vat_percent: num(r.vat_rate),
      amount: num(r.line_subtotal) || Math.max(num(r.gross) - num(r.discount_amount), 0),
    })),
    totals: [
      { label: "Subtotal", amount: num(h.subtotal) },
      { label: "Discount", amount: -num(h.discount_total) },
      { label: "VAT", amount: num(h.vat_total) },
      { label: "Total", amount: num(h.grand_total), strong: true },
    ],
    total: num(h.grand_total),
    notes: str(h.notes) || null,
  };

  return {
    ...doc,
    values: baseValues(doc, {
      document_date: formatDate(isoDate(h.offer_date)),
      valid_until: formatDate(isoDate(h.valid_until)),
      reference: str(h.prospect_no),
    }),
  };
}

/* ---------------------------------------------------------------- pick lists */

const LIST_SQL: Record<EmailTemplateKey, string> = {
  sales_quote: `SELECT h.id, h.quote_no AS no, COALESCE(NULLIF(h.customer_name, ''), p.name) AS party, h.quote_date AS d,
                h.total_amount AS total, cur.code AS currency, COALESCE(NULLIF(h.email, ''), p.email) AS email
                FROM sales_quotes h`,
  sales_order: `SELECT h.id, h.order_no AS no, COALESCE(NULLIF(h.customer_name, ''), p.name) AS party, h.order_date AS d,
                h.total_amount AS total, cur.code AS currency, COALESCE(NULLIF(h.email, ''), p.email) AS email
                FROM sales_orders h`,
  sales_invoice: `SELECT h.id, h.invoice_no AS no, p.name AS party, h.invoice_date AS d,
                h.total_amount AS total, cur.code AS currency, COALESCE(NULLIF(p.finance_email, ''), p.email) AS email
                FROM sales_invoices h`,
  purchase_order: `SELECT h.id, h.order_no AS no, COALESCE(NULLIF(h.supplier_name, ''), p.name) AS party, h.order_date AS d,
                h.total_amount AS total, cur.code AS currency, p.email AS email
                FROM purchase_orders h`,
  purchase_invoice: `SELECT h.id, h.invoice_no AS no, p.name AS party, h.invoice_date AS d,
                h.total_amount AS total, cur.code AS currency, COALESCE(NULLIF(p.finance_email, ''), p.email) AS email
                FROM purchase_invoices h`,
};

/** The column on each document that points at its customer or supplier (in parties). */
export const PARTY_COL: Record<EmailTemplateKey, string> = {
  sales_quote: "customer_id",
  sales_order: "customer_id",
  sales_invoice: "customer_id",
  purchase_order: "supplier_id",
  purchase_invoice: "supplier_id",
};

export async function listEmailDocuments(
  key: EmailTemplateKey,
  companyId: string,
  search: string,
): Promise<EmailDocumentOption[]> {
  const { rows } = await pool.query<Row>(
    `SELECT * FROM (
       ${LIST_SQL[key]}
       LEFT JOIN parties p ON p.id = h.${PARTY_COL[key]}
       LEFT JOIN currencies cur ON cur.id = h.currency_id
       WHERE h.company_id = $1
     ) x
     WHERE $2 = '' OR x.no ILIKE '%' || $2 || '%' OR x.party ILIKE '%' || $2 || '%'
     ORDER BY x.d DESC NULLS LAST, x.no DESC
     LIMIT 25`,
    [companyId, search.trim()],
  );

  return rows.map((r) => ({
    id: str(r.id),
    document_no: str(r.no),
    party_name: str(r.party),
    date: isoDate(r.d),
    total: num(r.total),
    currency: str(r.currency) || "GBP",
    party_email: str(r.email) || null,
  }));
}

/* ---------------------------------------------------------------- sample */

/** A made-up document so templates can be previewed before any real one exists. */
export function sampleEmailDocument(key: EmailTemplateKey, currency: string): EmailDocument {
  const supplier = key.startsWith("purchase");
  const prefix = { sales_quote: "SQ", sales_order: "SO", sales_invoice: "SI", purchase_order: "PO", purchase_invoice: "PI" }[key];
  const lines: EmailDocumentLine[] = [
    { code: "CHR-ERG-01", name: "Ergonomic office chair", description: "Mesh back, adjustable arms", quantity: 4, uom: "pcs", unit_price: 189, discount: 0, vat_percent: 20, amount: 756 },
    { code: "DSK-OAK-160", name: "Oak standing desk 160 cm", description: null, quantity: 2, uom: "pcs", unit_price: 425, discount: 42.5, vat_percent: 20, amount: 807.5 },
    { code: "SRV-INST", name: "Delivery and installation", description: "Weekday, ground floor", quantity: 1, uom: null, unit_price: 95, discount: 0, vat_percent: 20, amount: 95 },
  ];
  const subtotal = 1701;
  const discount = 42.5;
  const vat = 331.7;
  const total = subtotal - discount + vat;
  const party = supplier ? "Northwind Supplies Ltd" : "Brightside Studio Ltd";

  const doc: Omit<EmailDocument, "values"> = {
    template_key: key,
    record_id: null,
    document_no: `${prefix}0001`,
    party_name: party,
    party_email: supplier ? "orders@northwind.example" : "accounts@brightside.example",
    contact_name: supplier ? "James Carter" : "Sophie Turner",
    currency,
    facts: [
      { label: "Date", value: formatDate(new Date()) },
      { label: supplier ? "Needed by" : "Delivery", value: formatDate(new Date(Date.now() + 7 * 864e5)) },
      { label: "Reference", value: "REF-2048" },
      { label: "Payment terms", value: "30 days" },
    ],
    addresses: [
      { label: supplier ? "Supplier" : "Bill to", name: party, lines: ["Attn: Accounts", "12 Market Street", "Manchester, M1 1AA", "United Kingdom"] },
      { label: supplier ? "Deliver to" : "Ship to", name: supplier ? "Main warehouse" : party, lines: ["Unit 4, Riverside Park", "Leeds, LS10 1AB", "United Kingdom"] },
    ],
    lines,
    totals: [
      { label: "Subtotal", amount: subtotal },
      { label: "Discount", amount: -discount },
      { label: "VAT", amount: vat },
      { label: "Total", amount: total, strong: true },
    ],
    total,
    notes: "Please quote the order number on all paperwork.",
  };

  return {
    ...doc,
    values: baseValues(doc, {
      document_date: formatDate(new Date()),
      due_date: formatDate(new Date(Date.now() + 30 * 864e5)),
      valid_until: formatDate(new Date(Date.now() + 30 * 864e5)),
      expected_date: formatDate(new Date(Date.now() + 7 * 864e5)),
      reference: "REF-2048",
      supplier_invoice_no: "INV-7781",
    }),
  };
}
