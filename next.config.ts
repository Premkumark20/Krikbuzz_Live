import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  allowedDevOrigins: ["*"],
  webpack: (config, { dev }) => {
    if (dev) {
      const existingIgnored = config.watchOptions?.ignored;
      const ignoredList = Array.isArray(existingIgnored)
        ? existingIgnored
        : typeof existingIgnored === "string"
          ? [existingIgnored]
          : [];
      config.watchOptions = {
        ...config.watchOptions,
        ignored: [
          ...ignoredList,
          "**/prisma/*.db",
          "**/prisma/*.db-wal",
          "**/prisma/*.db-shm",
          "**/prisma/*.db-journal",
        ],
      };
    }
    return config;
  },
};

export default nextConfig;
