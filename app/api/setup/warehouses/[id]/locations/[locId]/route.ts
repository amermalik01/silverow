// app/api/setup/warehouses/[id]/locations/[locId]/route.ts
// Setup › Warehouses: change or delete a warehouse location. Company admins only; the warehouse
// must belong to the signed-in company.

import { NextResponse } from "next/server";

import { authorize } from "@/lib/auth/authorize";
import { apiHandler } from "@/lib/utils/apiHandler";
import { locationSchema } from "@/lib/validations/location.schema";
import { getWarehouseById, deleteWarehouseLocation, updateWarehouseLocation } from "@/lib/services/warehouse.service";

type Context = { params: Promise<{ id: string; locId: string }> };

const notFound = () => NextResponse.json({ success: false, message: "Warehouse not found" }, { status: 404 });

export async function PUT(req: Request, { params }: Context) {
  const auth = await authorize("admin");
  if (!auth.ok) return auth.response;
  return apiHandler(async () => {
    const { id: warehouseId, locId } = await params;
    if (!(await getWarehouseById(warehouseId, auth.ctx.companyId))) return notFound();
    const updated = await updateWarehouseLocation(locId, warehouseId, locationSchema.partial().parse(await req.json()));
    return NextResponse.json(updated);
  });
}

export async function DELETE(_req: Request, { params }: Context) {
  const auth = await authorize("admin");
  if (!auth.ok) return auth.response;
  return apiHandler(async () => {
    const { id: warehouseId, locId } = await params;
    if (!(await getWarehouseById(warehouseId, auth.ctx.companyId))) return notFound();
    await deleteWarehouseLocation(locId, warehouseId);
    return NextResponse.json({ success: true });
  });
}
