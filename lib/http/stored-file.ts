// lib/http/stored-file.ts
// Sends a stored file through the app, so its address in storage is never shown and access is checked each time.

import { NextResponse } from "next/server";

/** Safe to show inside the browser. Anything else is always saved instead. */
const OPENS_IN_BROWSER = new Set(["application/pdf", "image/png", "image/jpeg", "image/gif", "image/webp", "text/plain"]);

export async function storedFileResponse(
  file: { file_name: string; file_path: string; mime_type: string | null },
  download: boolean,
): Promise<Response> {
  const stored = await fetch(file.file_path, { cache: "no-store" });
  if (!stored.ok || !stored.body) {
    return NextResponse.json({ error: "The file could not be fetched. Try again." }, { status: 502 });
  }

  const type = file.mime_type ?? "application/octet-stream";
  const inline = !download && OPENS_IN_BROWSER.has(type);

  return new Response(stored.body, {
    headers: {
      "Content-Type": inline ? type : "application/octet-stream",
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(file.file_name)}`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
    },
  });
}
