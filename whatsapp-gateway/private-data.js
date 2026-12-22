import { mkdir, lstat, chmod, open, readFile, unlink } from "node:fs/promises";
import { join } from "node:path";

// LocalAuth holds account credentials. The directory and all newly-created
// files are owner-only; none are served over HTTP or included in source control.
export async function lockPrivateData(directory) {
  process.umask(0o077);
  await mkdir(directory, { recursive: true, mode: 0o700 });
  if ((await lstat(directory)).isSymbolicLink()) throw new Error("WhatsApp data directory cannot be a symbolic link");
  await chmod(directory, 0o700);
  const path = join(directory, "gateway.lock");
  let handle;
  try { handle = await open(path, "wx", 0o600); }
  catch (error) {
    if (error.code !== "EEXIST") throw error;
    let owner;
    try { owner = JSON.parse(await readFile(path, "utf8")).pid; } catch { throw new Error("WhatsApp session lock needs inspection before starting"); }
    if (!Number.isInteger(owner) || owner <= 0) throw new Error("Invalid WhatsApp session lock");
    try { process.kill(owner, 0); throw new Error("Another WhatsApp gateway or pairing process is already running"); }
    catch (probe) { if (probe.code !== "ESRCH") throw probe; }
    await unlink(path);
    handle = await open(path, "wx", 0o600);
  }
  await handle.writeFile(JSON.stringify({ pid: process.pid }));
  return async () => { await handle.close(); await unlink(path).catch(() => {}); };
}
