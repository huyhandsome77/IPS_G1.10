import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Opt-in candidate artifact for security review; existing next start build stays the default.
  ...(process.env.IPS_BUILD_STANDALONE === "1"
    ? { output: "standalone" as const, distDir: ".next-standalone-review" }
    : {}),
  cacheComponents: true,
  partialPrefetching: true,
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
