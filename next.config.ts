import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // `BUILD_STANDALONE=1 npm run build` emits .next/standalone: a server plus
  // only the node_modules it actually uses, runnable with `node server.js`.
  // Worth having now that configuration is read at runtime — the same bundle
  // can be deployed to any environment. Off by default so a plain build stays
  // fast and `next start` behaves as usual.
  output: process.env.BUILD_STANDALONE ? "standalone" : undefined,
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "*.supabase.co" },
      { protocol: "https", hostname: "images.unsplash.com" },
    ],
  },
};

export default nextConfig;
