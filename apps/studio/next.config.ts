import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  transpilePackages: ["@livewire/graph-ir", "@livewire/canvas-engine"],
};

export default nextConfig;
