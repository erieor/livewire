import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  transpilePackages: ["@livewire/graph-ir"],
};

export default nextConfig;
