// Keep server lifetime and port ownership tied to this test, even when it fails.
import { spawn } from "node:child_process";
import { once } from "node:events";
import { join } from "node:path";
import { createServer } from "vite";

const [python, output] = process.argv.slice(2);
const server = await createServer({
  // The pose verifier starts its own Vite server in middleware mode.
  cacheDir: join(output, "vite-cache"),
  server: { host: "127.0.0.1", port: 4187, strictPort: true, watch: null, hmr: false },
});
try {
  await server.listen();
  const response = await fetch("http://127.0.0.1:4187/", {
    redirect: "error", signal: AbortSignal.timeout(15000),
  });
  if (!response.ok || !(await response.text()).includes('id="root"')) {
    throw new Error("Local dashboard did not serve its entry point");
  }
  const child = spawn(python, ["-B", "tools/verify-dashboard.py", join(output, "dashboard")],
    { stdio: "inherit" });
  const [code] = await once(child, "exit");
  process.exitCode = code ?? 1;
} finally {
  await server.close();
}
