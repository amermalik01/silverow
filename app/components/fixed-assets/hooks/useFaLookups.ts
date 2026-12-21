// app/components/fixed-assets/hooks/useFaLookups.ts
// Categories, locations and departments for the Fixed Assets filters and forms.

"use client";

import { useCallback, useEffect, useState } from "react";

import type { FaCategory, FaListItem } from "@/types/fixed-asset";

export function useFaLookups() {
  const [categories, setCategories] = useState<FaCategory[]>([]);
  const [locations, setLocations] = useState<FaListItem[]>([]);
  const [departments, setDepartments] = useState<FaListItem[]>([]);
  const [loading, setLoading] = useState(true);

  const reload = useCallback(async () => {
    setLoading(true);
    const get = async <T,>(url: string): Promise<T[]> => {
      try {
        const res = await fetch(url, { cache: "no-store" });
        if (!res.ok) return [];
        const body: unknown = await res.json();
        return Array.isArray(body) ? (body as T[]) : [];
      } catch {
        return [];
      }
    };
    const [c, l, d] = await Promise.all([
      get<FaCategory>("/api/setup/fixed-assets/categories"),
      get<FaListItem>("/api/setup/fixed-assets/locations"),
      get<FaListItem>("/api/setup/fixed-assets/departments"),
    ]);
    setCategories(c);
    setLocations(l);
    setDepartments(d);
    setLoading(false);
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { categories, setCategories, locations, setLocations, departments, setDepartments, loading, reload };
}
