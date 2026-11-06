/* The planted-slip harnesses run each slip in its own copy of the package, so they run side by side: a few at a time, as many as the machine has cores. */
import { spawn } from "node:child_process";
import { availableParallelism } from "node:os";

export const WORKERS = Math.max(1, Math.min(4, availableParallelism()));

/** `node args...` run to its end: `{status, stdout, stderr}`. */
export function runNode(args, options = {}) {
  return new Promise((done) => {
    const child = spawn(process.execPath, args, options);
    let stdout = "", stderr = "";
    child.stdout.on("data", (d) => { stdout += d; });
    child.stderr.on("data", (d) => { stderr += d; });
    child.on("close", (status) => done({ status, stdout, stderr }));
  });
}

/** `worker(item)` for every item, `limit` at a time; resolves when all are done. */
export async function pool(items, worker, limit = WORKERS) {
  const queue = [...items];
  await Promise.all(Array.from({ length: Math.min(limit, queue.length) }, async () => {
    for (let item = queue.shift(); item !== undefined; item = queue.shift()) await worker(item);
  }));
}
