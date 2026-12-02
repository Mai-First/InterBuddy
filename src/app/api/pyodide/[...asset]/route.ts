import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";

const ALLOWED_ASSETS: Record<string, string> = {
  "pyodide.js": "application/javascript; charset=utf-8",
  "pyodide.mjs": "application/javascript; charset=utf-8",
  "pyodide.asm.mjs": "application/javascript; charset=utf-8",
  "pyodide.asm.wasm": "application/wasm",
  "python_stdlib.zip": "application/zip",
  "pyodide-lock.json": "application/json; charset=utf-8",
};

/**
 * Serves whitelisted Pyodide runtime assets directly from node_modules/pyodide/
 * so browser Web Workers load Python reliably offline/locally with accurate
 * Content-Length headers for loading progress indicators and zero bloated WASM
 * binaries committed to git.
 */
export async function GET(
  _request: Request,
  context: { params: Promise<{ asset: string[] }> }
) {
  const { asset } = await context.params;
  if (!Array.isArray(asset) || asset.length !== 1) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const filename = path.basename(asset[0] ?? "");
  const contentType = ALLOWED_ASSETS[filename];
  if (!contentType) {
    return NextResponse.json({ error: "Asset not allowed" }, { status: 404 });
  }

  const fullPath = path.join(process.cwd(), "node_modules", "pyodide", filename);
  try {
    const info = await stat(fullPath);
    const bytes = await readFile(fullPath);
    return new NextResponse(bytes, {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Content-Length": String(info.size),
        "Cache-Control": "public, max-age=31536000, immutable",
      },
    });
  } catch {
    return NextResponse.json(
      { error: "Pyodide runtime asset missing on server" },
      { status: 404 }
    );
  }
}
