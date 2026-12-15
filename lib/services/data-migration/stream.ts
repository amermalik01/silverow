// lib/services/data-migration/stream.ts
// The HTTP side of every Data Migration import: read the rows the page sent, run the import,
// and stream progress back as newline-delimited JSON. If the page drops the connection
// (the person pressed Cancel), the import is told it was cancelled and rolls everything back.

import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { z } from "zod";

import { authOptions } from "@/lib/auth";
import type { AuthContext } from "@/lib/auth/authorize";
import type { ImportRunEvents, ImportUser } from "@/lib/services/data-migration/shared";
import { MAX_CELL_LENGTH, type ImportResult, type ImportRow, type ImportStreamMessage } from "@/types/import";

/** Most rows one file may have; the page says the same before sending. */
export const MAX_IMPORT_ROWS = 5000;

/** Send progress at most this often, so big files don't flood the connection. */
const PROGRESS_EVERY_MS = 150;

const RowsSchema = z
  .array(
    z.object({
      sheet: z.string().min(1).max(100),
      rowNumber: z.number().int().positive(),
      values: z.record(z.string(), z.string().max(MAX_CELL_LENGTH)),
    }),
  )
  .min(1)
  .max(MAX_IMPORT_ROWS);

export async function streamImport<T extends string>(
  request: Request,
  auth: AuthContext,
  targets: readonly [T, ...T[]],
  run: (target: T, rows: ImportRow[], user: ImportUser, events: ImportRunEvents) => Promise<ImportResult>,
): Promise<Response> {
  const parsed = z.object({ target: z.enum(targets), rows: RowsSchema }).safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: `The file couldn't be read for importing. It must have 1 to ${MAX_IMPORT_ROWS.toLocaleString()} rows.` },
      { status: 400 },
    );
  }

  const session = await getServerSession(authOptions);
  const target = parsed.data.target as T;
  const rows = parsed.data.rows;
  const user: ImportUser = {
    companyId: auth.companyId,
    userId: auth.userId,
    userName: session?.user?.name ?? "Data import",
  };

  let cancelled = false;
  request.signal.addEventListener("abort", () => {
    cancelled = true;
  });

  const encoder = new TextEncoder();

  const work = async (controller: ReadableStreamDefaultController<Uint8Array>) => {
    const send = (message: ImportStreamMessage) => {
      if (cancelled) return;
      try {
        controller.enqueue(encoder.encode(`${JSON.stringify(message)}\n`));
      } catch {
        // The page has gone: treat it as cancelled so nothing is kept.
        cancelled = true;
      }
    };

    let lastSent = 0;
    try {
      const result = await run(target, rows, user, {
        progress: (done) => {
          const now = Date.now();
          if (done === rows.length || now - lastSent >= PROGRESS_EVERY_MS) {
            lastSent = now;
            send({ type: "progress", done });
          }
        },
        saving: () => send({ type: "saving" }),
        isCancelled: () => cancelled,
      });
      send({ type: "result", result });
    } catch (error) {
      console.error("Data migration import error:", error);
      send({ type: "error", message: "Something went wrong on our side, so nothing was saved. Please try again." });
    } finally {
      try {
        controller.close();
      } catch {
        // Already closed because the page went away.
      }
    }
  };

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      // Run without holding up start(), so each progress line reaches the page as soon as it is sent.
      void work(controller);
    },
    cancel() {
      cancelled = true;
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Accel-Buffering": "no",
    },
  });
}
