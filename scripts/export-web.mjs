import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const expoCli = path.join(root, "node_modules", "expo", "bin", "cli");

await new Promise((resolve, reject) => {
  const child = spawn(process.execPath, [expoCli, "export", "--platform", "web"], {
    cwd: root,
    env: process.env,
    stdio: ["inherit", "pipe", "pipe"],
  });

  let exported = false;
  let killTimer;

  const forward = (stream, destination) => {
    let pending = "";
    stream.on("data", (chunk) => {
      const output = chunk.toString();
      destination.write(output);
      pending = `${pending}${output}`.slice(-200);
      if (!exported && /Exported:\s+dist\b/.test(pending)) {
        exported = true;
        // Expo sometimes leaves Metro workers alive after the files have been exported.
        killTimer = setTimeout(() => child.kill(), 300);
        killTimer.unref();
      }
    });
  };

  forward(child.stdout, process.stdout);
  forward(child.stderr, process.stderr);
  child.once("error", reject);
  child.once("close", (code) => {
    if (killTimer) clearTimeout(killTimer);
    if (exported || code === 0) resolve();
    else reject(new Error(`Expo web export failed with exit code ${code ?? "unknown"}.`));
  });
});

await import("./prepare-web.mjs");
