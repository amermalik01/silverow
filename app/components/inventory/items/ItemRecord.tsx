// app/components/inventory/items/ItemRecord.tsx

"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "@iconify/react";
import { useLoader } from "@/app/context/LoaderContext";
import { usePermissions } from "@/lib/hooks/usePermissions";

import ItemDetailHeader from "./ItemDetailHeader";
import GeneralTab from "./tabs/GeneralTab";
import PurchaseTab from "./tabs/PurchaseTab";
import SalesTab from "./tabs/SalesTab";
import PriceOffersTab, {
  ItemPriceOfferDraft,
} from "../../parties/tabs/PriceOffersTab";
import MarginAnalysisTab from "./tabs/MarginAnalysisTab";
import WarehouseTab from "./tabs/WarehouseTab";
import ItemActivityTab from "./tabs/ItemActivityTab";

import {
  ItemFormData,
  ItemLookupOption,
  ItemWarehouseDraft,
  InventoryCostingMethod,
  ItemTrackingType,
} from "@/types/inventory";
import Breadcrumbs from "../../layout/shared/breadcrumb/BreadcrumbComp";
import { toast } from "sonner";
import WarehouseStockTab from "./tabs/WarehouseStockTab";

type Props = {
  id: string;
  slug: string;
  isReadonly?: boolean;
};

const defaultItemForm: ItemFormData = {
  item_code: "",
  barcode: "",
  name: "",
  description: "",
  item_type: 1,
  status: 1,
  category_id: "",
  brand_id: "",
  base_uom_id: "",
  purchase_uom_id: "",
  sales_uom_id: "",
  stock_tracking: true,
  reorder_qty: "",
  net_weight: "",
  gross_weight: "",

  height: "",
  width: "",
  length: "",

  standard_sales_price: "",
  standard_cost: "",
  // costing_method: 1,
  costing_method: "FIFO",
  tracking_type: "NONE",

  inventory_posting_group_id: "",
  inventory_gl_id: "",
  cogs_gl_id: "",
  sales_gl_id: "",
  purchase_gl_id: "",
};

