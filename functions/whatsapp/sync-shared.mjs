import { mkdir, copyFile } from "node:fs/promises";
const dest = new URL("./shared/", import.meta.url);
await mkdir(dest, { recursive: true });
for (const file of ["contactLinks.js", "whatsappReceipt.js"]) {
  await copyFile(new URL(`../../src/app/utils/${file}`, import.meta.url), new URL(file, dest));
}
