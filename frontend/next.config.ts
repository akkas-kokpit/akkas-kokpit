import path from "node:path";
import type { NextConfig } from "next";

// Sadece sunucuda (Docker) tanımlı; yerelde boş olduğu için hiçbir şey değişmez.
const backendUrl = process.env.BACKEND_INTERNAL_URL;

const nextConfig: NextConfig = {
  // Docker imajı için: çalışmak için gereken dosyaları .next/standalone'a toplar.
  // Yerel "npm run dev" bundan etkilenmez.
  output: "standalone",
  outputFileTracingRoot: path.join(__dirname),
  cacheComponents: true,
  partialPrefetching: true,
  experimental: {
    instantInsights: {
      validationLevel: "manual-warning",
    },
  },
  turbopack: {
    // Sadece frontend klasörünü izle (kökteki package-lock.json yüzünden
    // backend değişiklikleri de sayfayı yeniden yüklüyordu)
    root: path.join(__dirname),
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  // Bildirim servis çalışanı hep güncel gelsin (önbelleğe takılmasın)
  async headers() {
    return [
      {
        source: "/sw.js",
        headers: [
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Service-Worker-Allowed", value: "/" },
        ],
      },
    ];
  },
  async rewrites() {
    return backendUrl
      ? [{ source: "/api/:path*", destination: `${backendUrl}/api/:path*` }]
      : [];
  },
};

export default nextConfig;
