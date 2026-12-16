import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Dashboard/auth pages are inherently per-user and dynamic; keep caching
  // semantics simple for Phase 1 rather than opting into the new
  // cache-components model before the app has a reason to need it.
  transpilePackages: ["@growthpilot/db", "@growthpilot/core"],
  // Default Server Action body limit is 1MB -- far too small for a video
  // upload. 500mb covers a few minutes of typical social-video footage;
  // the reverse proxy in front also needs its own body-size limit raised
  // to match (nginx's client_max_body_size defaults to 1MB too).
  experimental: {
    serverActions: {
      bodySizeLimit: "500mb",
    },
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
