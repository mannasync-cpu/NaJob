import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  compress: true,
  poweredByHeader: false,
  transpilePackages: ["@xjobs/config", "@xjobs/contracts", "@xjobs/ui"],
  experimental: {
    optimizePackageImports: ["lucide-react", "@xjobs/ui"],
  },
  images: {
    unoptimized: true,
  },
};

export default nextConfig;