export default function ItemRecord({
  id,
  slug,
  isReadonly: isReadonlyIn = false,
}: Props) {
  const router = useRouter();
  /* Role permissions: without Items → Edit (Add for a new item) the record opens read-only */
  const { ready: permissionsReady, can } = usePermissions();
  const isReadonlyProp = isReadonlyIn || (permissionsReady && !can(id ? "product.edit" : "product.create"));
  const { show, hide } = useLoader();

  const [activeTab, setActiveTab] = useState("general");
  // const [isEditing, setIsEditing] = useState(false);
  const [isEditing, setIsEditing] = useState(!id);

  const [costingMethod, setCostingMethod] =
    useState<InventoryCostingMethod>("FIFO");

  const [item, setItem] = useState<ItemFormData>(defaultItemForm);
  const [autoCode, setAutoCode] = useState<boolean>(true);

  // Lookups state
  const [categories, setCategories] = useState<ItemLookupOption[]>([]);
  const [brands, setBrands] = useState<ItemLookupOption[]>([]);
  const [uoms, setUoms] = useState<ItemLookupOption[]>([]);
  const [baseCurrencyId, setBaseCurrencyId] = useState<string>("");

  // const effectiveReadonly = isReadonlyProp || !isEditing;
  const effectiveReadonly = isReadonlyProp || (!!id && !isEditing);

  const [vatProductGroups, setVatProductGroups] = useState<ItemLookupOption[]>(
    [],
  );

  // Stock summary metrics (Matching Legacy UI Header)
  const [stockMetrics, setStockMetrics] = useState({
    onRouteStock: 0,
    totalStock: 0,
    availableStock: 0,
    allocatedStock: 0,
  });

  // 1. Add state for warehouses
  const [warehouses, setWarehouses] = useState<ItemWarehouseDraft[]>([]);

  // Price Offers state for this item
  const [priceOffers, setPriceOffers] = useState<ItemPriceOfferDraft[]>([]);

  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  /* Snapshot taken when editing starts, restored on Cancel */
  const [snapshot, setSnapshot] = useState<{
    item: ItemFormData;
    warehouses: ItemWarehouseDraft[];
    priceOffers: ItemPriceOfferDraft[];
    autoCode: boolean;
  } | null>(null);

  const startEditing = () => {
    if (isEditing || isReadonlyProp) return;
    setSnapshot({
      item: structuredClone(item),
      warehouses: structuredClone(warehouses),
      priceOffers: structuredClone(priceOffers),
      autoCode,
    });
    setIsEditing(true);
  };

  useEffect(() => {
    const loadInitialData = async () => {
      show("Loading item details...");

      try {
        // Always fetch lookups
        const [catRes, brandRes, uomRes, vatRes, setupRes, currencyRes] =
          await Promise.all([
            fetch("/api/setup/inventory/categories"),
            fetch("/api/setup/inventory/brands"),
            fetch("/api/setup/inventory/uoms"),
            fetch("/api/setup/vat-product-posting-groups"),
            fetch("/api/setup/posting/inventory-system"),
            fetch("/api/setup/general/company/currencies/base"),
          ]);

        if (catRes.ok) setCategories(await catRes.json());
        if (brandRes.ok) setBrands(await brandRes.json());
        if (uomRes.ok) setUoms(await uomRes.json());

        if (currencyRes.ok) {
          const curData = await currencyRes.json();
          if (curData?.id) setBaseCurrencyId(curData.id);
        }

        if (setupRes.ok) {
          const setupData = await setupRes.json();
          const validMethods: InventoryCostingMethod[] = [
            "FIFO",
            "LIFO",
            "WEIGHTED_AVERAGE",
            "STANDARD",
          ];

          if (validMethods.includes(setupData.costing_method)) {
            setCostingMethod(setupData.costing_method);
          }
        }

        let fetchedVatGroups: ItemLookupOption[] = [];
        if (vatRes.ok) {
          fetchedVatGroups = await vatRes.json();
          setVatProductGroups(fetchedVatGroups);
        }

        const standardVatGroup = fetchedVatGroups.find(
          (g) => g.name.toLowerCase() === "standard",
        );

        // New Item
        if (!id) {
          if (standardVatGroup) {
            setItem((prev) => ({
              ...prev,
              vat_product_group_id: standardVatGroup.id,
            }));
          }

          return;
        }

        // Fetch Item Record & Price Offers in parallel if editing existing item
        const [itemRes, offersRes] = await Promise.all([
          fetch(`/api/inventory/items/${id}`),
          fetch(`/api/inventory/items/${id}/price-offers`),
        ]);

        if (itemRes.ok) {
          const result = await itemRes.json();

          const itemData = result.item || result;
          const warehouseData = result.warehouses || [];

          setItem({
            id: itemData.id,
            item_code: itemData.item_code || "",
            barcode: itemData.barcode || "",
            name: itemData.name || "",
            description: itemData.description || "",
            item_type: itemData.item_type || 1,
            status: itemData.status ?? 1,
            category_id: itemData.category_id || "",
            brand_id: itemData.brand_id || "",
            base_uom_id: itemData.base_uom_id || "",
            purchase_uom_id:
              itemData.purchase_uom_id || itemData.base_uom_id || "",
            sales_uom_id: itemData.sales_uom_id || itemData.base_uom_id || "",
            stock_tracking: itemData.stock_tracking ?? true,
            reorder_qty: itemData.reorder_qty?.toString() || "",
            net_weight: itemData.net_weight?.toString() || "",
            gross_weight: itemData.gross_weight?.toString() || "",

            height: itemData.height?.toString() || "",
            width: itemData.width?.toString() || "",
            length: itemData.length?.toString() || "",

            standard_sales_price:
              itemData.standard_sales_price?.toString() || "",
            minimum_sales_price: itemData.minimum_sales_price?.toString() || "",
            standard_cost: itemData.standard_cost?.toString() || "",
            standard_purchase_price:
              itemData.standard_purchase_price?.toString() || "",
            min_purchase_qty: itemData.min_purchase_qty?.toString() || "1",
            max_purchase_qty: itemData.max_purchase_qty?.toString() || "100",

            // costing_method: itemData.costing_method || 1,

            costing_method: ([
              "FIFO",
              "LIFO",
              "WEIGHTED_AVERAGE",
              "STANDARD",
            ].includes(itemData.costing_method)
              ? itemData.costing_method
              : "FIFO") as InventoryCostingMethod,

            tracking_type: (["NONE", "BATCH", "SERIAL", "BATCH_SERIAL"].includes(itemData.tracking_type)
              ? itemData.tracking_type
              : "NONE") as ItemTrackingType,

            // If no VAT group exists on item, default to "Standard"
            vat_product_group_id:
              itemData.vat_product_group_id || standardVatGroup?.id || "",
            inventory_posting_group_id:
              itemData.inventory_posting_group_id || "",
            inventory_gl_id: itemData.inventory_gl_id || "",
            cogs_gl_id: itemData.cogs_gl_id || "",
            sales_gl_id: itemData.sales_gl_id || "",
            purchase_gl_id: itemData.purchase_gl_id || "",
          });

          if (itemData.item_code) setAutoCode(false);
          if (itemData.stock_metrics) setStockMetrics(itemData.stock_metrics);
          if (Array.isArray(warehouseData)) setWarehouses(warehouseData);
        }

        if (offersRes.ok) {
          const offerData = await offersRes.json();
          if (offerData && Array.isArray(offerData.priceOffers)) {
            setPriceOffers(
              offerData.priceOffers.map((o: ItemPriceOfferDraft) => ({
                id: o.id || o.price_list_id,
                price_list_item_id: o.price_list_item_id,
                name: o.name || "Custom Price List", // o.price_list_name ||
                list_type: o.list_type || "SALES",
                party_id: o.party_id || null,
                party_name: o.party_name || "General / Global List",
                party_type: o.party_type || "customer",
                start_date:
                  o.start_date || new Date().toISOString().split("T")[0],
                end_date:
                  o.end_date ||
                  new Date(Date.now() + 365 * 24 * 60 * 60 * 1000)
                    .toISOString()
                    .split("T")[0],
                currency_id: o.currency_id || baseCurrencyId,
                offer_method: o.offer_method || "Fixed Price",
                standard_price: o.standard_price || 0,
                offered_price: o.offered_price || 0,
                min_order_qty: o.min_order_qty || 1,
                max_order_qty: o.max_order_qty || 100,
                has_volume_discount: !!o.has_volume_discount,
                volume_discounts: o.volume_discounts || [],
              })),
            );
          }
        }
      } catch (err) {
        console.error("Failed to load item record context", err);
      } finally {
        hide();
      }
    };

    loadInitialData();
  }, [id]);

  

  useEffect(() => {
    if (!id) return;

    const controller = new AbortController();

    const loadStockMetrics = async () => {
      try {
        const res = await fetch(`/api/inventory/items/${id}/stock-summary`, {
          cache: "no-store",
          signal: controller.signal,
        });

        if (!res.ok) {
          throw new Error("Failed to load stock summary");
        }

        const result = await res.json();

        const summary = result.summary;

        if (!summary) return;

        setStockMetrics((prev) => ({
          ...prev,
          totalStock: Number(summary.totalPhysical ?? 0),
          allocatedStock: Number(summary.totalReserved ?? 0),
          availableStock: Number(summary.totalAvailable ?? 0),
        }));
      } catch (error: unknown) {
        if (error instanceof Error && error.name === "AbortError") {
          return;
        }

        console.error("Failed to load item stock metrics:", error);
      }
    };

    loadStockMetrics();

    return () => {
      controller.abort();
    };
  }, [id]);

  const validateForm = (): boolean => {
    const errors: Record<string, string> = {};

    if (!item.name?.trim()) {
      errors["general.name"] = "Item name is required";
    }
    if (!item.base_uom_id) {
      errors["general.base_uom_id"] = "Base Unit of Measure is required";
    }
    if (!autoCode && !item.item_code?.trim()) {
      errors["general.item_code"] =
        "Item code is required when auto-generation is disabled";
    }

    setFormErrors(errors);

    if (Object.keys(errors).length > 0) {
      if (Object.keys(errors).some((k) => k.startsWith("general."))) {
        setActiveTab("general");
      }
      return false;
    }
    return true;
  };

  const handleCancelEdit = () => {
    setFormErrors({});

    if (!id) {
      router.back();
      return;
    }

    if (snapshot) {
      setItem(snapshot.item);
      setWarehouses(snapshot.warehouses);
      setPriceOffers(snapshot.priceOffers);
      setAutoCode(snapshot.autoCode);
      setSnapshot(null);
    }
    setIsEditing(false);
  };

  const handleSave = async () => {
    if (!validateForm()) return;

    try {
      setSaving(true);

      const payload = {
        item: {
          ...item,
          item_code: autoCode ? "" : item.item_code,
          category_id: item.category_id || null,
          brand_id: item.brand_id || null,
          purchase_uom_id: item.purchase_uom_id || null,
          sales_uom_id: item.sales_uom_id || null,
          reorder_qty: item.reorder_qty || null,
          net_weight: item.net_weight || null,
          gross_weight: item.gross_weight || null,

          height: item.height || null,
          width: item.width || null,
          length: item.length || null,

          standard_sales_price: item.standard_sales_price || null,
          minimum_sales_price: item.minimum_sales_price || null,
          standard_cost: item.standard_cost || null,
          standard_purchase_price: item.standard_purchase_price || null,
          min_purchase_qty: item.min_purchase_qty || null,
          max_purchase_qty: item.max_purchase_qty || null,

          // GL Accounting & Posting Group mappings
          vat_product_group_id: item.vat_product_group_id || null,
          inventory_posting_group_id: item.inventory_posting_group_id || null,
          inventory_gl_id: item.inventory_gl_id || null,
          cogs_gl_id: item.cogs_gl_id || null,
          sales_gl_id: item.sales_gl_id || null,
          purchase_gl_id: item.purchase_gl_id || null,

          tracking_type: Number(item.item_type) === 2 ? "NONE" : item.tracking_type || "NONE",
        },
        warehouses,
        priceOffers,
      };

      const res = await fetch(`/api/inventory/items${id ? `/${id}` : ""}`, {
        method: id ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const result = await res.json().catch(() => ({}));

      if (!res.ok) {
        throw new Error(result.error || "Failed to save item details.");
      }

      /* New item: open its record page */
      const newId = result?.id || result?.item?.id;
      if (!id && newId) {
        toast.success("Item created successfully! ✅");
        router.replace(`/${slug}/inventory/items/${newId}`);
        return;
      }

      // router.push(`/${slug}/inventory/items`);
      // Clear errors, exit edit mode & notify user
      setFormErrors({});
      setSnapshot(null);
      setIsEditing(false);
      toast.success("Record saved successfully! ✅");
    } catch (err) {
      if (err instanceof Error) {
        setFormErrors({ global: err.message });
        toast.error(err.message);
      }
    } finally {
      setSaving(false);
    }
  };

  /* "activities" is opened from the header Activity link, not the tab bar */
  const tabs = [
    { key: "general", label: "General", icon: "tabler:box" },
    { key: "purchase", label: "Purchase", icon: "tabler:shopping-cart" },
    { key: "sales", label: "Sales", icon: "tabler:receipt" },
    { key: "warehouse", label: "Warehouse & Cost", icon: "tabler:building-warehouse" },
  ];

  const errorKeyTab = (key: string) =>
    key.startsWith("warehouses.") ? "warehouse" : key.split(".")[0];

  return (
    <div className="space-y-6">
      <Breadcrumbs
        items={[
          {
            label: "Items",
            href: `/${slug}/inventory/items`,
          },
          { label: item.item_code || (id ? "" : "New Item") },
        ]}
      />

      <ItemDetailHeader
        item={item}
        metrics={stockMetrics}
        onItemUpdated={(updated) => {
          setItem((prev) => ({ ...prev, ...updated }));
        }}
        categoryName={categories.find((c) => c.id === item.category_id)?.name}
        canEdit={!isReadonlyProp}
        isEditing={!isReadonlyProp && isEditing}
        saving={saving}
        onEdit={startEditing}
        onSave={() => void handleSave()}
        onCancelEdit={handleCancelEdit}
        onClose={() => router.back()}
        onNameChange={(value) => setItem((prev) => ({ ...prev, name: value }))}
        nameError={formErrors["general.name"]}
        onOpenActivities={id ? () => setActiveTab("activities") : undefined}
        activityActive={activeTab === "activities"}
      />

      <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-2xl shadow-sm p-6">
        {Object.keys(formErrors).length > 0 && (
          <div className="mb-4 p-4 text-xs bg-red-50 border border-red-200 text-red-700 rounded-lg dark:bg-red-950/30 dark:text-red-400 dark:border-red-900">
            <p className="font-semibold mb-1">
              Please fix the following before saving:
            </p>
            <ul className="list-disc pl-5 space-y-0.5">
              {Object.entries(formErrors).map(([key, msg]) => (
                <li key={key}>{msg}</li>
              ))}
            </ul>
          </div>
        )}

        <div className="flex gap-1 border-b border-slate-200 dark:border-slate-800 pb-px flex-wrap">
          {tabs.map((tab) => {
            const hasError = Object.keys(formErrors).some(
              (k) => errorKeyTab(k) === tab.key,
            );
            const active = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setActiveTab(tab.key)}
                className={`px-4 py-2.5 text-xs font-medium transition-all border-b-2 -mb-px flex items-center gap-1.5 ${
                  active
                    ? "border-emerald-600 text-emerald-600 font-semibold"
                    : "border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                }`}
              >
                <Icon
                  icon={tab.icon}
                  className={`h-4 w-4 ${active ? "text-emerald-600" : "text-slate-400"}`}
                />
                {tab.label}
                {hasError && (
                  <span className="w-2 h-2 bg-red-500 rounded-full animate-pulse" />
                )}
              </button>
            );
          })}
        </div>

        <div className="py-2 pt-6">
          {activeTab === "general" && (
            <GeneralTab
              item={item}
              setItem={setItem}
              categories={categories}
              setCategories={setCategories}
              brands={brands}
              setBrands={setBrands}
              uoms={uoms}
              setUoms={setUoms}
              vatProductGroups={vatProductGroups}
              autoCode={autoCode}
              setAutoCode={setAutoCode}
              errors={formErrors}
              isReadonly={isReadonlyProp}
              effectiveReadonly={effectiveReadonly}
              trackingLocked={Boolean(id) && Number(stockMetrics.totalStock || 0) > 0}
            />
          )}
          {/* Purchase tab: purchase settings + supplier price offers below */}
          {activeTab === "purchase" && (
            <div className="space-y-4">
              <PurchaseTab
                item={item}
                setItem={setItem}
                uoms={uoms}
                costingMethod={costingMethod}
                isReadonly={effectiveReadonly}
              />
              <PriceOffersTab
                section="purchase"
                itemId={id}
                baseCurrencyId={baseCurrencyId}
                isReadonly={effectiveReadonly}
                priceOffers={priceOffers}
                setPriceOffers={setPriceOffers}
                onRequestEdit={startEditing}
              />
            </div>
          )}

          {/* Sales tab: sales pricing + customer price offers below */}
          {activeTab === "sales" && (
            <div className="space-y-4">
              <SalesTab
                item={item}
                setItem={setItem}
                uoms={uoms}
                isReadonly={effectiveReadonly}
              />
              <PriceOffersTab
                section="sales"
                itemId={id}
                baseCurrencyId={baseCurrencyId}
                isReadonly={effectiveReadonly}
                priceOffers={priceOffers}
                setPriceOffers={setPriceOffers}
                onRequestEdit={startEditing}
              />
            </div>
          )}

          {activeTab === "warehouse" && (
            <WarehouseTab
              warehouses={warehouses}
              setWarehouses={setWarehouses}
              errors={formErrors}
              isReadonly={effectiveReadonly}
            />
          )}

          {activeTab === "warehouse_activities" && <WarehouseStockTab itemId={id} />}
          {activeTab === "activities" && id && <ItemActivityTab itemId={id} />}
        </div>
      </div>
    </div>
  );
}

/*
{ key: "accounting", label: "Accounting GL" },
{ key: "attributes", label: "Attributes" },
 
{activeTab === "accounting" && (
  <AccountingTab
    item={item}
    setItem={setItem}
    isReadonly={isReadonly}
  />
)} 
{activeTab === "attributes" && (
  <AttributesTab itemId={id} isReadonly={isReadonly} />
)}
import { Icon } from "@iconify/react";
import AccountingTab from "./tabs/AccountingTab";
import AttributesTab from "./tabs/AttributesTab";

<div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-white dark:bg-slate-900 border dark:border-slate-800 rounded-xl p-4 shadow-sm">
  <h1 className="text-2xl font-bold px-4 capitalize">Item</h1>

  {item.item_code && (
    <div className="bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-400 px-2 py-1 rounded text-md font-bold border border-emerald-200 dark:border-emerald-900">
      Item No. &nbsp;{item.item_code}
    </div>
  )}
</div> */
