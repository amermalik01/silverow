// lib/validations/price-list.schema.ts

import { z } from "zod";

const numericInput = z.coerce.number().finite();

const requiredNumber = z.preprocess(
  (value) =>
    typeof value === "string" && value.trim() === ""
      ? undefined
      : value,
  z.coerce.number({
    error: "Enter a valid number",
  }).finite(),
);

// const positiveQuantity = requiredNumber.gt(
//   0,
//   "Quantity must be greater than zero",
// );

// const nonNegativePrice = requiredNumber.min(
//   0,
//   "Price cannot be negative",
// );

const uuid = z.string().uuid();

/** Required text where a null from the database means "empty". */
const requiredText = (message: string) =>
  z.preprocess(
    (value) => (value === null || value === undefined ? "" : value),
    z.string().trim().min(1, message),
  );

const volumeDiscountSchema = z
  .object({
    id: uuid.optional(),
    min_order_qty: numericInput.gt(
      0,
      "Minimum quantity must be greater than zero",
    ),
    discount_type: z.enum(["PERCENTAGE", "FIXED_AMOUNT"]),
    discount_value: numericInput.min(0, "Discount cannot be negative"),
    discounted_price: numericInput.min(
      0,
      "Discounted price cannot be negative",
    ),
  })
  .superRefine((tier, ctx) => {
    if (tier.discount_type === "PERCENTAGE" && tier.discount_value > 100) {
      ctx.addIssue({
        code: "custom",
        path: ["discount_value"],
        message: "Percentage discount cannot exceed 100%",
      });
    }
  });

const priceListItemSchema = z
  .object({
    id: uuid.optional(),
    item_id: uuid,
    /* Display-only snapshots: the database returns null when empty. */
    item_code: z.string().nullable().optional(),
    name: z.string().nullable().optional(),
    uom_id: uuid,
    uom_name: z.string().nullable().optional(),
    standard_price: numericInput.min(0),
    offered_price: numericInput.min(0),
    min_order_qty: numericInput.min(0),
    max_order_qty: numericInput
      .nullable()
      .optional()
      .transform((value) => value ?? ""),
    has_volume_discount: z.boolean(),
    volume_discounts: z.array(volumeDiscountSchema),
  })
  .superRefine((item, ctx) => {
    if (
      item.max_order_qty !== "" &&
      Number(item.max_order_qty) > 0 &&
      Number(item.max_order_qty) < Number(item.min_order_qty)
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["max_order_qty"],
        message: "Maximum quantity cannot be less than minimum quantity",
      });
    }

    if (!item.has_volume_discount && item.volume_discounts.length > 0) {
      ctx.addIssue({
        code: "custom",
        path: ["volume_discounts"],
        message: "Remove discount tiers or enable volume discounts",
      });
    }

    if (item.has_volume_discount && item.volume_discounts.length === 0) {
      ctx.addIssue({
        code: "custom",
        path: ["volume_discounts"],
        message: "Add at least one volume discount tier",
      });
    }

    const tiers = [...item.volume_discounts].sort(
      (a, b) => Number(a.min_order_qty) - Number(b.min_order_qty),
    );

    for (let i = 1; i < tiers.length; i++) {
      if (
        Number(tiers[i].min_order_qty) <= Number(tiers[i - 1].min_order_qty)
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["volume_discounts"],
          message: "Volume discount quantities must be unique and increasing",
        });
        break;
      }
    }

    for (const tier of item.volume_discounts) {
      if (
        tier.discount_type === "PERCENTAGE" &&
        Number(tier.discounted_price) > Number(item.offered_price)
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["volume_discounts"],
          message: "Discounted price cannot exceed the offered price",
        });
        break;
      }
    }
  });

export const priceListSchema = z
  .object({
    id: uuid.optional(),
    party_id: uuid.optional(),
    name: requiredText("Price list name is required"),
    list_type: z.enum(["SALES", "PURCHASE"]),
    start_date: z.iso.date("Invalid start date"),
    end_date: z.iso.date("Invalid end date"),
    currency_id: uuid,
    offer_method: requiredText("Offer method is required"),
    salesperson_id: uuid.nullable().optional(),
    salesperson_name: z.string().nullable().optional(),
    /** 1 = enabled, 0 = disabled (disabled lists are kept but not applied). */
    status: z.coerce.number().int().min(0).max(1).default(1),
    items: z.array(priceListItemSchema),
  })
  .superRefine((list, ctx) => {
    if (list.start_date > list.end_date) {
      ctx.addIssue({
        code: "custom",
        path: ["end_date"],
        message: "End date must be on or after the start date",
      });
    }

    const seenItems = new Set<string>();

    for (const item of list.items) {
      const key = `${item.item_id}:${item.uom_id}`;

      if (seenItems.has(key)) {
        ctx.addIssue({
          code: "custom",
          path: ["items"],
          message: `Duplicate item/UOM in price list: ${item.item_code || item.item_id}`,
        });
      }

      seenItems.add(key);
    }
  });

/** Two date ranges overlap when each starts on/before the other ends (inclusive). */
function rangesOverlap(aStart: string, aEnd: string, bStart: string, bEnd: string) {
  return aStart <= bEnd && bStart <= aEnd;
}

/*
 * All price lists of a party are saved together, so overlaps are checked
 * between the lists being saved (not against the old copies in the database).
 * An item/UOM may only be priced by one ENABLED list of the same type on any
 * given day. Disabled lists are ignored.
 */
export const priceListsSchema = z.array(priceListSchema).superRefine((lists, ctx) => {
  for (let i = 0; i < lists.length; i++) {
    const a = lists[i];
    if (a.status === 0) continue;

    const aKeys = new Map(
      a.items.map((item) => [`${item.item_id}:${item.uom_id}`, item]),
    );

    for (let j = i + 1; j < lists.length; j++) {
      const b = lists[j];
      if (b.status === 0 || b.list_type !== a.list_type) continue;
      if (!rangesOverlap(a.start_date, a.end_date, b.start_date, b.end_date)) {
        continue;
      }

      const clash = b.items.find((item) =>
        aKeys.has(`${item.item_id}:${item.uom_id}`),
      );
      if (!clash) continue;

      ctx.addIssue({
        code: "custom",
        path: [j, "start_date"],
        message: `Item ${clash.item_code || clash.item_id} is also in "${a.name}" for overlapping dates (${a.start_date} to ${a.end_date}). Change the dates, remove the item, or disable one of the lists.`,
      });
    }
  }
});

export type ValidatedPriceList = z.infer<typeof priceListSchema>;
