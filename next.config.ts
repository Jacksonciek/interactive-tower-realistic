import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Raw source images live in the repo root (gedung/, quayside-jbcc/, richmond-jbcc/).
  // Only the optimized copies in public/assets are served.
};

export default nextConfig;
