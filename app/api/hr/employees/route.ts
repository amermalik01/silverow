// app/api/hr/employees/route.ts

import { NextRequest, NextResponse } from "next/server";
import { guard } from "@/lib/auth/authorize";
import { getCompanyId } from "@/lib/auth/getCompanyId";
import { EmployeeService } from "@/lib/services/hr/employee.service";
import { employeeLoginSchema } from "@/lib/validations/user.schema";
import { employeeBenefitListSchema } from "@/lib/validations/hr/employee-benefit.schema";

export async function GET(req: NextRequest) {
  // Role-permission check (company super admins always pass).
  const denied = await guard("employees.view");
  if (denied) return denied;

  try {
    const companyId = await getCompanyId();
    if (!companyId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const search = searchParams.get("search") || "";
    const status = searchParams.get("status") || "";
    const departmentId = searchParams.get("departmentId") || "";
    const page = parseInt(searchParams.get("page") || "1", 10);
    const limit = parseInt(searchParams.get("limit") || "10", 10);

    const result = await EmployeeService.list(companyId, {
      search,
      status,
      departmentId,
      page,
      limit,
    });

    return NextResponse.json(result);
  } catch (err) {
    console.error(err);
    return NextResponse.json(
      { error: "Failed to load employees" },
      { status: 500 },
    );
  }
}

export async function POST(req: NextRequest) {
  // Role-permission check (company super admins always pass).
  const denied = await guard("employees.create");
  if (denied) return denied;

  try {
    const companyId = await getCompanyId();
    if (!companyId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await req.json();

    // "Give this employee a login": needs the right to create logins too.
    let login = null;
    if (body?.access?.enable_login) {
      const noLoginRight = await guard("hr_roles.create");
      if (noLoginRight) return noLoginRight;

      const parsed = employeeLoginSchema.safeParse(body.access);
      if (!parsed.success) {
        return NextResponse.json(
          { error: parsed.error.issues[0]?.message ?? "Invalid login details" },
          { status: 400 },
        );
      }
      login = parsed.data;
    }

    // Benefits added on the Benefits tab before the employee existed.
    const benefits = employeeBenefitListSchema.safeParse(body?.benefits ?? []);
    if (!benefits.success) {
      return NextResponse.json(
        { error: benefits.error.issues[0]?.message ?? "Check the benefits" },
        { status: 400 },
      );
    }

    const result = await EmployeeService.create(
      companyId,
      { ...body, access: undefined, benefits: undefined },
      login,
      benefits.data,
    );
    return NextResponse.json(result);
  } catch (err) {
    console.error(err);
    return NextResponse.json(
      {
        error: err instanceof Error ? err.message : "Failed to create employee",
      },
      { status: 400 }, // Use 400 for structural payload validation errors
    );
  }
}

/* import { NextRequest, NextResponse } from "next/server";

import { getCompanyId } from "@/lib/auth/getCompanyId";

import { EmployeeService } from "@/lib/services/hr/employee.service";

export async function GET(req: NextRequest) {
  try {
    const companyId = await getCompanyId();

    if (!companyId) {
      return NextResponse.json(
        {
          error: "Unauthorized",
        },
        {
          status: 401,
        },
      );
    }

    const { searchParams } = new URL(req.url);

    const search = searchParams.get("search") || "";

    const status = searchParams.get("status") || "";

    const data = await EmployeeService.list(companyId, {
      search,
      status,
    });

    return NextResponse.json({
      data,
    });
  } catch (err) {
    console.error(err);

    return NextResponse.json(
      {
        error: "Failed to load employees",
      },
      {
        status: 500,
      },
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const companyId = await getCompanyId();

    if (!companyId) {
      return NextResponse.json(
        {
          error: "Unauthorized",
        },
        {
          status: 401,
        },
      );
    }

    const body = await req.json();

    const result = await EmployeeService.create(companyId, body);

    return NextResponse.json(result);
  } catch (err) {
    console.error(err);

    return NextResponse.json(
      {
        error: err instanceof Error ? err.message : "Failed to create employee",
      },
      {
        status: 500,
      },
    );
  }
}
 */
