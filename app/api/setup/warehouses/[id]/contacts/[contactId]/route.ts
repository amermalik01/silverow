// app/api/setup/warehouses/[id]/contacts/[contactId]/route.ts
// Setup › Warehouses: change or delete a warehouse contact. Company admins only; the warehouse
// must belong to the signed-in company.

import { NextResponse } from "next/server";

import { authorize } from "@/lib/auth/authorize";
import { apiHandler } from "@/lib/utils/apiHandler";
import { getWarehouseById, deleteWarehouseContact, updateWarehouseContact } from "@/lib/services/warehouse.service";

type Context = { params: Promise<{ id: string; contactId: string }> };

const notFound = () => NextResponse.json({ success: false, message: "Warehouse not found" }, { status: 404 });

export async function PUT(req: Request, { params }: Context) {
  const auth = await authorize("admin");
  if (!auth.ok) return auth.response;
  return apiHandler(async () => {
    const { id: warehouseId, contactId } = await params;
    if (!(await getWarehouseById(warehouseId, auth.ctx.companyId))) return notFound();
    const updated = await updateWarehouseContact(contactId, warehouseId, await req.json());
    return NextResponse.json(updated);
  });
}

export async function DELETE(_req: Request, { params }: Context) {
  const auth = await authorize("admin");
  if (!auth.ok) return auth.response;
  return apiHandler(async () => {
    const { id: warehouseId, contactId } = await params;
    if (!(await getWarehouseById(warehouseId, auth.ctx.companyId))) return notFound();
    await deleteWarehouseContact(contactId, warehouseId);
    return NextResponse.json({ success: true });
  });
}
