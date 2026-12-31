import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Every screen is a live, per-user tool backed by the database, so nothing is prerendered.
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  serverExternalPackages: ["pg", "@prisma/adapter-pg"],
};

export default nextConfig;
