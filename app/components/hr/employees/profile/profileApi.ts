// app/components/hr/employees/profile/profileApi.ts
//
// Calls for the employee profile tabs. They answer { data } / { error } like the rest of HR;
// a missing endpoint is reported plainly instead of as a JSON parse error.

export class ProfileApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
  ) {
    super(message);
  }
}

async function read<T>(res: Response, fallback: string): Promise<T> {
  const text = await res.text();
  let json: { data?: T; error?: string } = {};
  try {
    json = text ? (JSON.parse(text) as { data?: T; error?: string }) : {};
  } catch {
    throw new ProfileApiError(res.status === 404 ? "This isn't available yet." : fallback, res.status);
  }
  if (!res.ok) throw new ProfileApiError(json.error ?? fallback, res.status);
  return json.data as T;
}

export async function getProfileData<T>(url: string): Promise<T> {
  const res = await fetch(url, { cache: "no-store" });
  return read<T>(res, "Could not load this.");
}

export async function sendProfileData<T>(url: string, method: "POST" | "PUT" | "DELETE", body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return read<T>(res, "Could not save this.");
}
