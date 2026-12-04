// app/api/sales/sales-quotes/listing/route.ts

import { NextRequest, NextResponse } from "next/server";
import { getCompanyId } from "@/lib/auth/getCompanyId";
import { FetchParams } from "@/types/table";
import {
  SalesQuoteService,
  type SalesQuoteConversionFilter,
} from "@/lib/services/sales/sales-quote.service";

const CONVERSION_FILTERS: SalesQuoteConversionFilter[] = [
  "UNCONVERTED",
  "CONVERTED",
  "ALL",
];

export async function POST(req: NextRequest) {
  try {
    const companyId = await getCompanyId();

    if (!companyId) {
      return NextResponse.json(
        { success: false, error: "Unauthorized" },
        { status: 401 }
      );
    }

    const body: FetchParams & { conversionFilter?: string } = await req.json();
    const { conversionFilter: rawConversion, ...params } = body;

    // Default: only quotes that have not been converted to an order yet.
    const conversionFilter = CONVERSION_FILTERS.includes(
      rawConversion as SalesQuoteConversionFilter,
    )
      ? (rawConversion as SalesQuoteConversionFilter)
      : "UNCONVERTED";

    const result = await SalesQuoteService.listPaginated(
      companyId,
      params,
      conversionFilter,
    );

    return NextResponse.json({
      data: result.data,
      totalRecords: result.totalRecords,
    });
  } catch (err) {
    console.error("Sales quotes list error:", err);
    return NextResponse.json(
      { success: false, error: "Failed to load sales quotes" },
      { status: 500 }
    );
  }
}