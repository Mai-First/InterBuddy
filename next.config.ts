import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  ...(process.env.NEXT_OUTPUT_STANDALONE === "1"
    ? { output: "standalone" as const }
    : {}),
  serverExternalPackages: ["pyodide"],
  // Firebase App Hosting builds Next.js as standalone output; include Pyodide's
  // non-JS runtime data files (.wasm, .zip, -lock.json, .mjs) in file tracing.
  outputFileTracingIncludes: {
    "/api/pyodide/[...asset]": ["./node_modules/pyodide/**/*"],
    "/api/coding/problem": ["./node_modules/pyodide/**/*"],
    "/api/coding/hidden-tests": ["./node_modules/pyodide/**/*"],
  },
  // Allow common local/preview dev origins so Next.js dev resources and HMR are not rejected.
  allowedDevOrigins: ["localhost", "*.localhost", "192.168.0.2", "127.0.0.1"],
  experimental: {
    // Next.js 16 dev mode attaches a React RSC debug channel over the /_next/hmr WebSocket
    // and awaits it before hydrateRoot completes. Disabling it keeps dev hydration independent
    // of WebSocket connectivity.
    reactDebugChannel: false,
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
