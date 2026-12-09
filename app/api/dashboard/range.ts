// app/api/dashboard/range.ts

const isDate = (v: string | null): v is string => Boolean(v && /^\d{4}-\d{2}-\d{2}$/.test(v));

/** ?from / ?to (yyyy-MM-dd); defaults to this month. */
export function readRange(params: URLSearchParams, prefix = ""): { from: string; to: string } {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth();
  const pad = (n: number) => String(n).padStart(2, "0");
  const lastDay = new Date(y, m + 1, 0).getDate();

  const from = params.get(`${prefix}from`);
  const to = params.get(`${prefix}to`);

  return {
    from: isDate(from) ? from : `${y}-${pad(m + 1)}-01`,
    to: isDate(to) ? to : `${y}-${pad(m + 1)}-${pad(lastDay)}`,
  };
}
