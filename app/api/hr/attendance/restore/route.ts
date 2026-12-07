// app/api/hr/attendance/restore/route.ts
// Undo / redo. Takes a mark away (it's kept, voided, and can come back) or puts
// records back to an earlier state. Taking away / bringing back needs
// hr_attendance.create; changing a live record needs hr_attendance.edit.

import { NextResponse } from "next/server";

import { authorize, withPermission, type AuthContext } from "@/lib/auth/authorize";
import { AttendanceService } from "@/lib/services/hr/attendance.service";
import { attendanceRestoreSchema } from "@/lib/validations/hr/attendance.schema";
import type { PermissionScope } from "@/types/rbac";

import { attendanceErrorResponse } from "../_shared";

const BREADTH: Record<PermissionScope, number> = { own: 0, department: 1, company: 2 };

export const POST = withPermission("hr_attendance.view", async (req, _context: unknown, auth) => {
  try {
    const input = attendanceRestoreSchema.parse(await req.json());

    const [create, edit] = await Promise.all([
      authorize("hr_attendance.create"),
      authorize("hr_attendance.edit"),
    ]);

    if (!create.ok && !edit.ok) {
      return NextResponse.json({ error: "You do not have permission to do this" }, { status: 403 });
    }

    // Act with the narrower of the two reaches, so undo never widens what someone can touch.
    const granted = [create, edit].flatMap((r) => (r.ok ? [r.ctx] : []));
    const ctx: AuthContext = granted.reduce((a, b) => (BREADTH[b.scope] < BREADTH[a.scope] ? b : a), granted[0] ?? auth);

    const data = await AttendanceService.restore(ctx, { create: create.ok, edit: edit.ok }, input);

    return NextResponse.json({ data });
  } catch (err) {
    return attendanceErrorResponse(err, "Could not undo that");
  }
});
