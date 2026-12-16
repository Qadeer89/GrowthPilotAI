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
  //
  // This alone wasn't enough: every route also passes through the app's
  // auth middleware, which buffers the request body separately and has
  // its own 10MB default cap (distinct from serverActions.bodySizeLimit).
  // Over that cap Next.js doesn't reject the request outright -- it
  // silently truncates the body, which breaks multipart form parsing
  // partway through and surfaces as "Unexpected end of form" (observed
  // 2026-12-16 uploading a video over 10MB). proxyClientMaxBodySize is
  // marked experimental/not-recommended-for-production by Next.js itself,
  // but there's no non-experimental way to raise this limit as of 16.4.6.
  experimental: {
    serverActions: {
      bodySizeLimit: "500mb",
    },
    proxyClientMaxBodySize: "500mb",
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
