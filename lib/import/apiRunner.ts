// lib/import/apiRunner.ts
// Import runner for ExcelImportDialog: sends the whole file to an import API that saves it in
// one transaction (all rows or none) and follows the progress it streams back
// (newline-delimited JSON, see lib/services/data-migration/stream.ts).
// Cancelling drops the connection, which rolls everything back.

import type { ImportRunner, ImportStreamMessage } from "@/types/import";

/** A message the server sent about why the import stopped. */
class ServerSaid extends Error {}

const isError = (body: unknown): body is { error: string } =>
  typeof body === "object" && body !== null && typeof (body as { error?: unknown }).error === "string";

export function apiImportRunner(url: string, target: string): ImportRunner {
  return async (rows, { progress, saving, signal }) => {
    // Only filled-in cells are sent, to keep big files small.
    const compact = rows.map((r) => ({
      sheet: r.sheet,
      rowNumber: r.rowNumber,
      values: Object.fromEntries(Object.entries(r.values).filter(([, v]) => v !== "")),
    }));

    let finishing = false;
    let res: Response;
    try {
      res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ target, rows: compact }),
        signal,
      });
    } catch {
      if (signal.aborted) return { status: "cancelled" };
      throw new Error("We couldn't reach the server, so nothing was saved. Check your connection and try again.");
    }

    if (!res.ok || !res.body) {
      const body: unknown = await res.json().catch(() => null);
      if (res.status === 401) throw new Error("You've been signed out, so nothing was saved. Sign in again and import the file.");
      if (res.status === 403) throw new Error("You don't have permission to import these, so nothing was saved. Ask your administrator.");
      throw new Error(isError(body) ? body.error : "Something went wrong, so nothing was saved. Please try again.");
    }

    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let buffer = "";
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += value;
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const line of lines) {
          if (!line.trim()) continue;
          const message = JSON.parse(line) as ImportStreamMessage;
          if (message.type === "progress") progress(message.done);
          else if (message.type === "saving") {
            finishing = true;
            saving();
          } else if (message.type === "result") return message.result;
          else throw new ServerSaid(message.message);
        }
      }
    } catch (error) {
      if (error instanceof ServerSaid) throw error;
      if (signal.aborted && !finishing) return { status: "cancelled" };
    }

    if (finishing) {
      throw new Error(
        "The connection dropped just as the import was finishing, so we can't tell whether it was saved. Check the list before importing again.",
      );
    }
    throw new Error("The connection dropped, so nothing was saved. Check your connection and import the file again.");
  };
}
