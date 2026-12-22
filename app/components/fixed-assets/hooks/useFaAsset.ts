// app/components/fixed-assets/hooks/useFaAsset.ts
// Loads one asset (Transfer / Disposal screens), the company currency and next-number previews.

"use client";

import { useCallback, useEffect, useState } from "react";

import type { FaAsset } from "@/types/fixed-asset";
import { faFetch } from "../faUi";

export function useFaAsset(assetId: string) {
  const [asset, setAsset] = useState<FaAsset | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const reload = useCallback(async () => {
    if (!assetId) {
      setAsset(null);
      return;
    }
    setLoading(true);
    setError("");
    try {
      const res = await faFetch<{ data: FaAsset }>(`/api/fixed-assets/assets/${assetId}`);
      setAsset(res.data);
    } catch (e) {
      setAsset(null);
      setError(e instanceof Error ? e.message : "Could not load the asset.");
    } finally {
      setLoading(false);
    }
  }, [assetId]);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { asset, loading, error, reload };
}

export function useFaCurrency() {
  const [currency, setCurrency] = useState("GBP");
  useEffect(() => {
    faFetch<{ data: { currencyCode: string } }>("/api/fixed-assets/assets")
      .then((r) => setCurrency(r.data.currencyCode || "GBP"))
      .catch(() => undefined);
  }, []);
  return currency;
}

export function useNextNumber(series: "asset" | "transfer" | "disposal" | "depreciation" | "revaluation") {
  const [preview, setPreview] = useState("");
  const reload = useCallback(() => {
    faFetch<{ data: { preview: string } }>(`/api/fixed-assets/assets/next-number?series=${series}`)
      .then((r) => setPreview(r.data.preview))
      .catch(() => setPreview(""));
  }, [series]);
  useEffect(() => {
    reload();
  }, [reload]);
  return { preview, reload };
}
