// app/config/setupConfig.ts

type Field = {
  name: string;
  label?: string;
  type?: "text" | "select" | "number" | "hidden";
  required?: boolean;
  options?: { value: string; label: string }[];
};

type Column = {
  name: string;
  label: string;
  sortable?: boolean;
};

export type SetupConfig = {
  title: string;
  api: string;
  fields: Field[];
  columns: Column[];
  defaultValues?: Record<string, string | number>;
};

export const setupConfig = {
  purchasesSegments: {
    title: "Purchase Segments",
    api: "/api/setup/sales/segments?module=purchases",
    fields: [
      {
        name: "name",
        label: "Name",
        required: true,
      },
      {
        name: "module",
        type: "hidden",
      },
    ],
    columns: [
      {
        name: "name",
        label: "Name",
        sortable: true,
      },
    ],
    defaultValues: {
      module: "purchases",
    },
  } satisfies SetupConfig,

  purchasesClassification: {
    title: "Purchase Classification",
    api: "/api/setup/sales/classification?module=purchases",
    fields: [
      {
        name: "name",
        label: "Name",
        required: true,
      },
      {
        name: "module",
        type: "hidden",
      },
    ],
    columns: [
      {
        name: "name",
        label: "Name",
        sortable: true,
      },
    ],
    defaultValues: {
      module: "purchases",
    },
  } satisfies SetupConfig,

  purchasesSellingGroups: {
    title: "Purchase Selling Groups",
    api: "/api/setup/sales/selling_groups",
    fields: [
      {
        name: "name",
        label: "Name",
        required: true,
      },
    ],
    columns: [
      {
        name: "name",
        label: "Name",
        sortable: true,
      },
    ],
  } satisfies SetupConfig,

  purchasesPriceOfferMethod: {
    title: "Price Offer Method",
    api: "/api/setup/sales/price_offer_method?module=purchases",
    fields: [
      {
        name: "name",
        label: "Name",
        required: true,
      },
      {
        name: "module",
        type: "hidden",
      },
    ],
    columns: [
      {
        name: "name",
        label: "Name",
        sortable: true,
      },
    ],
    defaultValues: {
      module: "purchases",
    },
  } satisfies SetupConfig,

  purchasesPaymentTerms: {
    title: "Payment Terms",
    api: "/api/setup/sales/payment_terms?module=purchases",
    fields: [
      {
        name: "name",
        label: "Name",
        required: true,
      },
      {
        name: "days",
        label: "Days",
        type: "number",
        required: true,
      },
      {
        name: "module",
        type: "hidden",
      },
    ],
    columns: [
      {
        name: "name",
        label: "Name",
        sortable: true,
      },
      {
        name: "days",
        label: "Days",
        sortable: true,
      },
    ],
    defaultValues: {
      module: "purchases",
    },
  } satisfies SetupConfig,

  purchasesPaymentMethod: {
    title: "Payment Method",
    api: "/api/setup/sales/payment_method?module=purchases",
    fields: [
      {
        name: "name",
        label: "Name",
        required: true,
      },
      {
        name: "module",
        type: "hidden",
      },
    ],
    columns: [
      {
        name: "name",
        label: "Name",
        sortable: true,
      },
    ],
    defaultValues: {
      module: "purchases",
    },
  } satisfies SetupConfig,

  purchasesShipmentMethod: {
    title: "Shipment Method",
    api: "/api/setup/sales/shipment_method?module=purchases",
    fields: [
      {
        name: "name",
        label: "Name",
        required: true,
      },
      {
        name: "module",
        type: "hidden",
      },
    ],
    columns: [
      {
        name: "name",
        label: "Name",
        sortable: true,
      },
    ],
    defaultValues: {
      module: "purchases",
    },
  } satisfies SetupConfig,

  purchaseOrderStages: {
    title: "Purchase Order Stages",
    api: "/api/setup/sales/purchase_order_stages",
    fields: [
      { name: "name", label: "Stage Name", required: true, type: "text" },
    ],
    columns: [{ name: "name", label: "Stage Name", sortable: false }],
  } satisfies SetupConfig,

  debitNoteStages: {
    title: "Debit Note Stages",
    api: "/api/setup/sales/debit_note_stages",
    fields: [
      { name: "name", label: "Stage Name", required: true, type: "text" },
    ],
    columns: [{ name: "name", label: "Stage Name", sortable: false }],
  } satisfies SetupConfig,

  salesSegments: {
    title: "Sales Segments",
    api: "/api/setup/sales/segments?module=sales",
    fields: [
      {
        name: "name",
        label: "Name",
        required: true,
      },
      {
        name: "module",
        type: "hidden",
      },
    ],
    columns: [
      {
        name: "name",
        label: "Name",
        sortable: true,
      },
    ],
    defaultValues: {
      module: "sales",
    },
  } satisfies SetupConfig,

  salesTerritories: {
    title: "Sales Territories",
    api: "/api/setup/sales/territories",
    fields: [
      {
        name: "name",
        label: "Name",
        required: true,
      },
      {
        name: "module",
        type: "hidden",
      },
    ],
    columns: [
      {
        name: "name",
        label: "Name",
        sortable: true,
      },
    ],
    defaultValues: {
      module: "sales",
    },
  } satisfies SetupConfig,

  purchasesTerritories: {
    title: "Purchase Territories",
    api: "/api/setup/sales/territories?module=purchases",
    fields: [
      {
        name: "name",
        label: "Name",
        required: true,
      },
      {
        name: "module",
        type: "hidden",
      },
    ],
    columns: [
      {
        name: "name",
        label: "Name",
        sortable: true,
      },
    ],
    defaultValues: {
      module: "purchases",
    },
  } satisfies SetupConfig,

  salesBuyingGroups: {
    title: "Sales Buying Groups",
    api: "/api/setup/sales/buying_groups",
    fields: [
      {
        name: "name",
        label: "Name",
        required: true,
      },
    ],
    columns: [
      {
        name: "name",
        label: "Name",
        sortable: true,
      },
    ],
  } satisfies SetupConfig,

  salesCreditRating: {
    title: "Sales Credit Rating",
    api: "/api/setup/sales/credit_ratings",
    fields: [
      {
        name: "name",
        label: "Name",
        required: true,
      },
    ],
    columns: [
      {
        name: "name",
        label: "Name",
        sortable: true,
      },
    ],
  } satisfies SetupConfig,

  salesOwnershipType: {
    title: "Ownership Type",
    api: "/api/setup/sales/ownership_type",
    fields: [
      {
        name: "name",
        label: "Name",
        required: true,
      },
    ],
    columns: [
      {
        name: "name",
        label: "Name",
        sortable: true,
      },
    ],
  } satisfies SetupConfig,

  salesOrderSource: {
    title: "Sales Order Source",
    api: "/api/setup/sales/order_sources",
    fields: [
      {
        name: "name",
        label: "Name",
        required: true,
      },
    ],
    columns: [
      {
        name: "name",
        label: "Name",
        sortable: true,
      },
    ],
  } satisfies SetupConfig,

  salesSource: {
    title: "Sales Source of CRM",
    api: "/api/setup/sales/sources",
    fields: [
      {
        name: "name",
        label: "Name",
        required: true,
      },
    ],
    columns: [
      {
        name: "name",
        label: "Name",
        sortable: true,
      },
    ],
  } satisfies SetupConfig,

  salesType: {
    title: "Type",
    api: "/api/setup/sales/type",
    fields: [
      {
        name: "name",
        label: "Name",
        required: true,
      },
    ],
    columns: [
      {
        name: "name",
        label: "Name",
        sortable: true,
      },
    ],
  } satisfies SetupConfig,

  salesStatus: {
    title: "Status",
    api: "/api/setup/sales/status",
    fields: [
      {
        name: "name",
        label: "Name",
        required: true,
      },
    ],
    columns: [
      {
        name: "name",
        label: "Name",
        sortable: true,
      },
    ],
  } satisfies SetupConfig,

  salesClassification: {
    title: "Classification",
    api: "/api/setup/sales/classification",
    fields: [
      {
        name: "name",
        label: "Name",
        required: true,
      },
    ],
    columns: [
      {
        name: "name",
        label: "Name",
        sortable: true,
      },
    ],
  } satisfies SetupConfig,

  salesPriceOfferMethod: {
    title: "Price Offer Method",
    api: "/api/setup/sales/price_offer_method?module=sales",
    fields: [
      {
        name: "name",
        label: "Name",
        required: true,
      },
      {
        name: "module",
        type: "hidden",
      },
    ],
    columns: [
      {
        name: "name",
        label: "Name",
        sortable: true,
      },
    ],
    defaultValues: {
      module: "sales",
    },
  } satisfies SetupConfig,

  salesPaymentTerms: {
    title: "Payment Terms",
    api: "/api/setup/sales/payment_terms?module=sales",
    fields: [
      {
        name: "name",
        label: "Name",
        required: true,
      },
      {
        name: "days",
        label: "Days",
        type: "number",
        required: true,
      },
      {
        name: "module",
        type: "hidden",
      },
    ],
    columns: [
      {
        name: "name",
        label: "Name",
        sortable: true,
      },
      {
        name: "days",
        label: "Days",
        sortable: true,
      },
    ],
    defaultValues: {
      module: "sales",
    },
  } satisfies SetupConfig,

  salesPaymentMethod: {
    title: "Payment Method",
    api: "/api/setup/sales/payment_method?module=sales",
    fields: [
      {
        name: "name",
        label: "Name",
        required: true,
      },
      {
        name: "module",
        type: "hidden",
      },
    ],
    columns: [
      {
        name: "name",
        label: "Name",
        sortable: true,
      },
    ],
    defaultValues: {
      module: "sales",
    },
  } satisfies SetupConfig,

  salesShipmentMethod: {
    title: "Shipment Method",
    api: "/api/setup/sales/shipment_method?module=sales",
    fields: [
      {
        name: "name",
        label: "Name",
        required: true,
      },
      {
        name: "module",
        type: "hidden",
      },
    ],
    columns: [
      {
        name: "name",
        label: "Name",
        sortable: true,
      },
    ],
    defaultValues: {
      module: "sales",
    },
  } satisfies SetupConfig,

  salesOrderStages: {
    title: "Sales Order Stages",
    api: "/api/setup/sales/order_stages",
    fields: [
      { name: "name", label: "Stage Name", required: true, type: "text" },
    ],
    columns: [{ name: "name", label: "Stage Name", sortable: false }],
  } satisfies SetupConfig,

  creditNoteStages: {
    title: "Credit Note Stages",
    api: "/api/setup/sales/credit_note_stages",
    fields: [
      { name: "name", label: "Stage Name", required: true, type: "text" },
    ],
    columns: [{ name: "name", label: "Stage Name", sortable: false }],
  } satisfies SetupConfig,
  /* Setup › Energy (lists for the energy site form) */
  energyGsp: {
    title: "Grid Supply Points",
    api: "/api/setup/energy/gsp",
    fields: [{ name: "name", label: "Grid Supply Point", required: true }],
    columns: [{ name: "name", label: "Grid Supply Point", sortable: true }],
  } satisfies SetupConfig,

  energyGspCodes: {
    title: "GSP Codes",
    api: "/api/setup/energy/gsp_codes",
    fields: [{ name: "name", label: "GSP Code", required: true }],
    columns: [{ name: "name", label: "GSP Code", sortable: true }],
  } satisfies SetupConfig,

  energyOptimizers: {
    title: "Optimizers",
    api: "/api/setup/energy/optimizers",
    fields: [{ name: "name", label: "Optimizer", required: true }],
    columns: [{ name: "name", label: "Optimizer", sortable: true }],
  } satisfies SetupConfig,

  energyBessFunctions: {
    title: "BESS Functions",
    api: "/api/setup/energy/bess_functions",
    fields: [{ name: "name", label: "BESS Function", required: true }],
    columns: [{ name: "name", label: "BESS Function", sortable: true }],
  } satisfies SetupConfig,

  energyDno: {
    title: "Distribution Network Operators",
    api: "/api/setup/energy/dno",
    fields: [{ name: "name", label: "Distribution Network Operator", required: true }],
    columns: [{ name: "name", label: "Distribution Network Operator", sortable: true }],
  } satisfies SetupConfig,

  energySegments: {
    title: "Segments / Classifications",
    api: "/api/setup/energy/segments",
    fields: [{ name: "name", label: "Segment / Classification", required: true }],
    columns: [{ name: "name", label: "Segment / Classification", sortable: true }],
  } satisfies SetupConfig,

  energyLeaseTypes: {
    title: "Lease Site Types",
    api: "/api/setup/energy/lease_types",
    fields: [{ name: "name", label: "Lease Site Type", required: true }],
    columns: [{ name: "name", label: "Lease Site Type", sortable: true }],
  } satisfies SetupConfig,

  energyOccupationBasis: {
    title: "Bases of Occupation",
    api: "/api/setup/energy/occupation_basis",
    fields: [{ name: "name", label: "Basis of Occupation (Agreement)", required: true }],
    columns: [{ name: "name", label: "Basis of Occupation (Agreement)", sortable: true }],
  } satisfies SetupConfig,

  /* ---------------- Fixed Assets ---------------- */

  faLocations: {
    title: "Asset Locations",
    api: "/api/setup/fixed-assets/locations",
    fields: [
      { name: "code", label: "Code" },
      { name: "name", label: "Location", required: true },
    ],
    columns: [
      { name: "code", label: "Code", sortable: true },
      { name: "name", label: "Location", sortable: true },
    ],
  } satisfies SetupConfig,

  faDepartments: {
    title: "Asset Departments",
    api: "/api/setup/fixed-assets/departments",
    fields: [
      { name: "code", label: "Code" },
      { name: "name", label: "Department", required: true },
    ],
    columns: [
      { name: "code", label: "Code", sortable: true },
      { name: "name", label: "Department", sortable: true },
    ],
  } satisfies SetupConfig,
};
