import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawn, spawnSync } from "node:child_process";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const buildIdPath = path.join(__dirname, ".next", "BUILD_ID");
const nextBin = path.join(__dirname, "node_modules", ".bin", "next");

const env = {
  ...process.env,
  NODE_ENV: "production",
};

if (!fs.existsSync(buildIdPath)) {
  const build = spawnSync(nextBin, ["build"], {
    cwd: __dirname,
    env,
    stdio: "inherit",
  });
  if (build.status !== 0) {
    process.exit(build.status ?? 1);
  }
}

const server = spawn(nextBin, ["start", "-p", "3000", "-H", "0.0.0.0"], {
  cwd: __dirname,
  env,
  stdio: "inherit",
});

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    server.kill(signal);
  });
}

server.on("exit", (code) => {
  process.exit(code ?? 0);
});
