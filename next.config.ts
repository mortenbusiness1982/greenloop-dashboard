import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  async headers() {
    return [{ source: '/admin/marketing', headers: [
      { key: 'Content-Security-Policy', value: "frame-ancestors 'none'" },
      { key: 'X-Frame-Options', value: 'DENY' },
    ] }];
  },
  // Keep local checkouts inside a larger workspace from watching its entire tree.
  turbopack: { root: process.cwd() },
};

export default nextConfig;
