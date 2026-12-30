// app/api/inventory/items/[id]/uoms/[uomId]/route.ts

import { NextRequest, NextResponse } from "next/server";
import { withItemPermission } from "@/lib/services/inventory/item-access";

import { pool } from "@/lib/db";

import { getServerSession } from "next-auth";

import { authOptions } from "@/lib/auth";

type Params = {
  params: Promise<{
    id: string;
    uomId: string;
  }>;
};

async function handlePUT(
  req: NextRequest,
  { params }: Params,
) {
  const client = await pool.connect();

  try {
    const session =
      await getServerSession(authOptions);

    if (!session) {
      return NextResponse.json(
        { error: "Unauthorized" },
        { status: 401 },
      );
    }

    const body = await req.json();

    const { id, uomId } =
      await params;

    await client.query("BEGIN");

    // The item must be the signed-in company's
    const owned = await client.query(
      `SELECT 1 FROM items WHERE id::text = $1 AND company_id = $2`,
      [id, session.user.company_id],
    );
    if (!owned.rows.length) {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: "Item not found" }, { status: 404 });
    }

    /*
      ONLY ONE BASE UOM
    */

    if (body.is_base === true) {
      await client.query(
        `
          UPDATE item_uoms
          SET is_base = FALSE
          WHERE item_id = $1
            AND id <> $2
        `,
        [id, uomId],
      );
    }

    const result =
      await client.query(
        `
          UPDATE item_uoms

          SET
            uom_id = $1,

            is_base = $2,

            conversion_factor = $3,

            barcode = $4,

            weight = $5,

            volume = $6

          WHERE id = $7 AND item_id::text = $8

          RETURNING *
        `,
        [
          body.uom_id,

          body.is_base,

          body.conversion_factor,

          body.barcode || null,

          body.weight || null,

          body.volume || null,

          uomId,

          id,
        ],
      );

    await client.query("COMMIT");

    return NextResponse.json(
      result.rows[0],
    );
  } catch (err) {
    await client.query("ROLLBACK");

    console.error(err);

    return NextResponse.json(
      {
        error:
          "Failed to update item UOM",
      },
      {
        status: 500,
      },
    );
  } finally {
    client.release();
  }
}

async function handleDELETE(
  _req: Request,
  { params }: Params,
) {
  try {
    const session =
      await getServerSession(authOptions);

    if (!session) {
      return NextResponse.json(
        { error: "Unauthorized" },
        { status: 401 },
      );
    }

    const { id, uomId } =
      await params;

    // Only a unit of an item of the signed-in company
    await pool.query(
      `
        DELETE FROM item_uoms u
         USING items i
        WHERE u.id::text = $1
          AND u.item_id = i.id
          AND i.id::text = $2
          AND i.company_id = $3
      `,
      [uomId, id, session.user.company_id],
    );

    return NextResponse.json({
      success: true,
    });
  } catch (err) {
    console.error(err);

    return NextResponse.json(
      {
        error:
          "Failed to delete item UOM",
      },
      {
        status: 500,
      },
    );
  }
}

// Role permissions (Setup › Roles › Items), see lib/services/inventory/item-access.ts
export const PUT = withItemPermission("edit", handlePUT);
export const DELETE = withItemPermission("edit", handleDELETE);
