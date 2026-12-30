// lib/import/templates/fixed-assets.ts
// Excel template for importing fixed assets (Asset Register › Import).
// Used by the page (with the company's own categories, locations and departments as dropdowns)
// and by the import API (to check the cells again before saving).

import type { ImportTemplate } from "@/types/import";

export const FA_IMPORT_TARGET = "fixed_assets";
export const FA_IMPORT_SHEET = "Assets";

export const FA_METHOD_WORDS = ["Straight Line", "Reducing Balance", "Not Depreciated"] as const;

/** Column labels, used by the page and the import service. */
export const FA_COL = {
  assetNo: "Asset No.",
  name: "Asset Name",
  category: "Category",
  subCategory: "Sub Category",
  location: "Location",
  department: "Department",
  custodian: "Custodian",
  purchaseDate: "Purchase Date",
  purchaseCost: "Purchase Cost",
  supplier: "Supplier",
  invoiceNo: "Invoice No.",
  method: "Depreciation Method",
  life: "Useful Life (Years)",
  rate: "Annual Rate %",
  residual: "Residual Value",
  startDate: "Depreciation Start Date",
  opening: "Opening Accum. Depreciation",
  serial: "Serial No. / VIN",
  model: "Model",
  registration: "Registration No.",
  remarks: "Remarks",
  active: "Active",
} as const;

export type FaImportOptions = {
  categories?: string[];
  subCategories?: string[];
  locations?: string[];
  departments?: string[];
};

/** The template; pass the company's setup names to give those columns dropdowns. */
export function faImportTemplate(options: FaImportOptions = {}): ImportTemplate {
  const list = (values?: string[]) => (values && values.length ? values : undefined);
  return {
    fileName: "Fixed Assets",
    sheets: [
      {
        name: FA_IMPORT_SHEET,
        required: true,
        columns: [
          {
            label: FA_COL.assetNo,
            maxLength: 30,
            example: "FA-0101",
            hint: "Leave empty to number it automatically. An Asset No. that already exists updates that asset.",
          },
          { label: FA_COL.name, required: true, maxLength: 200, example: "Toyota Hilux 2.4" },
          {
            label: FA_COL.category,
            required: true,
            maxLength: 150,
            example: options.categories?.[0] ?? "Motor Vehicles",
            hint: "A category from Setup › Fixed Assets",
            options: list(options.categories),
          },
          {
            label: FA_COL.subCategory,
            maxLength: 150,
            example: options.subCategories?.[0] ?? "Pickups",
            hint: "Must belong to the category",
            options: list(options.subCategories),
          },
          {
            label: FA_COL.location,
            required: true,
            maxLength: 150,
            example: options.locations?.[0] ?? "Head Office",
            hint: "A location from Setup › Fixed Assets",
            options: list(options.locations),
          },
          {
            label: FA_COL.department,
            maxLength: 150,
            example: options.departments?.[0] ?? "Operations",
            hint: "A department from Setup › Fixed Assets",
            options: list(options.departments),
          },
          { label: FA_COL.custodian, maxLength: 150, example: "EMP0012", hint: "Employee code or name" },
          { label: FA_COL.purchaseDate, required: true, kind: "date", example: "2025-04-15" },
          { label: FA_COL.purchaseCost, required: true, kind: "number", example: "32500.00", hint: "More than 0" },
          { label: FA_COL.supplier, maxLength: 150, example: "SU0004", hint: "Supplier code or name (optional)" },
          { label: FA_COL.invoiceNo, maxLength: 60, example: "INV-88231" },
          {
            label: FA_COL.method,
            options: FA_METHOD_WORDS,
            example: "Straight Line",
            hint: "Empty uses the category's method",
          },
          { label: FA_COL.life, kind: "number", example: "5", hint: "Empty uses the category's useful life" },
          { label: FA_COL.rate, kind: "number", example: "", hint: "Reducing balance only; empty works it out from the life" },
          { label: FA_COL.residual, kind: "number", example: "2000.00", hint: "Empty uses the category's residual %" },
          {
            label: FA_COL.startDate,
            kind: "date",
            example: "2025-05-01",
            hint: "Empty follows Setup › Fixed Assets › Settings (default: the purchase date)",
          },
          {
            label: FA_COL.opening,
            kind: "number",
            example: "0",
            hint: "Depreciation already charged before this system (bringing in existing assets)",
          },
          { label: FA_COL.serial, maxLength: 100, example: "MR0HA3CD100123456" },
          { label: FA_COL.model, maxLength: 100, example: "Hilux 2.4 D-4D" },
          { label: FA_COL.registration, maxLength: 50, example: "LE21 ABC" },
          { label: FA_COL.remarks, maxLength: 2000, example: "" },
          { label: FA_COL.active, kind: "yesno", example: "Yes", hint: "Empty means Yes" },
        ],
      },
    ],
    tips: [
      "Set up categories (with their G/L accounts), locations and departments in Setup › Fixed Assets before importing.",
      "Rows with an Asset No. that already exists update that asset. Rows without an Asset No. are added as new assets.",
      "For an asset that already has posted depreciation, cost and depreciation settings are kept as they are.",
      "Purchases aren't posted to the G/L by the import, the same as adding an asset on screen.",
    ],
  };
}
