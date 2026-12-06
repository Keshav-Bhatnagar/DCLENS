import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Load unified root .env / .env.local using Node stdlib so a single file configures the app
function loadDotEnv(filePath) {
  if (!fs.existsSync(filePath)) return;
  try {
    const content = fs.readFileSync(filePath, "utf-8");
    for (const rawLine of content.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith("#")) continue;
      const eqIdx = line.indexOf("=");
      if (eqIdx <= 0) continue;
      const key = line.slice(0, eqIdx).trim();
      let val = line.slice(eqIdx + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      if (key && process.env[key] === undefined) {
        process.env[key] = val;
      }
    }
  } catch {
    // Ignore unreadable env files
  }
}

const rootDir = path.resolve(__dirname, "..");
loadDotEnv(path.join(rootDir, ".env.local"));
loadDotEnv(path.join(rootDir, ".env"));

/** @type {import('next').NextConfig} */
const nextConfig = {
  output: "standalone",
  reactStrictMode: true,
  allowedDevOrigins: [
    "*.run.app",
    "**.run.app",
    "*.googleusercontent.com",
    "**.googleusercontent.com",
    "aistudio.google.com",
    "*.google.com",
    "**.google.com",
    "localhost",
    "127.0.0.1",
  ],
  turbopack: {
    root: rootDir,
  },
  httpAgentOptions: {
    keepAlive: true,
  },
  devIndicators: false,
  experimental: {
    proxyTimeout: 120000,
  },
  async redirects() {
    return [
      {
        source: "/login",
        destination: "/auth",
        permanent: true,
      },
      {
        source: "/signup",
        destination: "/auth?mode=signup",
        permanent: true,
      },
    ];
  },
  async rewrites() {
    return [
      {
        source: "/workspaces/:folderId",
        destination: "/folders/:folderId",
      },
    ];
  },
};

export default nextConfig;
