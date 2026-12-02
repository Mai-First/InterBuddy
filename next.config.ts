import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["pyodide"],
  // Allow common local/preview dev origins so Next.js dev resources and HMR are not rejected.
  allowedDevOrigins: ["localhost", "*.localhost", "127.0.0.1", "192.168.0.2"],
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
